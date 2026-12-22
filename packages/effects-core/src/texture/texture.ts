import type { GPUTexture } from './gpu-texture';
import { getDefaultTextureFactory } from './texture-factory';
import * as spec from '@galacean/effects-specification';
import { Asset } from '../asset';
import { effectsClass } from '../decorators';
import { TextureSourceType } from './types';
import { getTextureLayerSource, getTextureSourceSize } from './utils';
import type { TextureFactorySourceFrom, TextureSourceOptions, TextureDataType, TextureOptionsBase, EnvironmentTextureData } from './types';
import { glContext } from '../gl';
import type { Engine } from '../engine';
import { loadImage, loadVideo } from '../downloader';
import { generateGUID, throwDestroyedError } from '../utils';
import { logger } from '../utils/logger';
import { VideoFrameTracker } from './video-frame-tracker';
import { expandRGBDTexture } from './rgbd-texture';

let seed = 1;

/**
 * Texture 资产，组合后端 GPUTexture。
 */
@effectsClass(spec.DataType.Texture)
export class Texture extends Asset {
  /**
   * Texture 名称
   */
  name: string;
  sourceFrom?: TextureFactorySourceFrom;
  sourceType?: TextureSourceType;
  source: TextureSourceOptions;
  /** Owned single-level cubemaps for environment sampling without shader texture LOD. */
  lodTextureHigh?: Texture;
  lodTextureMid?: Texture;
  lodTextureLow?: Texture;
  private layerCount = 0;
  /** Individual layers requested by renderers without array texture support. */
  private layerTextures?: Texture[];

  /**
   * Texture 源数据宽度，不随 GPU 缩放或卸载改变。
   */
  width: number;
  /**
   * Texture 源数据高度，不随 GPU 缩放或卸载改变。
   */
  height: number;
  /**
   * Texture 的全局唯一 id
   */
  readonly id: string;

  protected destroyed = false;
  protected offloaded: boolean;
  private gpuTexture?: GPUTexture;
  private rgbd = false;
  /**
   * 仅持有 fromVideo 创建的视频源，外部传入和克隆的视频源由原所有者释放。
   */
  private ownedVideo?: HTMLVideoElement;
  private videoFrameTracker?: VideoFrameTracker;

  /**
   * 创建一个新的 Texture 对象。
   */
  static create: (engine: Engine, options?: TextureSourceOptions) => Texture;

  /**
   * 通过 URL 创建 Texture 对象。
   * @param url - 要创建的 Texture URL
   * @since 2.0.0
   */
  static async fromImage (
    url: string,
    engine: Engine,
    options?: TextureOptionsBase,
  ): Promise<Texture> {
    const image = await loadImage(url);

    const texture = Texture.create(engine, {
      sourceType: TextureSourceType.image,
      image,
      target: glContext.TEXTURE_2D,
      id: generateGUID(),
      flipY: true,
      ...options,
    });

    texture.initialize();

    return texture;
  }

  /**
   * 通过视频 URL 创建 Texture 对象。
   * 创建的视频源在纹理换源或销毁时释放。
   * @param url - 要创建的 Texture URL
   * @param engine - 引擎对象
   * @param options - 可选的 Texture 选项
   * @returns
   * @since 2.1.0
   */
  static async fromVideo (
    url: string,
    engine: Engine,
    options?: TextureOptionsBase,
  ): Promise<Texture> {
    const video = await loadVideo(url);

    const texture = Texture.create(engine, {
      sourceType: TextureSourceType.video,
      video,
      id: generateGUID(),
      flipY: true,
      ...options,
    });

    texture.ownedVideo = video;
    texture.initialize();

    return texture;
  }

  /**
   * 通过数据创建 Texture 对象。
   * @param data - 要创建的 Texture 数据
   * @param options - 可选的 Texture 选项
   */
  static createWithData: (
    engine: Engine,
    data?: TextureDataType,
    options?: Record<string, any>,
  ) => Texture;

  constructor (engine: Engine, source?: TextureSourceOptions) {
    super(engine);
    this.id = 'Tex' + seed++;
    if (source) {
      this.fromData(source as unknown as spec.EffectsObjectData);
    }
  }

  get isDestroyed (): boolean {
    return this.destroyed;
  }

  /** Whether the uploaded texture still requires RGBD decoding when sampled. */
  get isRGBD (): boolean {
    this.initialize();

    return this.rgbd;
  }

  /** @hidden Whether sampling the texture performs hardware sRGB decoding. */
  get useSRGBBuffer (): boolean {
    const { internalFormat } = this.source;

    return internalFormat === glContext.SRGB8_ALPHA8 || internalFormat === glContext.SRGB8;
  }

