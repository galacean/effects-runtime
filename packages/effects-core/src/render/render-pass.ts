import type { Color } from '@galacean/effects-math/es/core/color';
import type { vec4 } from '@galacean/effects-specification';
import type { Renderer } from '../render';
import type { Texture } from '../texture';
import type { Disposable } from '../utils';
import type { GPUResource } from '../gpu-resource';
import type { GPUFramebuffer } from './gpu-framebuffer';
import type { RenderingData } from './rendering-data';

/** Pass 需要采样的相机资源，可按位组合。 */
export enum RenderPassInput {
  None = 0,
  /** 相机深度纹理，从 BeforeRenderingPostProcessing 阶段开始可采样。 */
  Depth = 1 << 0,
}

/**
 * Custom pass insertion points. Offsets stay within the preceding point's range.
 * Equal event values retain enqueue order; built-in passes follow the renderer's fixed flow.
 */
export enum RenderPassEvent {
  BeforeRendering = 0,
  BeforeRenderingShadows = 50,
  AfterRenderingShadows = 100,
  BeforeRenderingOpaques = 250,
  AfterRenderingOpaques = 300,
  BeforeRenderingSkybox = 350,
  AfterRenderingSkybox = 400,
  BeforeRenderingTransparents = 450,
  AfterRenderingTransparents = 500,
  BeforeRenderingPostProcessing = 550,
  AfterRenderingPostProcessing = 600,
  AfterRendering = 1000,
}

/**
 * RenderPass Attachment 存储类型
 */
export enum RenderPassAttachmentStorageType {
  none = 0,
  color = 1,
  //stencil 8 render buffer
  stencil_8_opaque = 2,
  //depth 16 render buffer
  depth_16_opaque = 3,
  //depth 16 & stencil 8 render buffer
  depth_stencil_opaque = 4,
  //depth 16 texture, need gpu.capability.readableDepthStencilTextures
  depth_16_texture = 5,
  //depth 24 texture, need gpu.capability.readableDepthStencilTextures
  depth_24_stencil_8_texture = 6,
}

/**
 * Attachment 结束后清除行为
 */
export enum TextureStoreAction {
  /**
   * 不清除 Attachment
   */
  store = 0,
  /**
   * 清除 Attachment
   */
  clear = 2,
}

/** 渲染目标需要清除的缓冲区，可按位组合。 */
export enum ClearFlag {
  None = 0,
  Color = 1 << 0,
  Depth = 1 << 1,
  Stencil = 1 << 2,
  DepthStencil = Depth | Stencil,
  ColorStencil = Color | Stencil,
  All = Color | Depth | Stencil,
}

/**
 * RenderPass 结束后的清除行为
 */
export interface RenderPassStoreAction {
  colorAction?: TextureStoreAction,
  depthAction?: TextureStoreAction,
  stencilAction?: TextureStoreAction,
}

export interface RenderPassDepthStencilAttachmentOptions {
  storageType: RenderPassAttachmentStorageType,
  /** Backend-owned attachment storage to share between framebuffers. */
  storage?: GPUResource,
  texture?: Texture,
}

/**
 * RenderPass Attachment 销毁类型
 */
export enum RenderPassDestroyAttachmentType {
  /**
   * 强制销毁
   */
  force = 0,
  /**
   * 保留，不销毁
   */
  keep = 1,
  /**
   * 如果是外部传入的 Attachment，就不销毁
   */
  keepExternal = 2,
  /**
   * 强制销毁
   */
  destroy = force
}

export type RenderPassDestroyOptions = {
  colorAttachment?: RenderPassDestroyAttachmentType,
  depthStencilAttachment?: RenderPassDestroyAttachmentType,
};

let seed = 1;

/**
 * RenderPass 抽象类
 */
export class RenderPass implements Disposable {
  /** 在 Pass 入队时声明所需的相机资源。 */
  input: RenderPassInput = RenderPassInput.None;
  /** undefined 使用当前阶段的默认目标，null 表示屏幕。 */
  target?: GPUFramebuffer | null;
  clearFlag: ClearFlag = ClearFlag.None;
  clearColor?: Color;
  /**
   * 自定义 Pass 的插入阶段及阶段内排序；相同值按入队顺序执行。
   * 内置 Pass 的执行位置由 Renderer 固定编排。
   */
  renderPassEvent: RenderPassEvent = RenderPassEvent.BeforeRendering;
  /**
   * 名称
   */
  name: string = 'RenderPass' + seed++;
  protected disposed = false;
  protected renderer: Renderer;

  constructor (renderer: Renderer) {
    this.renderer = renderer;
  }

  get isDisposed (): boolean {
    return this.disposed;
  }

  get viewport () {
    return this.getViewport();
  }

  /** 指定此 Pass 开始绘制时绑定的渲染目标。 */
  configureTarget (target: GPUFramebuffer | null): void {
    this.target = target;
  }

  /** 配置此 Pass 绘制前对渲染目标的清除行为。 */
  configureClear (clearFlag: ClearFlag, clearColor: Color): void {
    this.clearFlag = clearFlag;
    this.clearColor = clearColor;
  }

  /** 在相机的所有 Pass 执行前准备资源并配置绘制目标。 */
  onCameraSetup (renderer: Renderer, data: RenderingData): void {
    // OVERRIDE
  }

  /** 在已绑定的目标上绘制。 */
  execute (renderer: Renderer, data: RenderingData) {
    // OVERRIDE
  }

  /**
   * 本次相机的所有阶段结束后调用，用于清理借用的资源引用。
   */
  onCameraCleanup (renderer: Renderer, data: RenderingData) {
    // OVERRIDE
  }

  /**
   * 获取当前视口大小，格式：[x偏移，y偏移，宽度，高度]
   */
  getViewport (): vec4 {
    return this.renderer.getViewport();
  }

  /**
   * 销毁 RenderPass
   * @param options - 有选择销毁内部对象
   */
  dispose (options?: RenderPassDestroyOptions) {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
  }
}
