import type { CameraData, Material, Renderer, RenderingData } from '@galacean/effects';
import { CameraType, ContextItem, glContext, math, Texture, TextureSourceType } from '@galacean/effects';
import type { MeshComponent } from '../plugin/mesh-component';
import type { ReflectionProbeComponent } from '../plugin/reflection-probe-component';
import { transformBounds } from './math';
import { ReflectionProbeUsage } from './reflection-probe-options';
import type { PSceneManager, PSceneStates } from './scene';

export interface ProbeCameraData extends CameraData {
  cameraType: CameraType.Reflection,
  states: PSceneStates,
}

export function getProbeCaptureStates ({ cameraData }: RenderingData): PSceneStates | undefined {
  return cameraData?.cameraType === CameraType.Reflection ? (cameraData as ProbeCameraData).states : undefined;
}

const epsilon = 1e-5;

export function probeGammaToLinear (value: number): number {
  if (value <= 0.04045) {
    return value / 12.92;
  }
  if (value < 1) {
    return Math.pow((value + 0.055) / 1.055, 2.4);
  }

  return Math.pow(value, 2.2);
}

export function setEnvironmentDecodeFlags (texture: Texture, hdr: math.Vector4): void {
  hdr.y = texture.isRGBD ? 1 : 0;
  hdr.z = texture.gammaSpace ? 1 : 0;
}

/** World units are independent of the scale of the item carrying the probe. */
class ProbeVolume {
  readonly bounds = new math.Box3();
  readonly center = new math.Vector3();
  influence = 0;
  private sampleTexture: Texture;
  private readonly boxMin = new math.Vector4();
  private readonly boxMax = new math.Vector4();
  private readonly position = new math.Vector4();
  private readonly rotation = new math.Vector4();
  private readonly hdr = new math.Vector4();
  private readonly origin = new math.Vector3();
  private readonly extents = new math.Vector3();
  private readonly orientation = new math.Quaternion();
  private readonly transform = new math.Matrix4();

  constructor (readonly probe: ReflectionProbeComponent, texture: Texture) {
    this.setSampleTexture(texture);
  }

  setSampleTexture (texture: Texture): void {
    this.sampleTexture = texture;
    setEnvironmentDecodeFlags(texture, this.hdr);
  }

  update (rotationEnabled: boolean): void {
    const { probe, bounds, center, origin, extents, orientation } = this;
    const { size } = probe;

    probe.transform.assignWorldTRS(origin, orientation);
    if (!rotationEnabled) {
      orientation.identity();
    }
    extents.set(Math.abs(size.x) * 0.5, Math.abs(size.y) * 0.5, Math.abs(size.z) * 0.5);
    center.copyFrom(origin).add(probe.center);
    this.transform.compose(center, orientation, math.Vector3.ONE);
    bounds.min.copyFrom(extents).multiply(-1);
    bounds.max.copyFrom(extents);
    transformBounds(bounds, this.transform, bounds);
    this.boxMin.set(center.x - extents.x, center.y - extents.y, center.z - extents.z, 0);
    this.boxMax.set(center.x + extents.x, center.y + extents.y, center.z + extents.z, Math.max(0.001, probe.blendDistance));
    this.position.set(origin.x, origin.y, origin.z, probe.boxProjection ? 1 : 0);
    this.rotation.set(-orientation.x, -orientation.y, -orientation.z, orientation.w);
    this.hdr.x = probeGammaToLinear(probe.intensity);
  }

  bind (renderer: Renderer, slot: number, importanceSign = 0): void {
    const name = '_SpecCube' + slot;
    const globals = renderer.renderingData.globalUniforms;

    this.boxMin.w = importanceSign;
    // Consecutive draws can reuse a slot within the current camera submission.
    if (globals.vector4s[name + 'BoxMin'] === this.boxMin && globals.textures[name] === this.sampleTexture) {
      return;
    }

    renderer.setGlobalTexture(name, this.sampleTexture);
    renderer.setGlobalVector4(name + 'BoxMin', this.boxMin);
    renderer.setGlobalVector4(name + 'BoxMax', this.boxMax);
    renderer.setGlobalVector4(name + 'Position', this.position);
    renderer.setGlobalVector4(name + 'Rotation', this.rotation);
    renderer.setGlobalVector4(name + 'Hdr', this.hdr);
  }
}

/** A flat receiver contributes one along its degenerate axes. Touching boxes still intersect. */
function calculateProbeInfluence (bounds: math.Box3, extents: math.Vector3, box: math.Box3): number {
  const { min, max } = bounds;
  const x = extents.x <= epsilon ? 1 : Math.min(max.x, box.max.x) - Math.max(min.x, box.min.x);
  const y = extents.y <= epsilon ? 1 : Math.min(max.y, box.max.y) - Math.max(min.y, box.min.y);
  const z = extents.z <= epsilon ? 1 : Math.min(max.z, box.max.z) - Math.max(min.z, box.min.z);

  return Math.max(epsilon, x * y * z);
}

/** Cache both slots, including misses, for one camera submission. */
class ReflectionProbeCullResults extends ContextItem {
  readonly slots: (ProbeVolume | undefined)[] = [];
  private readonly offsets = new Map<MeshComponent, number>();
  private readonly candidates: ProbeVolume[] = [];
  private readonly bounds = new math.Box3();
  private readonly center = new math.Vector3();
  private readonly extents = new math.Vector3();

  override reset (): void {
    this.slots.length = 0;
    this.offsets.clear();
    this.candidates.length = 0;
  }