  /** @hidden Whether environment samples require shader gamma decoding. */
  get gammaSpace (): boolean {
    const { isRGBD, gammaSpace, type } = this.source;

    // RGBD decoding already returns linear radiance, including after GPU expansion.
    return !isRGBD && !this.useSRGBBuffer && (gammaSpace ?? (type === glContext.UNSIGNED_BYTE && !this.environment));
  }

  get environment (): EnvironmentTextureData | undefined {
    return this.source.target === glContext.TEXTURE_CUBE_MAP && 'environment' in this.source
      ? this.source.environment : undefined;
  }

  /**
   * 获取 Texture 的宽度。
   */
  getWidth () {
    return this.width || 0;
  }

  /**
   * 获取 Texture 的高度。
   */
  getHeight () {
    return this.height || 0;
  }

  /** @hidden */
  getLayers (): number {
    return this.layerCount;
  }

  /** @hidden */
  getLayerData (layer: number): Texture | null {
    const existing = this.layerTextures?.[layer];

    if (existing) {
      return existing;
    }
    const source = this.source;

    if (source.sourceType !== TextureSourceType.layers || !source.layers?.[0][layer]) {
      return null;
    }
    const texture = new Texture(this.engine, getTextureLayerSource(source, layer));

    this.layerTextures ??= [];
    this.layerTextures[layer] = texture;

    return texture;
  }

  /** @hidden */
  hasLayerTexture (texture: Texture): boolean {
    return this.layerTextures?.includes(texture) ?? false;
  }

  /**
   * Refreshes the current video frame through the texture backend.
   * @param force - Bypass new-frame detection for seeks and other immediate refreshes.
   * @returns Whether a ready frame was submitted to the backend.
   */
  uploadCurrentVideoFrame (force = false): boolean {
    if (this.destroyed || this.source.sourceType !== TextureSourceType.video || !this.source.video || !this.gpuTexture?.isInitialized) {
      return false;
    }
    const video = this.source.video;
    const tracker = this.getVideoFrameTracker(video);

    if (video.readyState < 2 || video.seeking) {
      return false;
    }
    if (!force && this.width === video.videoWidth && this.height === video.videoHeight && !tracker.shouldUpload()) {
      return false;
    }
    this.update({ video });

    return true;
  }

  private getVideoFrameTracker (video: HTMLVideoElement): VideoFrameTracker {
    if (this.videoFrameTracker?.video !== video) {
      this.disposeVideoFrameTracker();
      this.videoFrameTracker = new VideoFrameTracker(video);
    }

    return this.videoFrameTracker;
  }

  private markVideoFrameUploaded (): void {
    if (this.source.sourceType === TextureSourceType.video && this.source.video) {
      const { video } = this.source;

      this.width = video.videoWidth;
      this.height = video.videoHeight;
      this.getVideoFrameTracker(video).markUploaded();
    }
  }

  private disposeVideoFrameTracker (): void {
    this.videoFrameTracker?.dispose();
    this.videoFrameTracker = undefined;
  }

  /**
   * 释放 Texture GPU 资源。
   * 注意：该方法只释放资源，并不销毁 GPU textureBuffer 对象。
   * @override
   */
  offloadData (): void {
    if (!this.gpuTexture?.isInitialized || !getDefaultTextureFactory().canOffloadTexture(this.source.sourceFrom)) {
      return;
    }
    this.gpuTexture?.offloadData();
    this.offloaded = true;
  }

  /**
   * 重新加载 Texture  GPU 资源。
   * @override
   */
  async reloadData (): Promise<void> {
    if (this.offloaded) {
      await getDefaultTextureFactory().reload(this);
    }
  }

  /**
   * 更新 Texture 源数据。
   * @param options - 创建 Texture 选项
   */
  updateSource (options: TextureSourceOptions): void {
    this.disposeVideoFrameTracker();
    this.source = this.assembleOptions({ ...this.source, ...options } as TextureSourceOptions);
    this.disposeOwnedVideo(this.source);
    this.sourceType = this.source.sourceType;
    this.sourceFrom = this.source.sourceFrom;
    [this.width, this.height] = getTextureSourceSize(this.source);
    this.updateLayerTextures();
    this.updateLodTextures();
    this.update(this.source);
  }

  update (options: TextureSourceOptions): void {
    if (!this.gpuTexture?.isInitialized) {
      return;
    }
    if (!this.prepareSource()) {
      this.gpuTexture.update(this.source, options);
    }
    this.markVideoFrameUploaded();
  }

