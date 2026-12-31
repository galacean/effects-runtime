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

const f = Math.fround;
const gamma = f(2.2);
const epsilon = f(1e-5);

function projectedExtent (x: number, y: number, z: number, ex: number, ey: number, ez: number): number {
  const dx = Math.abs(f(f(x) * ex));
  const dy = Math.abs(f(f(y) * ey));
  const dz = Math.abs(f(f(z) * ez));

  return f(f(dx + dy) + dz);
}

function setFloatBounds (box: math.Box3, center: math.Vector3, x: number, y: number, z: number): void {
  box.min.set(f(center.x - x), f(center.y - y), f(center.z - z));
  box.max.set(f(center.x + x), f(center.y + y), f(center.z + z));
}

export function probeGammaToLinear (value: number): number {
  value = f(value);
  if (value <= f(0.04045)) {
    return f(value / f(12.92));
  }
  if (value < 1) {
    const normalized = f(f(value + f(0.055)) / f(1.055));

    return f(Math.pow(normalized, f(2.4)));
  }

  return f(Math.pow(value, gamma));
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
  private readonly isWebGL2: boolean;

  constructor (readonly probe: ReflectionProbeComponent, texture: Texture) {
    this.isWebGL2 = probe.engine.displayServer.renderingDevice.gpuCapability.isWebGL2;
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
    if (this.isWebGL2) {
      const offset = probe.center;

      center.set(f(f(origin.x) + f(offset.x)), f(f(origin.y) + f(offset.y)), f(f(origin.z) + f(offset.z)));
      extents.set(f(extents.x), f(extents.y), f(extents.z));
      this.transform.compose(center, orientation, math.Vector3.ONE);
      const m = this.transform.elements;

      const { x, y, z } = extents;

      setFloatBounds(bounds, center,
        projectedExtent(m[0], m[4], m[8], x, y, z),
        projectedExtent(m[1], m[5], m[9], x, y, z),
        projectedExtent(m[2], m[6], m[10], x, y, z));
      this.boxMin.set(f(center.x - extents.x), f(center.y - extents.y), f(center.z - extents.z), 0);
      this.boxMax.set(f(center.x + extents.x), f(center.y + extents.y), f(center.z + extents.z), f(Math.max(0.001, probe.blendDistance)));
    } else {
      center.copyFrom(origin).add(probe.center);
      this.transform.compose(center, orientation, math.Vector3.ONE);
      bounds.min.copyFrom(extents).multiply(-1);
      bounds.max.copyFrom(extents);
      transformBounds(bounds, this.transform, bounds);
      this.boxMin.set(center.x - extents.x, center.y - extents.y, center.z - extents.z, 0);
      this.boxMax.set(center.x + extents.x, center.y + extents.y, center.z + extents.z, Math.max(0.001, probe.blendDistance));
    }
    this.position.set(origin.x, origin.y, origin.z, probe.boxProjection ? 1 : 0);
    this.rotation.set(-orientation.x, -orientation.y, -orientation.z, orientation.w);
    this.hdr.x = probeGammaToLinear(probe.intensity);
  }

  distanceSquared (point: math.Vector3): number {
    if (!this.isWebGL2) {
      return this.center.distanceSquared(point);
    }
    const x = f(this.center.x - point.x);
    const y = f(this.center.y - point.y);
    const z = f(this.center.z - point.z);

    return f(f(f(x * x) + f(y * y)) + f(z * z));
  }

  bind (renderer: Renderer, slot: number, importanceSign = 0): void {
    const name = '_SpecCube' + slot;
    const globals = renderer.renderingData.globalUniforms;

    this.boxMin.w = importanceSign;
    // Consecutive draws can reuse a slot within the current camera submission.
    if (this.isWebGL2 && globals.vector4s[name + 'BoxMin'] === this.boxMin && globals.textures[name] === this.sampleTexture) {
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
  const x = f(Math.min(max.x, box.max.x) - Math.max(min.x, box.min.x));
  const y = f(Math.min(max.y, box.max.y) - Math.max(min.y, box.min.y));
  const z = f(Math.min(max.z, box.max.z) - Math.max(min.z, box.min.z));
  const area = f((extents.x <= epsilon ? 1 : x) * (extents.y <= epsilon ? 1 : y));

  return Math.max(epsilon, f(area * (extents.z <= epsilon ? 1 : z)));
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
    const difference = f(b.influence - a.influence);

    if (f(difference * difference) > epsilon) {
      return difference;
    }

    return a.distanceSquared(this.center) - b.distanceSquared(this.center);
  };

  getOffset (mesh: MeshComponent, volumes: ReadonlyMap<ReflectionProbeComponent, ProbeVolume>, isWebGL2: boolean): number {
    const cached = this.offsets.get(mesh);

    if (cached !== undefined) {
      return cached;
    }

    const { candidates, bounds, center, extents } = this;
    const { probeAnchor } = mesh;
    const receiver = mesh.getWorldRenderBounds();
    const offset = this.slots.length;

    receiver.getSize(extents);
    extents.set(f(extents.x * 0.5), f(extents.y * 0.5), f(extents.z * 0.5));
    if (probeAnchor) {
      probeAnchor.assignWorldTRS(center);
    } else {
      receiver.getCenter(center);
    }
    if (isWebGL2) {
      center.set(f(center.x), f(center.y), f(center.z));
      setFloatBounds(bounds, center, extents.x, extents.y, extents.z);
    } else if (probeAnchor) {
      bounds.min.copyFrom(center).subtract(extents);
      bounds.max.copyFrom(center).add(extents);
    } else {
      bounds.copyFrom(receiver);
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
    extents.set(Math.max(epsilon, extents.x), Math.max(epsilon, extents.y), Math.max(epsilon, extents.z));
    if (isWebGL2) {
      setFloatBounds(bounds, center, extents.x, extents.y, extents.z);
    } else {
      bounds.min.copyFrom(center).subtract(extents);
      bounds.max.copyFrom(center).add(extents);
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
    const offset = results.getOffset(mesh, this.volumes, renderer.engine.displayServer.renderingDevice.gpuCapability.isWebGL2);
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
