import type { Camera } from '../camera';
import type { GPUFramebuffer } from './gpu-framebuffer';

/** Per-camera rendering state prepared by the pipeline. The caller owns the output texture. */
export interface CameraData {
  camera: Camera,
  targetTexture?: GPUFramebuffer | null,
  postProcessEnabled?: boolean,
  /** Whether this view is the last camera submitted by the pipeline. */
  isLastCamera?: boolean,
}
