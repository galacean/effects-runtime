import type { Matrix4 } from '@galacean/effects-math/es/core/matrix4';
import { Vector2 } from '@galacean/effects-math/es/core/vector2';
import type { Vector3 } from '@galacean/effects-math/es/core/vector3';
import type { Vector4 } from '@galacean/effects-math/es/core/vector4';
import type { PostProcessVolume } from '../components';
import type { Texture } from '../texture';
import type { CameraData } from './camera-data';
import { RenderList } from './scene-rendering';
import { ContextContainer } from './context-container';
import { ResourceData } from './resource-data';

/** Reused for successive camera views. Passes must not retain per-view data. */
export class RenderingData {
  readonly frameData = new ContextContainer();
  readonly renderList = new RenderList();
  readonly globalUniforms = new GlobalUniforms();
  cameraData?: CameraData;
  /** Scene-selected post-processing volume for this render invocation. */
  globalVolume?: PostProcessVolume;
  /** Whether scene shaders output linear color. */
  outputLinearSpace = false;

  constructor (cameraData?: CameraData) {
    if (cameraData) {
      this.reset(cameraData);
    }
  }

  reset (cameraData: CameraData): void {
    // An interrupted camera can leave its context items active.
    if (this.cameraData) {
      this.clear();
    }
    this.cameraData = cameraData;
    this.frameData.create(ResourceData);
  }

  clear (): void {
    this.frameData.dispose();
    this.cameraData = undefined;
    this.renderList.objects.length = 0;
    this.renderList.groups.clear();
    this.globalUniforms.clear();
    this.globalVolume = undefined;
    this.outputLinearSpace = false;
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
  textures: Record<string, Texture> = {};

  samplers: string[] = [];  // 存放的sampler名称。
  uniforms: string[] = [];  // 存放的uniform名称（不包括sampler）。

  clear (): void {
    clearUniforms(this.floats);
    clearUniforms(this.ints);
    clearUniforms(this.vector3s);
    clearUniforms(this.vector4s);
    clearUniforms(this.matrices);
    clearUniforms(this.textures);
    this.samplers.length = 0;
    this.uniforms.length = 0;
  }
}
