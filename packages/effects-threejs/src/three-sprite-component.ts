import type { Renderer } from '@galacean/effects-core';
import { DrawPass, SpriteComponent, effectsClass, glContext, spec } from '@galacean/effects-core';
import type { ThreeMaterial } from './material';
import * as THREE from 'three';
import type { RenderingDeviceThree } from './rendering-device-three';
import { getThreeGeometry } from './three-geometry';

@effectsClass(spec.DataType.SpriteComponent)
export class ThreeSpriteComponent extends SpriteComponent {
  threeMesh: THREE.Mesh | THREE.LineSegments;
  /**
   * 设置 mesh 的渲染顺序
   *
   * @param v - 顺序 index
   */
  override set priority (v: number) {
    if (this.threeMesh) {
      this.threeMesh.renderOrder = v;
    }
  }

  /**
   * 获取 mesh 的渲染顺序
   */
  override get priority () {
    return this.threeMesh.renderOrder;
  }

  /**
   * TODO: 待移除
   * 设置 mesh 可见性
   *
   * @param val - 可见性开关
   */
  override setVisible (val: boolean): void {
    this.threeMesh.visible = val;
  }

  /**
   * TODO: 待移除
   * 获取 mesh 的可见性
   *
   * @returns
   */
  override getVisible (): boolean {
    return this.threeMesh.visible;
  }

  override get enabled () {
    return this.threeMesh.visible;
  }
  override set enabled (value: boolean) {
    this.threeMesh.visible = value;
    if (value) {
      this.onEnable();
    }
  }

  /**
   * 销毁方法
   *
   */
  override dispose (): void {
    if (!this.isActiveAndEnabled) {
      this.threeMesh.clear();
    }
    super.dispose();
  }

  override fromData (data: spec.SpriteComponentData): void {
    super.fromData(data);
    if (!this.threeMesh) {
      const nativeGeometry = getThreeGeometry(this.geometry);

      if (this.geometry.mode === glContext.LINES) {
        this.threeMesh = new THREE.LineSegments(
          nativeGeometry,
          (this.material as ThreeMaterial).material);
      } else {
        this.threeMesh = new THREE.Mesh(
          nativeGeometry,
          (this.material as ThreeMaterial).material
        );
      }
    }
  }

  override onDisable (): void {
    super.onDisable();
    this.threeMesh.removeFromParent();
  }

  override render (renderer: Renderer): void {
    if ((renderer.renderingData.drawPass & DrawPass.Default) === 0 || !this.isActiveAndEnabled) {
      return;
    }
    if (!this.threeMesh.parent) {
      (this.engine.displayServer.renderingDevice as RenderingDeviceThree).threeGroup.add(this.threeMesh);
    }
    this.threeMesh.geometry = getThreeGeometry(this.geometry);
    this.material.setVector2('_Size', this.transform.size);
    this.material.setMatrix('effects_ObjectToWorld', this.transform.getWorldMatrix());
    this.material.use(renderer, renderer.renderingData.globalUniforms);
  }

  override onDestroy (): void {
    this.threeMesh.clear();
  }
}
