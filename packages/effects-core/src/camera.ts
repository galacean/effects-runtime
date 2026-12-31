import { Vector3 } from '@galacean/effects-math/es/core/vector3';
import type { Quaternion } from '@galacean/effects-math/es/core/quaternion';
import { Matrix4 } from '@galacean/effects-math/es/core/matrix4';
import type { Euler } from '@galacean/effects-math/es/core/euler';
import { DEG2RAD } from '@galacean/effects-math/es/core/utils';
import * as spec from '@galacean/effects-specification';
import { Transform } from './transform';
import type { Engine } from './engine';
import type { CullingParameters } from './render/culling';

/** 相机的主视图模式，同一时间只使用一种。 */
export enum ViewMode {
  Lit = 0,
  Unlit = 1,
  /** 仅绘制模型线框。 */
  Wireframe = 2,
  /** 用统一的灰色材质显示光照。 */
  Clay = 3,
  BaseColor = 4,
  WorldNormal = 5,
  Metallic = 6,
  Roughness = 7,
  MaterialAO = 8,
  Opacity = 9,
  Emissive = 10,
  UV = 11,
}

/** 可与主视图模式组合的渲染开关。 */
export enum ViewFlags {
  None = 0,
  /** 在模型表面叠加线框，纯线框模式下跳过叠加。 */
  MeshEdges = 1 << 0,
}

/**
 * 视锥与包围盒相交测试的运算精度。
 * @hidden
 */
export enum FrustumCullingMode {
  Disabled = 0,
  Float64 = 1,
  Float32 = 2,
}

interface CameraOptionsBase {
  /**
   * 相机近平面
   */
  near: number,
  /**
   * 相机远平面
   */
  far: number,
  /**
   * 视锥体垂直视野角度
   */
  fov: number,
  /**
   * 视锥体的长宽比
   */
  aspect: number,
  /**
   * 相机的裁剪模式
   */
  clipMode: spec.CameraClipMode,
}

/**
 * 运行时相机配置。
 */
export interface CameraOptions extends CameraOptionsBase {
  /** @hidden */
  renderMode?: ViewMode,
  /** @hidden */
  renderFlags?: ViewFlags,
  /**
   * 相机的位置
   */
  position: spec.vec3,
  /**
   * 相机的旋转，欧拉角
   */
  rotation: spec.vec3,
  /**
   * 相机的旋转，四元数
   */
  quat?: spec.vec4,
}

export interface CameraOptionsEx extends CameraOptionsBase {
  /** @hidden */
  renderMode: ViewMode,
  /** @hidden */
  renderFlags: ViewFlags,
  /**
   * 相机的位置
   */
  position: Vector3,
  /**
   * 相机的旋转，欧拉角
   */
  rotation: Euler,
  /**
   * 相机的旋转，四元数
   */
  quat?: Quaternion,
}

/**
 * 合成的相机对象，采用透视投影
 */
export class Camera {
  /** @hidden */
  renderMode: ViewMode;
  /** @hidden */
  renderFlags: ViewFlags;
  /** @hidden */
  frustumCullingMode = FrustumCullingMode.Disabled;
  engine: Engine;
  /**
   * @internal
   */
  transform: Transform = new Transform();
  /**
   * 编辑器用于缩放画布
   */
  private viewportMatrix = Matrix4.fromIdentity();
  private options: CameraOptionsBase;
  private viewMatrix = Matrix4.fromIdentity();
  private projectionMatrix = Matrix4.fromIdentity();
  private viewProjectionMatrix = Matrix4.fromIdentity();
  private frustumPlanes?: Float32Array;
  private inverseViewMatrix = Matrix4.fromIdentity();
  private inverseProjectionMatrix: Matrix4 | null;
  private inverseViewProjectionMatrix: Matrix4 | null;
  private dirty = true;

