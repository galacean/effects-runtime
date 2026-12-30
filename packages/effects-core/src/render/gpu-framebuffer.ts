import type { Texture } from '../texture';
import type { RestoreHandler } from '../utils';
import type { RenderPassAttachmentStorageType, RenderPassDepthStencilAttachmentOptions } from './render-pass';
import type { RenderPassDestroyOptions, RenderPassStoreAction } from './render-pass';
import { GPUResource } from '../gpu-resource';

export interface FramebufferProps {
  attachments: Texture[],
  depthStencilAttachment?: RenderPassDepthStencilAttachmentOptions,
  viewport: [x: number, y: number, width: number, height: number],
  storeAction: RenderPassStoreAction,
  name?: string,
  /** Requested sample count. Unsupported counts fall back to a supported count. */
  samples?: number,
}

export enum FilterMode {
  Point = 0,
  Bilinear = 1,
  Trilinear = 2,
}

export enum RenderTextureFormat {
  RGBA32 = 0,
  RGBAHalf = 1,
  /** Sampleable depth attachment without a color buffer. */
  Shadowmap = 2,
}

export enum RenderTextureReadWrite {
  /** Temporary targets default to no color conversion. */
  Default = 0,
  Linear = 1,
  sRGB = 2,
}

export enum TextureDimension {
  Tex2D = 2,
  Cube = 4,
}

/**
 * GPU 帧缓冲资源基类。
 */
export abstract class GPUFramebuffer extends GPUResource implements RestoreHandler {
  depthStencilStorageType: RenderPassAttachmentStorageType;
  name: string;
  viewport: [x: number, y: number, width: number, height: number];
  ready: boolean;
  externalStorage: boolean;
  storeAction: RenderPassStoreAction;

  abstract initialize (): void;

  /** Actual sample count selected by the rendering device. */
  get samples (): number {
    return 1;
  }

  /** Resolves the requested buffer bits. Omitting the mask resolves all attachments. */
  resolve (mask?: number): void {
    // OVERRIDE
  }

  resize (x: number, y: number, width: number, height: number) {
    // OVERRIDE
  }

  /** Attach a texture face and mip level; ordinary 2D targets use the defaults. */
  resetColorTextures (textures: Texture[], cubeFace = 0, mipLevel = 0) {
    // OVERRIDE
  }

  unbind () {
    // OVERRIDE
  }

  bind () {
    // OVERRIDE
  }

  getDepthTexture (): Texture | undefined {
    // OVERRIDE
    return undefined;
  }

  getStencilTexture (): Texture | undefined {
    // OVERRIDE
    return undefined;
  }

  getColorTextures (): Texture[] {
    // OVERRIDE
    return [];
  }

  restore (): void {
    // OVERRIDE
  }

  override dispose (options?: RenderPassDestroyOptions) {
    super.dispose();
  }
}