  private readonly compare = (a: ProbeVolume, b: ProbeVolume): number => {
    if (a.probe.importance !== b.probe.importance) {
      return b.probe.importance - a.probe.importance;
    }
    const difference = b.influence - a.influence;

    if (difference * difference > epsilon) {
      return difference;
    }

    return a.center.distanceSquared(this.center) - b.center.distanceSquared(this.center);
  };

  getOffset (mesh: MeshComponent, volumes: ReadonlyMap<ReflectionProbeComponent, ProbeVolume>): number {
    const cached = this.offsets.get(mesh);

    if (cached !== undefined) {
      return cached;
    }

    const { candidates, center, extents } = this;
    const { probeAnchor } = mesh;
    const receiver = mesh.getWorldRenderBounds();
    const bounds = probeAnchor ? this.bounds : receiver;
    const offset = this.slots.length;

    receiver.getSize(extents).multiply(0.5);
    if (probeAnchor) {
      probeAnchor.assignWorldTRS(center);
      bounds.min.copyFrom(center).subtract(extents);
      bounds.max.copyFrom(center).add(extents);
    } else {
      receiver.getCenter(center);
    }

    // The per-object list includes active probes outside the camera frustum.
    candidates.length = 0;
    for (const volume of volumes.values()) {
      if (probeAnchor && probeAnchor === volume.probe.transform) {
        this.slots.push(volume, undefined);
        this.offsets.set(mesh, offset);

        return offset;
      }
      if (bounds.intersectsBox(volume.bounds)) {
        candidates.push(volume);
      }
    }
    for (const volume of candidates) {
      volume.influence = calculateProbeInfluence(bounds, extents, volume.bounds);
    }
    candidates.sort(this.compare);
    this.slots.push(candidates[0], candidates[1]);
    this.offsets.set(mesh, offset);

    return offset;
  }
}

export class ReflectionProbes {
  private readonly volumes = new Map<ReflectionProbeComponent, ProbeVolume>();
  private blackCube?: Texture;
  private secondProbe = false;

  constructor (private readonly scene: PSceneManager) {}

  get blendingEnabled (): boolean {
    return this.scene.renderSettings?.reflectionProbeBlending ?? false;
  }

  get rotationEnabled (): boolean {
    return this.scene.renderSettings?.reflectionProbeRotation ?? true;
  }

  get bounces (): number {
    return this.scene.renderSettings?.reflectionBounces ?? 1;
  }

  get hasProbes (): boolean {
    return this.volumes.size > 0;
  }

  get registeredProbes (): IterableIterator<ReflectionProbeComponent> {
    return this.volumes.keys();
  }

  add (probe: ReflectionProbeComponent): void {
    this.volumes.set(probe, new ProbeVolume(probe, this.resolveTexture(probe, probe.texture)));
  }

  remove (probe: ReflectionProbeComponent): void {
    this.volumes.delete(probe);
  }

  clear (): void {
    this.volumes.clear();
    this.blackCube?.dispose();
    this.blackCube = undefined;
  }

  update (): void {
    const { rotationEnabled } = this;

    for (const volume of this.volumes.values()) {
      volume.update(rotationEnabled);
      volume.setSampleTexture(this.resolveTexture(volume.probe, volume.probe.texture));
    }
  }

  forceProbeToUseTexture (probe: ReflectionProbeComponent, texture: Texture | null): void {
    this.volumes.get(probe)!.setSampleTexture(this.resolveTexture(probe, texture));
  }

  updateSampleData (): void {
    for (const volume of this.volumes.values()) {
      volume.setSampleTexture(this.resolveTexture(volume.probe, volume.probe.texture));
    }
  }

  private resolveTexture (probe: ReflectionProbeComponent, texture: Texture | null): Texture {
    if (texture?.source.target === glContext.TEXTURE_CUBE_MAP) {
      return texture;
    }
    if (!this.blackCube) {
      const face = { width: 1, height: 1, data: new Uint8Array([0, 0, 0, 255]) };

      this.blackCube = Texture.create(probe.engine, {
        name: 'Black Cubemap', target: glContext.TEXTURE_CUBE_MAP, sourceType: TextureSourceType.data,
        cube: [face, face, face, face, face, face], gammaSpace: false,
      });
    }

    return this.blackCube;
  }

  bind (renderer: Renderer, mesh: MeshComponent): boolean {
    if (mesh.reflectionProbeUsage === ReflectionProbeUsage.Off) {
      return false;
    }

    const results = renderer.renderingData.frameData.getOrCreate(ReflectionProbeCullResults);
    const offset = results.getOffset(mesh, this.volumes);
    const first = results.slots[offset];

    if (!first) {
      return false;
    }
    const second = this.blendingEnabled ? results.slots[offset + 1] : undefined;

    this.secondProbe = !!second;
    first.bind(renderer, 0);
    if (second) {
      second.bind(renderer, 1, Math.sign(first.probe.importance - second.probe.importance));
    }

    return true;
  }

  configureMaterial (material: Material): void {
    material.enableMacro('REFLECTION_PROBE_BLENDING', this.blendingEnabled);
    material.enableMacro('REFLECTION_PROBE_BOX_PROJECTION', this.scene.renderSettings?.reflectionProbeBoxProjection ?? false);
    material.enableMacro('REFLECTION_PROBE_ROTATION', this.rotationEnabled);
    material.enableMacro('SECOND_REFLECTION_PROBE', this.secondProbe);
  }
}
