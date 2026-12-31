import type { Camera, CullingResults, Renderer, RendererListCommand, RenderStateOverrides } from '@galacean/effects';
import { glContext, intersectsPlanes, math } from '@galacean/effects';
import type { LightComponent } from '../plugin/light-component';
import type { MeshComponent } from '../plugin/mesh-component';
import type { LightData } from './lighting';
import type { ModelRenderSettings } from './scene';
import { DEFAULT_SHADOW_SETTINGS, getShadowCascadeSplits, LightShadows, ShadowCastingMode } from './shadow-options';

const sphereIterations = 64;
const shadowOverrides: RenderStateOverrides = {
  blending: false,
  depthTest: true,
  depthMask: true,
  depthFunc: glContext.LEQUAL,
};
const twoSidedShadowOverrides: RenderStateOverrides = { ...shadowOverrides, culling: false };

interface ShadowCaster {
  readonly mesh: MeshComponent,
  readonly subMeshIndices: readonly number[],
}

class DrawShadowsCommand implements RendererListCommand {
  constructor (private readonly casters: readonly ShadowCaster[]) {}

  execute (renderer: Renderer): void {
    for (const { mesh, subMeshIndices } of this.casters) {
      const overrides = mesh.shadowCastingMode === ShadowCastingMode.TwoSided ? twoSidedShadowOverrides : shadowOverrides;

      mesh.drawSubMeshes(renderer, subMeshIndices, overrides);
    }
  }
}

/** @internal */
export interface MainLightShadow {
  readonly settings?: ModelRenderSettings,
  readonly lightIndex: number,
  readonly light: LightComponent,
  readonly direction: math.Vector3,
  readonly distance: number,
  readonly atlasWidth: number,
  readonly atlasHeight: number,
  readonly slices: readonly ShadowSliceData[],
}

class ShadowSplitData {
  readonly cullingSphere = new math.Vector4();
  readonly planes: number[] = [];
  near = 0;
  far = 0;
}

class ShadowSliceData {
  readonly viewSphere = new math.Sphere();
  readonly lightSpaceCenter = new math.Vector3();
  readonly splitData = new ShadowSplitData();
  readonly viewProjection = new math.Matrix4();
  readonly shadowTransform = new math.Matrix4();
  offsetX = 0;
  offsetY = 0;
  resolution = 0;
  texelSize = 0;

  update (
    index: number, inverseView: math.Matrix4, lightView: math.Matrix4, shadowNearPlane: number,
    resolution: number, atlasWidth: number, atlasHeight: number,
  ): void {
    const center = inverseView.transformPoint(this.viewSphere.center, this.lightSpaceCenter);
    const radius = this.viewSphere.radius;

    this.splitData.cullingSphere.set(center.x, center.y, center.z, radius);
    const lightCenter = lightView.transformPoint(center);
    const cascaded = resolution < atlasWidth;
    // 级联投影每侧扩展五个原始纹素，深度范围仍按分割球半径计算。
    const diameter = 2 * radius;
    const width = cascaded ? diameter + diameter / resolution * 10 : diameter;
    const halfSize = width * 0.5;
    const texelSize = width / resolution;
    const x = lightCenter.x - lightCenter.x % texelSize;
    const y = lightCenter.y - lightCenter.y % texelSize;
    const near = -lightCenter.z - 1.1 * radius - 10 * Math.max(0, shadowNearPlane);
    const far = -lightCenter.z + 1.1 * radius;

    this.viewProjection.orthographic(x - halfSize, x + halfSize, y + halfSize, y - halfSize, near, far).multiply(lightView);
    this.resolution = resolution;
    this.texelSize = texelSize;
    this.offsetX = (index % 2) * resolution;
    this.offsetY = Math.floor(index / 2) * resolution;
    const scaleX = 0.5 * resolution / atlasWidth;
    const scaleY = 0.5 * resolution / atlasHeight;

    this.shadowTransform.set(
      scaleX, 0, 0, 0,
      0, scaleY, 0, 0,
      0, 0, 0.5, 0,
      this.offsetX / atlasWidth + scaleX, this.offsetY / atlasHeight + scaleY, 0.5, 1,
    ).multiply(this.viewProjection);
  }
}