  /**
   *
   * @param name - 相机名称
   * @param options
   */
  constructor (
    public name: string,
    options: Partial<CameraOptions> = {},
  ) {
    const {
      near = 0.1,
      far = 20,
      fov = 60,
      aspect = 1,
      clipMode = spec.CameraClipMode.portrait,
      renderMode = ViewMode.Lit,
      renderFlags = ViewFlags.None,
      position = [0, 0, 8],
      rotation = [0, 0, 0],
    } = options;

    this.options = { near, far, fov, aspect, clipMode };
    this.renderMode = renderMode;
    this.renderFlags = renderFlags;
    this.transform.on('changed', () => {
      this.dirty = true;
    });
    this.transform.setTransform({ position, rotation, quat: options.quat });
    this.updateMatrix();
  }

  /**
   * 设置相机近平面
   * @param near
   */
  set near (near: number) {
    if (this.options.near !== near) {
      this.options.near = near;
      this.dirty = true;
    }
  }
  get near (): number {
    return this.options.near;
  }

  /**
   * 设置相机远平面
   * @param far
   */
  set far (far: number) {
    if (this.options.far !== far) {
      this.options.far = far;
      this.dirty = true;
    }
  }
  get far (): number {
    return this.options.far;
  }

  /**
   * 设置相机视锥体垂直视野角度
   * @param fov
   */
  set fov (fov: number) {
    if (this.options.fov !== fov) {
      this.options.fov = fov;
      this.dirty = true;
    }
  }
  get fov () {
    return this.options.fov;
  }

  /**
   * 设置相机视锥体的长宽比
   * @param aspect
   */
  set aspect (aspect: number) {
    if (this.options.aspect !== aspect) {
      this.options.aspect = aspect;
      this.dirty = true;
    }
  }
  get aspect () {
    return this.options.aspect;
  }

  /**
   * 相机的裁剪模式
   * @param clipMode
   */
  set clipMode (clipMode: spec.CameraClipMode | undefined) {
    if (clipMode !== undefined && this.options.clipMode !== clipMode) {
      this.options.clipMode = clipMode;
      this.dirty = true;
    }
  }
  get clipMode (): spec.CameraClipMode {
    return this.options.clipMode;
  }

  /**
   * 设置相机的本地位置
   * @param value
   */
  set position (value: Vector3) {
    this.transform.setPosition(value.x, value.y, value.z);
  }
  /**
   * 获取相机的本地位置
   */
  get position () {
    return this.transform.position.clone();
  }

  /**
   * 获取相机的世界位置
   * @since 2.3.0
   */
  get worldPosition () {
    return this.transform.getWorldPosition();
  }

  /**
   * 设置相机的旋转角度
   * @param value
   */
  set rotation (value: Euler) {
    this.transform.setRotation(value.x, value.y, value.z);
  }
  get rotation () {
    return this.transform.rotation.clone();
  }

  /**
   * 设置相机变换
   * @param transform
   * @since 2.3.0
   */
  setTransform (transform: Transform) {
    const local = transform.getMatrix().elements;

    this.transform.parentTransform = transform.parentTransform;
    this.transform.setPosition(local[12], local[13], local[14]);
    // 直接使用局部旋转，避免负缩放或零缩放改变相机朝向。
    if (transform.getValid()) {
      this.setQuat(transform.getQuaternion());
    } else {
      this.transform.setQuaternion(0, 0, 0, 1);
    }
    this.transform.setScale(1, 1, 1);
  }

  setViewportMatrix (matrix: Matrix4) {
    this.viewportMatrix = matrix.clone();
    this.dirty = true;
  }

  getViewportMatrix () {
    return this.viewportMatrix;
  }

  /**
   * 获取相机的视图变换矩阵
   * @returns
   */
  getViewMatrix (): Matrix4 {
    this.updateMatrix();

    return this.viewMatrix.clone();
  }

  /**
   * 获取视图变换的逆矩阵
   */
  getInverseViewMatrix (): Matrix4 {
    this.updateMatrix();

    return this.inverseViewMatrix.clone();
  }

