import type { Camera, CullingResults, Renderer, RendererListCommand, RenderStateOverrides } from '@galacean/effects';
import { glContext, math } from '@galacean/effects';
import type { LightComponent } from '../plugin/light-component';
import type { MeshComponent } from '../plugin/mesh-component';
import type { LightData } from './lighting';
import type { ModelRenderSettings } from './scene';
import { DEFAULT_SHADOW_SETTINGS, LightShadows } from './shadow-options';

const sphereIterations = 64;
const shadowOverrides: RenderStateOverrides = {
  blending: false,
  depthTest: true,
  depthMask: true,
  depthFunc: glContext.LEQUAL,
};

interface ShadowCaster {
  readonly mesh: MeshComponent,
  readonly subMeshIndices: readonly number[],
}

class DrawShadowsCommand implements RendererListCommand {
  constructor (private readonly casters: readonly ShadowCaster[]) {}

  execute (renderer: Renderer): void {
    for (const { mesh, subMeshIndices } of this.casters) {
      mesh.drawSubMeshes(renderer, subMeshIndices, shadowOverrides);
    }
  }
}

export interface ShadowSliceData {
  readonly settings?: ModelRenderSettings,
  readonly lightIndex: number,
  readonly light: LightComponent,
  readonly direction: math.Vector3,
  readonly distance: number,
  readonly resolution: number,
  readonly texelSize: number,
  readonly viewProjection: math.Matrix4,
}

/** 在相机空间拟合包围球，保持投影尺寸不随相机旋转或场景物体移动而改变。 */
function fitShadowSphere (inverseProjection: math.Matrix4, farClip: number, sphere: math.Sphere): void {
  const corners: math.Vector3[] = [];
  const center = new math.Vector3();

  for (const z of [-1, farClip]) {
    for (let i = 0; i < 4; i++) {
      const corner = new math.Vector3(i === 0 || i === 3 ? -1 : 1, i < 2 ? -1 : 1, z);

      inverseProjection.projectPoint(corner);
      corners.push(corner);
      center.add(corner);
    }
  }

  sphere.setFromPoints(corners, center.multiply(1 / corners.length));
  const candidate = sphere.clone();

  // 逐步减小收缩量，轮换起点重新包住八个角点，保留最小的有效球。
  for (let i = 0; i < sphereIterations; i++) {
    candidate.radius *= 0.7 + 0.3 * i / (sphereIterations - 1);
    for (let j = 0; j < corners.length; j++) {
      candidate.expandByPoint(corners[(i + j) % corners.length]);
    }
    if (candidate.radius < sphere.radius) {
      sphere.copyFrom(candidate);
    }
  }
}

/** @internal */
export class DirectionalShadowCulling {
  private readonly viewSphere = new math.Sphere();
  private readonly viewProjection = new math.Matrix4();
  private readonly projection = new math.Matrix4();
  private shadowDistance: number;
  private readonly frustumPlanes: math.Vector4[] = [];
  private readonly casterPlanes: number[] = [];

