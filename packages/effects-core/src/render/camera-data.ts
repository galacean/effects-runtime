import type { vec4 } from '@galacean/effects-specification';
import type { Camera } from '../camera';
import type { GPUFramebuffer } from './gpu-framebuffer';

export enum CameraType {
  Composition = 1,
  Reflection = 16,
}

/** Per-camera rendering state prepared by the pipeline. The caller owns the output texture. */
export interface CameraData {
  camera: Camera,
  cameraType?: CameraType,
  /** Clear the view to this color before drawing the sky and scene. */
  clearColor?: vec4,
  targetTexture?: GPUFramebuffer | null,
  postProcessEnabled?: boolean,
  /** Whether this view is the last camera submitted by the pipeline. */
  isLastCamera?: boolean,
}
