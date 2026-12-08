import type { CameraOptions, math } from '@galacean/effects';
import { spec } from '@galacean/effects';
import { Vector2, Vector3, Matrix4 } from './math';
import { PObjectType } from './common';
import { PEntity } from './object';

type Box3 = math.Box3;

const deg2rad = Math.PI / 180;

/**
 * 相机类，支持基础的相机功能
 */
export class PCamera extends PEntity {
  /**
   * 画布宽度
   */
  width = 512;
  /**
   * 画布高度
   */
  height = 512;
  /**
   * 近裁剪平面
   */
  nearPlane = 0.001;
  /**
   * 远裁剪平面
   */
  farPlane = 1000;
  /**
   * Y 轴上视角
   */
  fov = 45;
  /**
   * 视图矩阵
   */
  viewportMatrix = Matrix4.fromIdentity();
  /**
   * 纵横比
   */
  aspect = 1.0;
  /**
   * 剪裁模式，默认是剪裁左右
   */
  clipMode = spec.CameraClipMode.landscape;
  /**
   * 投影矩阵
   */
  projectionMatrix: Matrix4 = new Matrix4();
  /**
   * 相机矩阵
   */
  viewMatrix: Matrix4 = new Matrix4();

  /**
   * 构造函数，创建相机对象
   * @param name - 相机名称
   * @param width - 画布宽度
   * @param height - 画布高度
   * @param data - 投影参数
   */
  constructor (name: string, width: number, height: number, data: Partial<CameraOptions>) {
    super();
    this.type = PObjectType.camera;
    this.visible = false;
    //
    this.name = name;
    this.width = width;
    this.height = height;

    this.nearPlane = data.near ?? 0.001;
    this.farPlane = data.far ?? 1000;
    this.fov = data.fov ?? 45;
    this.aspect = data.aspect ?? (this.width / this.height);
    this.clipMode = data.clipMode ?? spec.CameraClipMode.landscape;
    this.update();
  }

  /**
   * 更新相机矩阵和投影矩阵
   */
  override update (worldMatrix = this.matrix) {
    const reverse = this.clipMode === spec.CameraClipMode.portrait;

    this.projectionMatrix.perspective(this.fov * deg2rad, this.aspect, this.nearPlane, this.farPlane, reverse);
    this.projectionMatrix.premultiply(this.viewportMatrix);
    this.viewMatrix.copyFrom(worldMatrix).invert();
  }

  /**
   * 获取新的透视矩阵，视角大小乘 1.25 倍
   * @param fov - 视角大小
   * @returns 投影矩阵
   */
  getNewProjectionMatrix (fov: number): Matrix4 {
    const reverse = this.clipMode === spec.CameraClipMode.portrait;

    return new Matrix4().perspective(Math.min(fov * 1.25, 140) * deg2rad, this.aspect, this.nearPlane, this.farPlane, reverse).premultiply(this.viewportMatrix);
  }

  /**
   * 计算视角中的包围盒大小
   * @param box - 包围盒
   * @returns 视角中的包围盒
   */
  computeViewAABB (box: Box3): Box3 {
    const tanTheta = Math.tan(this.fov * deg2rad * 0.5);
    const aspect = this.aspect;
    let yFarCoord = 0;
    let yNearCoord = 0;
    let xFarCoord = 0;
    let xNearCoord = 0;

    if (this.isReversed()) {
      xFarCoord = this.farPlane * tanTheta;
      xNearCoord = this.nearPlane * tanTheta;
      yFarCoord = xFarCoord / aspect;
      yNearCoord = xNearCoord / aspect;
    } else {
      yFarCoord = this.farPlane * tanTheta;
      yNearCoord = this.nearPlane * tanTheta;
      xFarCoord = aspect * yFarCoord;
      xNearCoord = aspect * yNearCoord;
    }

    box.makeEmpty();
    const matrix = this.matrix;

    box.expandByPoint(matrix.transformPoint(new Vector3(xFarCoord, yFarCoord, -this.farPlane)));
    box.expandByPoint(matrix.transformPoint(new Vector3(xFarCoord, -yFarCoord, -this.farPlane)));
    box.expandByPoint(matrix.transformPoint(new Vector3(-xFarCoord, yFarCoord, -this.farPlane)));
    box.expandByPoint(matrix.transformPoint(new Vector3(-xFarCoord, -yFarCoord, -this.farPlane)));
    //
    box.expandByPoint(matrix.transformPoint(new Vector3(xNearCoord, yNearCoord, -this.nearPlane)));
    box.expandByPoint(matrix.transformPoint(new Vector3(xNearCoord, -yNearCoord, -this.nearPlane)));
    box.expandByPoint(matrix.transformPoint(new Vector3(-xNearCoord, yNearCoord, -this.nearPlane)));
    box.expandByPoint(matrix.transformPoint(new Vector3(-xNearCoord, -yNearCoord, -this.nearPlane)));

    return box;
  }

  /**
   * 获取画布大小
   * @returns
   */
  getSize (): Vector2 {
    return new Vector2(this.width, this.height);
  }

  /**
   * 是否剪裁上下
   * @returns
   */
  isReversed (): boolean {
    return this.clipMode === spec.CameraClipMode.portrait;
  }

  /**
   * 获取眼睛位置
   * @returns
   */
  getEye (): Vector3 {
    return this.translation;
  }

  /**
   * 设置眼睛位置
   * @param val - 眼睛位置
   */
  setEye (val: Vector3) {
    this.translation = val;
  }
}