  private prepareSource (): boolean {
    const source = this.source;
    const isRGBD = source.isRGBD === true;
    const expanded = isRGBD
      && (source.target === glContext.TEXTURE_CUBE_MAP && source.sourceType === TextureSourceType.mipmaps
        || source.target === glContext.TEXTURE_2D && source.sourceType === TextureSourceType.image)
      && expandRGBDTexture(this, source);

    this.rgbd = isRGBD && !expanded;

    return expanded;
  }

  private updateLayerTextures (): void {
    const source = this.source;

    // Keep the depth available after release() drops the CPU pixels.
    this.layerCount = source.sourceType === TextureSourceType.layers ? source.layers[0].length : 0;
    if (!this.layerTextures) {
      return;
    }
    for (let i = 0; i < this.layerTextures.length; i++) {
      const texture = this.layerTextures[i];

      if (!texture) {
        continue;
      }
      if (source.sourceType === TextureSourceType.layers && i < this.layerCount) {
        texture.updateSource(getTextureLayerSource(source, i));
      } else {
        texture.dispose();
      }
    }
    this.layerTextures.length = Math.min(this.layerTextures.length, this.layerCount);
  }

  private updateLodTextures (): void {
    this.disposeLodTextures();
    const source = this.source;

    if (source.target !== glContext.TEXTURE_CUBE_MAP || source.sourceType !== TextureSourceType.mipmaps
      || !source.environment || this.engine.displayServer.renderingDevice.gpuCapability.detail.shaderTextureLod) {
      return;
    }
    const { lodGenerationScale, lodGenerationOffset } = source.environment;
    const maxLod = Math.floor(Math.log2(this.width)) * lodGenerationScale + lodGenerationOffset;

    const createLodTexture = (roughness: number) => {
      const mipLevel = lodGenerationOffset + (maxLod - lodGenerationOffset) * roughness;
      const lod = Math.round(Math.max(0, Math.min(maxLod, mipLevel)));

      return Texture.create(this.engine, {
        ...source,
        id: generateGUID(),
        sourceFrom: undefined,
        gammaSpace: this.gammaSpace,
        environment: undefined,
        mipmaps: [source.mipmaps[lod]],
        minFilter: glContext.LINEAR,
      });
    };

    this.lodTextureHigh = createLodTexture(0);
    this.lodTextureMid = createLodTexture(0.5);
    this.lodTextureLow = createLodTexture(1);
  }

  private disposeLodTextures (): void {
    this.lodTextureHigh?.dispose();
    this.lodTextureMid?.dispose();
    this.lodTextureLow?.dispose();
    this.lodTextureHigh = undefined;
    this.lodTextureMid = undefined;
    this.lodTextureLow = undefined;
  }

  /**
   * 初始化 GPU 资源
   * @override
   */
  initialize (): void {
    if (this.gpuTexture?.isInitialized) {
      return;
    }
    if (this.source.sourceType === TextureSourceType.layers && this.engine.displayServer.renderingDevice.gpuCapability.level !== 2) {
      for (let i = 0; i < this.layerCount; i++) {
        this.getLayerData(i)!.initialize();
      }

      return;
    }
    this.engine.effectsObjectServer.addTexture(this);
    if (!this.prepareSource()) {
      this.getGPUTexture().initialize(this.source);
    }
    this.markVideoFrameUploaded();
    this.release();
  }

  getGPUTexture (): GPUTexture {
    if (!this.gpuTexture) {
      this.gpuTexture = this.engine.displayServer.renderingDevice.createTexture();
    }

    return this.gpuTexture;
  }

  restore (): void {
    if (!this.prepareSource()) {
      this.getGPUTexture().restore(this.source);
    }
    this.markVideoFrameUploaded();
  }

  override fromData (data: spec.EffectsObjectData): void {
    this.disposeVideoFrameTracker();
    super.fromData(data);
    this.source = this.assembleOptions(data as unknown as TextureSourceOptions);
    this.disposeOwnedVideo(this.source);
    this.sourceType = this.source.sourceType;
    this.sourceFrom = this.source.sourceFrom;
    this.name = this.source.name ?? '';
    [this.width, this.height] = getTextureSourceSize(this.source);
    this.updateLayerTextures();
    this.updateLodTextures();
  }

