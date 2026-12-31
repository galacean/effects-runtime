import type { Engine } from '../engine';
import { glContext } from '../gl';
import { Texture, TextureSourceType } from '../texture';
import { FilterMode, type GPUFramebuffer, RenderTextureFormat, RenderTextureReadWrite, TextureDimension } from './gpu-framebuffer';
import { RenderPassAttachmentStorageType } from './render-pass';

interface Entry {
  RT: GPUFramebuffer,
  lastFrameReleased: number,
  descriptionHash: string,
  isOccupied: boolean,
}

export class RenderTargetPool {
  private temporaryRTs: Entry[] = [];
  private currentFrame = 0;
  private readonly maxUnusedFrames = 4;

  constructor (
    public engine: Engine,
  ) { }

  /**
   * 清理 RenderTarget 池
   * @param force - 是否强制清理所有未占用的 RT
   * @param framesOffset - 自定义未使用帧数阈值，-1 表示使用默认值
   */
  flush (force = false, framesOffset = -1): void {
    this.currentFrame++;

    const threshold = framesOffset >= 0 ? framesOffset : this.maxUnusedFrames;

    for (let i = 0; i < this.temporaryRTs.length; i++) {
      const entry = this.temporaryRTs[i];

      // 强制清理所有未占用的 RT，或清理超过阈值帧数未使用的 RT
      if (!entry.isOccupied && (force || (this.currentFrame - entry.lastFrameReleased) > threshold)) {
        entry.RT.dispose();
        this.temporaryRTs.splice(i--, 1);
      }
    }
  }

  get (
    name: string,
    width: number,
    height: number,
    depthBuffer = 0,
    filter = FilterMode.Bilinear,
    format = RenderTextureFormat.RGBA32,
    readWrite = RenderTextureReadWrite.Default,
    samples = 1,
    dimension = TextureDimension.Tex2D,
    mipCount = 1,
    anisotropic = 4,
  ): GPUFramebuffer {
    const srgb = readWrite === RenderTextureReadWrite.sRGB && format === RenderTextureFormat.RGBA32
      && this.engine.displayServer.renderingDevice.gpuCapability.isWebGL2;
    const internalFormat = srgb ? glContext.SRGB8_ALPHA8 : glContext.RGBA;
    const hash = `${width}_${height}_${depthBuffer}_${filter}_${format}_${internalFormat}_${samples}_${dimension}_${mipCount}_${anisotropic}`;

    for (const entry of this.temporaryRTs) {
      if (!entry.isOccupied && entry.descriptionHash === hash) {
        entry.isOccupied = true;
        entry.RT.name = name;
        if (format !== RenderTextureFormat.Depth) {
          entry.RT.getColorTextures()[0].filterMode = filter;
        }

        return entry.RT;
      }
    }

    let depthType = RenderPassAttachmentStorageType.none;

    if (format === RenderTextureFormat.Depth) {
      depthType = RenderPassAttachmentStorageType.depth_16_texture;
    } else if (depthBuffer === 16) {
      depthType = RenderPassAttachmentStorageType.depth_stencil_opaque;
    } else if (depthBuffer === 24) {
      depthType = RenderPassAttachmentStorageType.depth_24_stencil_8_texture;
    }

    const attachments: Texture[] = [];

    if (format !== RenderTextureFormat.Depth) {
      const colorAttachment = Texture.create(this.engine, {
        sourceType: TextureSourceType.framebuffer,
        target: dimension === TextureDimension.Cube ? glContext.TEXTURE_CUBE_MAP : glContext.TEXTURE_2D,
        data: { width, height },
        mipLevelCount: mipCount,
        internalFormat,
        format: glContext.RGBA,
        type: format === RenderTextureFormat.RGBAHalf ? glContext.HALF_FLOAT : glContext.UNSIGNED_BYTE,
        anisotropic,
      });

      colorAttachment.filterMode = filter;
      attachments.push(colorAttachment);
    }
    const newFramebuffer = this.engine.displayServer.renderingDevice.createFramebuffer({
      name,
      samples,
      storeAction: {},
      viewport: [0, 0, width, height],
      attachments,
      depthStencilAttachment: { storageType: depthType },
    });

    newFramebuffer.initialize();

    const entry: Entry = {
      RT: newFramebuffer,
      lastFrameReleased: 0,
      descriptionHash: hash,
      isOccupied: true,
    };

    this.temporaryRTs.push(entry);

    return entry.RT;
  }

  /**
   * 释放 RenderTarget，使其可以被复用
   * @param rt - 要释放的 GPUFramebuffer
   */
  release (rt: GPUFramebuffer): void {
    for (const entry of this.temporaryRTs) {
      if (entry.RT === rt) {
        entry.isOccupied = false;
        entry.lastFrameReleased = this.currentFrame;

        break;
      }
    }
  }

  dispose (): void {
    for (const entry of this.temporaryRTs) {
      entry.RT.dispose();
    }
  }
}