  /**
   * 获取相机的投影矩阵
   * @returns
   */
  getProjectionMatrix (): Matrix4 {
    this.updateMatrix();

    return this.projectionMatrix.clone();
  }

  /**
   * 获取相机投影矩阵的逆矩阵
   * @returns
   */
  getInverseProjectionMatrix (): Matrix4 {
    this.updateMatrix();

    return this.inverseProjectionMatrix?.clone() as Matrix4;
  }

  /**
   * 获取相机的 VP 矩阵
   * @returns
   */
  getViewProjectionMatrix (): Matrix4 {
    this.updateMatrix();

    return this.viewProjectionMatrix.clone();
  }

  /**
   * 从当前视图投影矩阵提取六个平面，平面缓冲区由同一相机的后续调用复用。
   * @internal
   */
  getCullingParameters (): CullingParameters | undefined {
    if (this.frustumCullingMode === FrustumCullingMode.Disabled) {
      return;
    }

    this.updateMatrix();
    const m = this.viewProjectionMatrix.elements;
    const planes = this.frustumPlanes ??= new Float32Array(6 * 4);
    let offset = 0;

    for (let axis = 0; axis < 3; axis++) {
      for (let sign = -1; sign <= 1; sign += 2) {
        for (let column = 0; column < 16; column += 4) {
          planes[offset++] = m[column + 3] + sign * m[column + axis];
        }
      }
    }

    return { planes, useFloat32: this.frustumCullingMode === FrustumCullingMode.Float32 };
  }

  /**
   * 获取相机 VP 矩阵的逆矩阵
   * @returns
   */
  getInverseViewProjectionMatrix (): Matrix4 {
    this.updateMatrix();
    if (!this.inverseViewProjectionMatrix) {
      this.inverseViewProjectionMatrix = this.viewProjectionMatrix.clone();
      this.inverseViewProjectionMatrix.invert();
    }

    return this.inverseViewProjectionMatrix.clone();
  }

  /**
   * 根据相机的视图投影矩阵对指定模型矩阵做变换
   * @param out - 结果矩阵
   * @param model - 模型变换矩阵
   */
  getModelViewProjection (out: Matrix4, model: Matrix4) {
    this.updateMatrix();

    return out.multiplyMatrices(this.viewProjectionMatrix, model);
  }

  /**
   * 获取归一化坐标和 3D 世界坐标的换算比例，使用 ViewProjection 矩阵
   * @param z - 当前的位置 z
   */
  getInverseVPRatio (z: number) {
    const pos = new Vector3(this.position.x, this.position.y, z);
    const mat = this.getViewProjectionMatrix();
    const inverseMat = this.getInverseViewProjectionMatrix();

    if (!this.viewportMatrix.isIdentity()) {
      const viewportMatrix = this.viewportMatrix.clone();

      inverseMat.premultiply(viewportMatrix);
      mat.multiply(viewportMatrix.invert());
    }

    const { z: nz } = mat.projectPoint(pos);
    const { x: xMax, y: yMax } = inverseMat.projectPoint(new Vector3(1, 1, nz));
    const { x: xMin, y: yMin } = inverseMat.projectPoint(new Vector3(-1, -1, nz));

    return new Vector3((xMax - xMin) / 2, (yMax - yMin) / 2, 0);
  }

  /**
   * 设置相机的旋转四元数
   * @param value - 旋转四元数
   */
  setQuat (value: Quaternion) {
    this.transform.setQuaternion(value.x, value.y, value.z, value.w);
  }

  /**
   * 获取相机旋转对应的四元数
   * @returns
   */
  getQuat (): Quaternion {
    return this.transform.quat.clone();
  }

  /**
   * 获取相机内部的 options
   * @returns 相机 options
   */
  getOptions (): CameraOptionsEx {
    return {
      ...this.options,
      renderMode: this.renderMode,
      renderFlags: this.renderFlags,
      position: this.position.clone(),
      rotation: this.rotation.clone(),
    };
  }