  private disposeOwnedVideo (nextSource?: TextureSourceOptions): void {
    const video = this.ownedVideo;

    if (!video || (nextSource?.sourceType === TextureSourceType.video && nextSource.video === video)) {
      return;
    }
    this.ownedVideo = undefined;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  /**
   * 克隆纹理并共享源数据。视频源仍由原所有者管理，克隆纹理须在其释放或换源前停止使用。
   */
  clone (): Texture {
    const texture = new Texture(this.engine, this.source);

    texture.sourceFrom = this.sourceFrom;
    texture.sourceType = this.sourceType;
    texture.width = this.width;
    texture.height = this.height;

    return texture;
  }

  /** Release upload sources only when context restoration is disabled. */
  release (): void {
    if (!this.engine.displayServer.renderingDevice.doNotHandleContextLost) {
      return;
    }
    const source = this.source as unknown as Record<string, unknown>;

    switch (this.source.sourceType) {
      case TextureSourceType.image:
        delete source.image;
        delete source.cube;

        break;
      case TextureSourceType.data:
        delete source.data;

        break;
      case TextureSourceType.compressed:
      case TextureSourceType.mipmaps:
        delete source.mipmaps;

        break;
      case TextureSourceType.layers:
        delete source.layers;

        break;
    }
  }

  override dispose (): void {
    this.disposeVideoFrameTracker();
    this.disposeLodTextures();
    if (this.layerTextures) {
      for (const texture of this.layerTextures) {
        texture?.dispose();
      }
      this.layerTextures = undefined;
    }
    if (this.layerCount) {
      this.source = { sourceType: TextureSourceType.none };
      this.layerCount = 0;
    }
    this.gpuTexture?.dispose();
    this.disposeOwnedVideo();
    this.width = this.height = 0;
    this.destroyed = true;
    this.update = () => {
      logger.error('This texture has been destroyed.');
    };
    this.initialize = throwDestroyedError as unknown as () => void;
    if (this.engine !== undefined) {
      this.engine.effectsObjectServer.removeTexture(this);
    }
    super.dispose();
  }

  protected assembleOptions (options: TextureSourceOptions): TextureSourceOptions {
    const { target = glContext.TEXTURE_2D, format = glContext.RGBA } = options;

    if (!options.sourceType) {
      if ('image' in options) {
        options.sourceType = TextureSourceType.image;
      } else if ('data' in options) {
        options.sourceType = TextureSourceType.data;
      } else if ('video' in options) {
        options.sourceType = TextureSourceType.video;
      } else {
        options.sourceType = 0; // TextureSourceType.none
      }
    }

    return {
      wrapS: glContext.CLAMP_TO_EDGE,
      wrapT: glContext.CLAMP_TO_EDGE,
      target: target as WebGLRenderingContext['TEXTURE_2D'],
      ...options,
      format,
      internalFormat: options.internalFormat || format,
      type: options.type ?? glContext.UNSIGNED_BYTE,
      minFilter: options.minFilter ?? glContext.LINEAR,
      magFilter: options.magFilter ?? glContext.LINEAR,
    };
  }
}

export function generateHalfFloatTexture (engine: Engine, data: Uint16Array, width: number, height: number): Texture {
  const channel = data.length / width / height;
  let format;
  let internalFormat;

  if (channel === 4 || channel === 0) {
    internalFormat = format = glContext.RGBA;
  } else if (channel === 3) {
    internalFormat = format = glContext.RGB;
  } else if (channel === 2) {
    internalFormat = format = glContext.LUMINANCE_ALPHA;
  } else {
    internalFormat = format = glContext.LUMINANCE;
  }

  return Texture.createWithData(
    engine,
    {
      data, width, height,
    },
    {
      type: glContext.HALF_FLOAT,
      format,
      internalFormat,
      minFilter: glContext.NEAREST,
      magFilter: glContext.NEAREST,
      wrapS: glContext.CLAMP_TO_EDGE,
      wrapT: glContext.CLAMP_TO_EDGE,
    });
}

const sourceOptions = {
  type: glContext.UNSIGNED_BYTE,
  format: glContext.RGBA,
  internalFormat: glContext.RGBA,
  wrapS: glContext.MIRRORED_REPEAT,
  wrapT: glContext.MIRRORED_REPEAT,
  minFilter: glContext.NEAREST,
  magFilter: glContext.NEAREST,
};

export function generateWhiteTexture (engine: Engine) {
  return Texture.create(
    engine,
    {
      id: spec.BuiltinObjectGUID.WhiteTexture,
      data: {
        width: 1,
        height: 1,
        data: new Uint8Array([255, 255, 255, 255]),
      },
      sourceType: TextureSourceType.data,
      ...sourceOptions,
    },
  );
}

export function generateEmptyTexture (engine: Engine) {
  return Texture.create(
    engine,
    {
      id: spec.BuiltinObjectGUID.EmptyTexture,
      data: {
        width: 1,
        height: 1,
        data: new Uint8Array([0, 0, 0, 0]),
      },
      sourceType: TextureSourceType.data,
      ...sourceOptions,
    },
  );
}
