import type { Matrix4 } from '@galacean/effects-math/es/core/matrix4';
import { Vector2 } from '@galacean/effects-math/es/core/vector2';
import type { Vector3 } from '@galacean/effects-math/es/core/vector3';
import type { Vector4 } from '@galacean/effects-math/es/core/vector4';
import type { PostProcessVolume } from '../components';
import type { Texture } from '../texture';
import type { CameraData } from './camera-data';
import type { SceneRendering } from './scene-rendering';
import { ContextContainer } from './context-container';
import type { CullingResults } from './culling';
import { ResourceData } from './resource-data';

/** 绘制用途的位标记。执行一次绘制时选择其中一种。 */
export enum DrawPass {
  /** 空掩码，未选择绘制用途。 */
  None = 0,
  Depth = 1 << 0,
  Forward = 1 << 1,
  Wireframe = 1 << 2,
  /** 常规场景绘制用途。 */
  Default = Depth | Forward,
}

/** Reused for successive camera views. Passes must not retain per-view data. */
export class RenderingData {
  readonly frameData = new ContextContainer();
  readonly globalUniforms = new GlobalUniforms();
  readonly globalMacros: Record<string, number | boolean> = {};
  cameraData?: CameraData;
  scene?: SceneRendering;
  /** @hidden */
  cullResults?: CullingResults;
  /** 调用 drawRendererList 前选择本次绘制用途。 */
  drawPass = DrawPass.None;
  /** Scene-selected post-processing volume for this render invocation. */
  globalVolume?: PostProcessVolume;

  constructor (cameraData?: CameraData) {
    if (cameraData) {
      this.reset(cameraData);
    }
  }

  reset (cameraData: CameraData, scene?: SceneRendering): void {
    // An interrupted camera can leave its context items active.
    if (this.cameraData) {
      this.clear();
    }
    this.cameraData = cameraData;
    this.scene = scene;
    this.globalVolume = scene?.globalVolume;
    this.frameData.create(ResourceData);
  }

  clear (): void {
    this.frameData.dispose();
    this.cameraData = undefined;
    this.scene = undefined;
    this.cullResults = undefined;
    this.globalUniforms.clear();
    this.globalVolume = undefined;
    clearUniforms(this.globalMacros);
    this.drawPass = DrawPass.None;
  }
}

export function getTextureSize (tex?: Texture): Vector2 {
  return tex ? new Vector2(tex.getWidth(), tex.getHeight()) : new Vector2();
}

function clearUniforms (values: Record<string, unknown>): void {
  for (const name in values) {
    delete values[name];
  }
}

export class GlobalUniforms {
  floats: Record<string, number> = {};
  ints: Record<string, number> = {};
  vector3s: Record<string, Vector3> = {};
  vector4s: Record<string, Vector4> = {};
  matrices: Record<string, Matrix4> = {};
  matrixArrays: Record<string, number[]> = {};
  textures: Record<string, Texture> = {};

  samplers: string[] = [];  // 存放的sampler名称。
  uniforms: string[] = [];  // 存放的uniform名称（不包括sampler）。

  clear (): void {
    clearUniforms(this.floats);
    clearUniforms(this.ints);
    clearUniforms(this.vector3s);
    clearUniforms(this.vector4s);
    clearUniforms(this.matrices);
    clearUniforms(this.matrixArrays);
    clearUniforms(this.textures);
    this.samplers.length = 0;
    this.uniforms.length = 0;
  }
}