/** 在相机空间拟合包围球，保持投影尺寸不随相机旋转或场景物体移动而改变。 */
function fitShadowSphere (inverseProjection: math.Matrix4, nearClip: number, farClip: number, sphere: math.Sphere): void {
  const corners: math.Vector3[] = [];
  const center = new math.Vector3();

  for (const z of [nearClip, farClip]) {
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

function distanceToCenterSquared (point: math.Vector3, sphere: math.Vector4): number {
  return (point.x - sphere.x) ** 2 + (point.y - sphere.y) ** 2 + (point.z - sphere.z) ** 2;
}

/** @internal */
export class DirectionalShadowCulling {
  private readonly slices: ShadowSliceData[] = [];
  private readonly splits: number[] = [];
  private readonly projection = new math.Matrix4();
  private readonly lightView = new math.Matrix4();
  private shadowDistance: number;
  private readonly frustumPlanes: math.Vector4[] = [];
  private readonly facing: number[] = [];
  private readonly casterPlanes: number[] = [];
  private readonly casterSphere = new math.Sphere();
  private readonly lightSpaceCasterCenter = new math.Vector3();
  private readonly shadowEnd = new math.Vector3();

  setup (camera: Camera, lighting: LightData, maxTextureSize: number, settings?: ModelRenderSettings): MainLightShadow | undefined {
    const { mainLight: light, mainDirection: direction } = lighting;
    const enabled = settings?.supportsMainLightShadows ?? DEFAULT_SHADOW_SETTINGS.supportsMainLightShadows;
    const distance = Math.min(camera.far, settings?.shadowDistance ?? DEFAULT_SHADOW_SETTINGS.shadowDistance);
    // 各级共用阴影覆盖范围，在切分前检查它占相机视锥深度的比例。
    const minShadowDistance = camera.near + (camera.far - camera.near) * 1e-5;

    if (!enabled || !light || light.shadows === LightShadows.None || light.shadowStrength <= 0 || distance <= minShadowDistance) {
      return;
    }

    const splits = getShadowCascadeSplits(settings);
    const atlasWidth = Math.min(settings?.mainLightShadowmapResolution ?? DEFAULT_SHADOW_SETTINGS.mainLightShadowmapResolution, maxTextureSize);
    const resolution = splits.length ? atlasWidth >> 1 : atlasWidth;
    const atlasHeight = splits.length === 1 ? resolution : atlasWidth;
    const inverseView = lighting.getInverseViewMatrix(camera);
    const up = light.transform.getWorldMatrix().transformNormal(math.Vector3.Y, new math.Vector3());

    if (light.followCamera) {
      inverseView.transformNormal(up);
    }
    this.lightView.lookAt(direction, math.Vector3.ZERO, up).transpose();

    const projection = camera.getProjectionMatrix();
    const farClip = projection.projectPoint(new math.Vector3(0, 0, -distance)).z;

    this.updateViewSpheres(projection, camera.near, distance, farClip, splits);
    this.updateCullingPlanes(camera, farClip, direction);
    for (let i = 0; i < this.slices.length; i++) {
      this.slices[i].update(i, inverseView, this.lightView, light.shadowNearPlane, resolution, atlasWidth, atlasHeight);
    }

    return {
      settings, light, lightIndex: lighting.mainLightIndex, direction, distance, atlasWidth, atlasHeight, slices: this.slices,
    };
  }

  /** @internal */
  cullShadowCasters (renderer: Renderer, cullingResults: CullingResults, shadow: MainLightShadow, candidates: readonly MeshComponent[]): void {
    const meshes = renderer.cullRenderers(candidates, { planes: this.casterPlanes });
    const casters: ShadowCaster[][] = [];
    const bounds = new math.Box3();

    for (let i = 0; i < this.slices.length; i++) {
      casters.push([]);
    }
    for (const mesh of meshes) {
      const meshBounds = mesh.getWorldRenderBounds();
      const mask = this.computeVisibleSplitMask(meshBounds, shadow.direction);

      if (!mask) {
        continue;
      }
      const subMeshIndices: number[] = [];

      for (let i = 0; i < mesh.subMeshes.length; i++) {
        if (mesh.subMeshes[i].canCastShadows()) {
          subMeshIndices.push(i);
        }
      }
      if (!subMeshIndices.length) {
        continue;
      }
      const caster = { mesh, subMeshIndices };

      bounds.expandByBox(meshBounds);
      for (let i = 0; i < this.slices.length; i++) {
        if (mask & (1 << i)) {
          casters[i].push(caster);
        }
      }
    }
    if (!bounds.isEmpty()) {
      cullingResults.setShadowCasters(shadow.lightIndex, bounds, splitIndex => new DrawShadowsCommand(casters[splitIndex]));
    }
  }

  private updateViewSpheres (projection: math.Matrix4, near: number, distance: number, farClip: number, splits: readonly number[]): void {
    let changed = this.splits.length !== splits.length;

    for (let i = 0; i < splits.length; i++) {
      changed ||= this.splits[i] !== splits[i];
    }
    if (!changed && this.shadowDistance === distance && this.projection.equals(projection)) {
      return;
    }
    this.shadowDistance = distance;
    this.projection.copyFrom(projection);
    this.splits.length = 0;
    this.splits.push(...splits);
    const inverseProjection = projection.invert();
    let nearClip = -1;
    let splitNear = near;

    this.slices.length = splits.length + 1;
    for (let i = 0; i < this.slices.length; i++) {
      const slice = this.slices[i] ??= new ShadowSliceData();
      const splitFar = i === splits.length ? distance : near + (distance - near) * splits[i];
      const splitClip = i === splits.length ? farClip : this.projection.projectPoint(new math.Vector3(0, 0, -splitFar)).z;

      fitShadowSphere(inverseProjection, nearClip, splitClip, slice.viewSphere);
      // 分割球可能覆盖下一段视锥，接收区域延伸到球的最远点。
      slice.splitData.near = splitNear;
      slice.splitData.far = Math.min(distance, slice.viewSphere.radius - slice.viewSphere.center.z);
      splitNear = splitFar;
      nearClip = splitClip;
    }
  }

  private updateCullingPlanes (camera: Camera, farClip: number, direction: math.Vector3): void {
    const m = camera.getViewProjectionMatrix().elements;
    const { frustumPlanes, facing } = this;
    let index = 0;

    for (let axis = 0; axis < 3; axis++) {
      for (let sign = 1; sign >= -1; sign -= 2) {
        const clip = axis === 2 && sign < 0 ? farClip : 1;
        const plane = frustumPlanes[index] ??= new math.Vector4();

        plane.set(
          m[3] * clip + sign * m[axis], m[7] * clip + sign * m[axis + 4],
          m[11] * clip + sign * m[axis + 8], m[15] * clip + sign * m[axis + 12],
        );
        plane.multiply(1 / Math.hypot(plane.x, plane.y, plane.z));
        facing[index++] = plane.x * direction.x + plane.y * direction.y + plane.z * direction.z;
      }
    }
    this.buildCasterPlanes(this.casterPlanes);
    if (this.slices.length === 1) {
      return;
    }

    // 各级共用视锥侧面，只移动近、远平面。保留完整视锥用于计算阴影长度。
    const near = frustumPlanes[4];
    const far = frustumPlanes[5];
    const nearW = near.w;
    const farW = far.w;

    for (const { splitData } of this.slices) {
      near.w = nearW + camera.near - splitData.near;
      far.w = farW - this.shadowDistance + splitData.far;
      this.buildCasterPlanes(splitData.planes);
    }
    near.w = nearW;
    far.w = farW;
  }

  private buildCasterPlanes (casterPlanes: number[]): void {
    const { frustumPlanes, facing } = this;

    // 沿光源方向拉伸视锥。保留背光侧的边界，并沿明暗交界的棱生成侧平面。
    casterPlanes.length = 0;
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
          const other = frustumPlanes[j];

          casterPlanes.push(
            other.x * facing[i] - plane.x * facing[j], other.y * facing[i] - plane.y * facing[j],
            other.z * facing[i] - plane.z * facing[j], other.w * facing[i] - plane.w * facing[j],
          );
        }
      }
    }
  }

  /** 沿光线找出视锥出口，再按投射物半径补足斜交平面处的阴影长度。 */
  private getShadowLength (center: math.Vector3, radius: number): number {
    let length = Infinity;
    let exitPlaneDistance = 0;

    for (let i = 0; i < this.frustumPlanes.length; i++) {
      const cosine = this.facing[i];

      if (cosine <= 1e-6) {
        continue;
      }
      const plane = this.frustumPlanes[i];
      const planeDistance = plane.x * center.x + plane.y * center.y + plane.z * center.z + plane.w;
      const distance = planeDistance / cosine;

      if (distance > 0 && distance < length) {
        length = distance;
        exitPlaneDistance = planeDistance;
      }
    }
    if (length === Infinity) {
      return 0;
    }

    // 由出口距离和垂距求夹角，分别修正垂直入射和掠射时的分母。
    const epsilon = 0.0001;
    const cosine = exitPlaneDistance / (length + epsilon);
    const cotangent = cosine / Math.sqrt(1 - cosine * cosine);

    return length + radius / (cotangent + epsilon);
  }

  private computeVisibleSplitMask (bounds: math.Box3, direction: math.Vector3): number {
    if (this.slices.length === 1) {
      return 1;
    }
    const { center, radius } = bounds.getBoundingSphere(this.casterSphere);
    const length = this.getShadowLength(center, radius);
    const end = this.shadowEnd.copyFrom(center).addScaledVector(direction, -length);
    const caster = this.lightView.transformPoint(center, this.lightSpaceCasterCenter);
    let mask = 0;

    for (let i = 0; i < this.slices.length; i++) {
      const { lightSpaceCenter, splitData } = this.slices[i];
      const sphere = splitData.cullingSphere;
      const distanceSq = (caster.x - lightSpaceCenter.x) ** 2 + (caster.y - lightSpaceCenter.y) ** 2;
      const radiusSq = (sphere.w + radius) ** 2;

      // 光线沿光源空间的负 Z 轴传播，先检查投影重叠，再排除位于分割球后方的投射物。
      if (distanceSq > radiusSq || caster.z < lightSpaceCenter.z - Math.sqrt(radiusSq - distanceSq)) {
        continue;
      }
      mask |= 1 << i;

      // 阴影胶囊的两个端球都完全落在当前分割球内时，后续级联不会采样它。
      const margin = sphere.w - radius;
      const marginSq = margin * margin;

      if (margin > 0 && distanceToCenterSquared(center, sphere) < marginSq && distanceToCenterSquared(end, sphere) < marginSq) {
        break;
      }
    }

    // 跨级裁剪完成后，只对候选级联做包围盒与平面的相交测试。
    for (let i = 0; i < this.slices.length; i++) {
      const bit = 1 << i;

      if ((mask & bit) && !intersectsPlanes(bounds, this.slices[i].splitData)) {
        mask &= ~bit;
      }
    }

    return mask;
  }
}
