import type { Camera, Renderer, RendererList, RendererListDraw, RenderingData, RenderStateOverrides } from '@galacean/effects';
import { ClearFlag, DrawPass, FilterMode, glContext, math, RenderPass, RenderPassEvent, RenderTextureFormat } from '@galacean/effects';
import type { LightComponent } from '../plugin/light-component';
import type { MeshComponent } from '../plugin/mesh-component';
import { transformBounds } from './math';
import { LightShadows } from './shadow-options';

const shadowOverrides: RenderStateOverrides = {
  blending: false,
  depthTest: true,
  depthMask: true,
  depthFunc: glContext.LEQUAL,
};

/** Project the camera frustum up to the shadow distance into light space. */
function getReceiverVolume (camera: Camera, view: math.Matrix4, distance: number): math.Box3 {
  const cameraToLight = new math.Matrix4().multiplyMatrices(view, camera.getInverseViewMatrix());
  const inverseProjection = camera.getProjectionMatrix().invert();
  const bounds = new math.Box3();
  const corner = new math.Vector3();
  const point = new math.Vector3();

  for (let x = -1; x <= 1; x += 2) {
    for (let y = -1; y <= 1; y += 2) {
      inverseProjection.projectPoint(corner.set(x, y, -1));
      bounds.expandByPoint(cameraToLight.transformPoint(corner, point));
      bounds.expandByPoint(cameraToLight.transformPoint(corner.multiply(distance / camera.near), point));
    }
  }

  return bounds;
}

export class MainLightShadowCasterPass extends RenderPass {
  private shadowRendererList?: RendererList;
  private readonly viewProjection = new math.Matrix4();
  private readonly direction = new math.Vector3();
  private readonly bias = new math.Vector3();
  private readonly params = new math.Vector4();
  private resolution: number;

  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'MainLightShadowCasterPass';
    this.renderPassEvent = RenderPassEvent.BeforeRenderingShadows;
    this.clearFlag = ClearFlag.Depth;
  }

  setup (camera: Camera, meshes: MeshComponent[], light: LightComponent, direction: math.Vector3): boolean {
    const distance = Math.min(camera.far, light.shadowDistance);
    const up = Math.abs(direction.y) > 0.99 ? math.Vector3.Z : math.Vector3.Y;
    const view = new math.Matrix4().lookAt(direction, math.Vector3.ZERO, up).transpose();
    const volume = getReceiverVolume(camera, view, distance);
    const casterVolume = volume.clone();
    const receivers = new math.Box3();
    const bounds = new math.Box3();
    const draws: RendererListDraw[] = [];
    let closestCasterZ = -Infinity;

    // A mesh outside the camera frustum can cast along -Z into the receiver volume.
    casterVolume.max.z = Infinity;
    for (const mesh of meshes) {
      const subMeshIndices: number[] = [];
      let receive = false;

      for (let index = 0; index < mesh.subMeshes.length; index++) {
        const subMesh = mesh.subMeshes[index];

        if (mesh.castShadows && subMesh.canCastShadows()) {
          subMeshIndices.push(index);
        }
        receive ||= mesh.receiveShadows && !subMesh.isUnlitMaterial();
      }
      if (!subMeshIndices.length && !receive) {
        continue;
      }
      transformBounds(mesh.getWorldRenderBounds(), view, bounds);
      if (receive && bounds.intersectsBox(volume)) {
        receivers.union(bounds);
      }
      if (subMeshIndices.length && bounds.intersectsBox(casterVolume)) {
        draws.push({ renderer: mesh, subMeshIndices });
        closestCasterZ = Math.max(closestCasterZ, bounds.max.z);
      }
    }
    receivers.intersect(volume);
    const { min, max } = receivers;
    const extent = Math.max(max.x - min.x, max.y - min.y);

    if (closestCasterZ < min.z || extent <= 0) {
      return false;
    }

    const { maxTextureSize } = this.renderer.engine.displayServer.renderingDevice.gpuCapability.detail;
    const resolution = Math.min(light.shadowResolution, maxTextureSize);
    // Reserve two texels on each side for the filter footprint and snap to the texel grid.
    const texel = extent / (resolution - 4);
    const half = texel * resolution * 0.5;
    const x = Math.round((min.x + max.x) * 0.5 / texel) * texel;
    const y = Math.round((min.y + max.y) * 0.5 / texel) * texel;
    const biasScale = -texel * (light.shadows === LightShadows.Soft ? 1.5 : 1);
    const fadeStart = distance * 0.9;
    const fadeScale = 1 / (distance * distance - fadeStart * fadeStart);

    this.shadowRendererList = this.renderer.createShadowRendererList(draws, shadowOverrides);
    this.resolution = resolution;
    this.direction.copyFrom(direction);
    this.bias.set(light.shadowBias * biasScale, light.shadowNormalBias * biasScale, 0);
    this.params.set(Math.min(light.shadowStrength, 1), 1 / resolution, fadeScale, -fadeStart * fadeStart * fadeScale);
    this.viewProjection.orthographic(x - half, x + half, y + half, y - half, -closestCasterZ - texel, -min.z + texel).multiply(view);

    return true;
  }

  override onCameraSetup (renderer: Renderer): void {
    this.configureTarget(renderer.getTemporaryRT(
      '_MainLightShadowmapTexture', this.resolution, this.resolution, 16, FilterMode.Point, RenderTextureFormat.Shadowmap,
    ));
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const previousDepthBias = renderer.getGlobalDepthBias();

    data.drawPass = DrawPass.Depth;
    renderer.setGlobalMatrix('_MainLightViewProjection', this.viewProjection);
    renderer.setGlobalVector3('_ShadowLightDirection', this.direction);
    renderer.setGlobalVector3('_ShadowBias', this.bias);
    renderer.setGlobalDepthBias(1, 2.5);
    renderer.setGlobalMacro('SHADOW_CASTER', true);
    renderer.drawRendererList(this.shadowRendererList!);
    renderer.setGlobalMacro('SHADOW_CASTER', false);
    renderer.setGlobalDepthBias(...previousDepthBias);
    data.drawPass = DrawPass.None;

    renderer.setGlobalTexture('_MainLightShadowmapTexture', this.target!.getDepthTexture()!);
    renderer.setGlobalVector4('_MainLightShadowParams', this.params);
  }

  override onCameraCleanup (renderer: Renderer): void {
    renderer.releaseTemporaryRT(this.target!);
    this.target = undefined;
    this.shadowRendererList = undefined;
  }
}