  setup (camera: Camera, lighting: LightData, maxTextureSize: number, settings?: ModelRenderSettings): ShadowSliceData | undefined {
    const { mainLight: light, mainDirection: direction } = lighting;
    const enabled = settings?.supportsMainLightShadows ?? DEFAULT_SHADOW_SETTINGS.supportsMainLightShadows;
    const distance = Math.min(camera.far, settings?.shadowDistance ?? DEFAULT_SHADOW_SETTINGS.shadowDistance);

    if (!enabled || !light || light.shadows === LightShadows.None || light.shadowStrength <= 0 || distance <= camera.near) {
      return;
    }

    this.updateCullingPlanes(camera, distance, direction);

    const resolution = Math.min(settings?.mainLightShadowmapResolution ?? DEFAULT_SHADOW_SETTINGS.mainLightShadowmapResolution, maxTextureSize);
    const { center, radius } = this.viewSphere;
    const inverseView = camera.getInverseViewMatrix();
    const up = light.transform.getWorldMatrix().transformNormal(math.Vector3.Y, new math.Vector3());

    if (light.followCamera) {
      inverseView.transformNormal(up);
    }
    const view = new math.Matrix4().lookAt(direction, math.Vector3.ZERO, up).transpose();
    const lightCenter = view.transformPoint(inverseView.transformPoint(center, new math.Vector3()));
    const texelSize = 2 * radius / resolution;
    const x = lightCenter.x - lightCenter.x % texelSize;
    const y = lightCenter.y - lightCenter.y % texelSize;
    // 深度范围在包围球两侧各扩展 10%，向光源侧额外留出近裁剪偏移。
    const near = -lightCenter.z - 1.1 * radius - 10 * light.shadowNearPlane;
    const far = -lightCenter.z + 1.1 * radius;

    this.viewProjection.orthographic(x - radius, x + radius, y + radius, y - radius, near, far).multiply(view);

    return {
      settings, light, lightIndex: lighting.mainLightIndex, direction, distance, resolution, texelSize, viewProjection: this.viewProjection,
    };
  }

  /** @internal */
  cullShadowCasters (renderer: Renderer, cullingResults: CullingResults, lightIndex: number, candidates: readonly MeshComponent[]): void {
    const meshes = renderer.cullRenderers(candidates, { planes: this.casterPlanes });
    const casters: ShadowCaster[] = [];
    const bounds = new math.Box3();

    for (const mesh of meshes) {
      const subMeshIndices: number[] = [];

      for (let i = 0; i < mesh.subMeshes.length; i++) {
        if (mesh.subMeshes[i].canCastShadows()) {
          subMeshIndices.push(i);
        }
      }
      if (subMeshIndices.length) {
        casters.push({ mesh, subMeshIndices });
        bounds.expandByBox(mesh.getWorldRenderBounds());
      }
    }
    if (casters.length) {
      cullingResults.setShadowCasters(lightIndex, bounds, () => new DrawShadowsCommand(casters));
    }
  }

  private updateCullingPlanes (camera: Camera, distance: number, direction: math.Vector3): void {
    const projection = camera.getProjectionMatrix();
    const farClip = projection.projectPoint(new math.Vector3(0, 0, -distance)).z;

    if (this.shadowDistance !== distance || !this.projection.equals(projection)) {
      this.shadowDistance = distance;
      this.projection.copyFrom(projection);
      fitShadowSphere(projection.invert(), farClip, this.viewSphere);
    }

    const m = camera.getViewProjectionMatrix().elements;
    const facing: number[] = [];
    const { frustumPlanes, casterPlanes } = this;

    frustumPlanes.length = 0;
    casterPlanes.length = 0;
    for (let axis = 0; axis < 3; axis++) {
      for (let sign = 1; sign >= -1; sign -= 2) {
        const clip = axis === 2 && sign < 0 ? farClip : 1;
        const plane = new math.Vector4(
          m[3] * clip + sign * m[axis], m[7] * clip + sign * m[axis + 4],
          m[11] * clip + sign * m[axis + 8], m[15] * clip + sign * m[axis + 12],
        );

        frustumPlanes.push(plane);
        facing.push(plane.x * direction.x + plane.y * direction.y + plane.z * direction.z);
      }
    }

    // 沿光源方向拉伸视锥。保留背光侧的边界，并沿明暗交界的棱生成侧平面。
    for (let i = 0; i < frustumPlanes.length; i++) {
      if (facing[i] < 0) {
        continue;
      }
      const plane = frustumPlanes[i];

      casterPlanes.push(plane.x, plane.y, plane.z, plane.w);
      if (facing[i] === 0) {
        continue;
      }
      for (let j = 0; j < frustumPlanes.length; j++) {
        if (facing[j] < 0 && (i >> 1) !== (j >> 1)) {
          const edge = plane.clone().multiply(-facing[j]).addScaledVector(frustumPlanes[j], facing[i]);

          casterPlanes.push(edge.x, edge.y, edge.z, edge.w);
        }
      }
    }
  }
}