  /**
   * 复制指定相机元素的属性到当前相机
   * @param camera
   */
  copy (camera: Camera) {
    const {
      near,
      far,
      fov,
      clipMode,
      aspect,
      position,
      rotation,
    } = camera;

    this.near = near;
    this.far = far;
    this.fov = fov;
    this.clipMode = clipMode;
    this.aspect = aspect;
    this.renderMode = camera.renderMode;
    this.renderFlags = camera.renderFlags;
    this.position = position;
    this.rotation = rotation;
    this.updateMatrix();
  }

  /**
   * 更新相机相关的矩阵，获取矩阵前会自动调用
   */
  updateMatrix () {
    if (this.dirty) {
      const { fov, aspect, near, far, clipMode } = this.options;

      this.projectionMatrix.perspective(
        fov * DEG2RAD, aspect, near, far,
        clipMode === spec.CameraClipMode.portrait
      );
      this.projectionMatrix.premultiply(this.viewportMatrix);
      this.transform.getWorldMatrixNoScale(this.inverseViewMatrix);
      this.viewMatrix.copyFrom(this.inverseViewMatrix).invert();
      this.viewProjectionMatrix.multiplyMatrices(this.projectionMatrix, this.viewMatrix);
      this.inverseViewProjectionMatrix = null;
      this.dirty = false;
    }
  }

  /**
   * 将世界坐标转换为屏幕像素坐标
   * @param position - 世界坐标
   * @param out - 输出的屏幕坐标，如果不传则创建新的 Vector3
   * @returns 屏幕坐标 (x, y 为像素坐标，左下角为(0,0)，右上角为(width,height)，z 为深度比例 [0,1]，0=近平面，1=远平面)
   */
  worldToScreenPoint (position: Vector3, out?: Vector3): Vector3 {
    this.updateMatrix();

    const result = out ?? new Vector3();
    const vpMatrix = this.getViewProjectionMatrix();

    // 应用视图投影矩阵，得到 NDC 坐标 [-1, 1]
    result.set(position.x, position.y, position.z);
    vpMatrix.projectPoint(result, result);

    const { width, height } = this.engine.canvas.getBoundingClientRect();

    // 将 NDC 坐标转换为像素坐标
    // NDC: x,y in [-1, 1], 其中 (-1,-1) 是左下角，(1,1) 是右上角
    // Screen: x,y in [0, width/height], 其中 (0,0) 是左下角
    result.x = (result.x + 1) * 0.5 * width;
    result.y = (result.y + 1) * 0.5 * height;
    // 将 NDC z 值从 [-1, 1] 转换为深度比例 [0, 1]
    // -1 (近平面) -> 0, 1 (远平面) -> 1
    result.z = (result.z + 1) * 0.5;

    return result;
  }

  /**
   * 将屏幕像素坐标转换为世界坐标
   * @param position - 屏幕坐标 (x, y 为像素坐标，左下角为(0,0)，z 为深度比例 [0,1]，0=近平面，1=远平面)
   * @param out - 输出的世界坐标，如果不传则创建新的 Vector3
   * @returns 世界坐标
   */
  screenToWorldPoint (position: Vector3, out?: Vector3): Vector3 {
    this.updateMatrix();

    const result = out ?? new Vector3();
    const invVPMatrix = this.getInverseViewProjectionMatrix();

    const { width, height } = this.engine.canvas.getBoundingClientRect();

    // 将像素坐标转换为 NDC 坐标 [-1, 1]
    const ndcX = (position.x / width) * 2 - 1;
    const ndcY = (position.y / height) * 2 - 1;
    // 将深度比例 [0, 1] 转换为 NDC z 值 [-1, 1]
    // 0 (近平面) -> -1, 1 (远平面) -> 1
    const ndcZ = position.z * 2 - 1;

    // 应用逆视图投影矩阵
    result.set(ndcX, ndcY, ndcZ);
    invVPMatrix.projectPoint(result, result);

    return result;
  }
}
