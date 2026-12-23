import type {
  CanvasAndContext, Texture2DSourceOptionsCompressed, Texture2DSourceOptionsData,
  Texture2DSourceOptionsImage, Texture2DSourceOptionsImageMipmaps, Texture2DSourceOptionsVideo,
  TextureOptionsBase, TextureCubeSourceOptionsImage, TextureCubeSourceOptionsImageMipmaps,
  TextureDataType, TextureSourceOptions, TextureFramebufferOptions, spec,
} from '@galacean/effects-core';
import {
  glContext, nearestPowerOfTwo, GPUTexture, TextureSourceType, isWebGL2,
  canvasPool, logger, isPowerOfTwo,
} from '@galacean/effects-core';
import { assignInspectorName } from './debug-utils';
import type { RenderingDeviceWebGL } from './rendering-device-webgl';

const FORMAT_HALF_FLOAT: Record<string, number> = {
  [glContext.RGBA]: 34842, //RGBA16F
  [glContext.RGB]: 34843, //RGB16F
  [glContext.ALPHA]: 33325, //R16F
  [glContext.RED]: 33325, //R16F
  [glContext.LUMINANCE_ALPHA]: 33327, //RG16F
  [glContext.LUMINANCE]: 33325,
};
const FORMAT_FLOAT: Record<string, number> = {
  [glContext.RGBA]: 34836, //RGBA32F
  [glContext.RGB]: 34837, //RGB32F
  [glContext.ALPHA]: 33326, //R32F
  [glContext.RED]: 33326, //R32F
  [glContext.LUMINANCE_ALPHA]: 33328, //RG32F,
  [glContext.LUMINANCE]: 33326, //R32F
};

export class GPUTextureWebGL extends GPUTexture {
  textureBuffer: WebGLTexture | null;
  target: GLenum = 0;
  /** Internal format passed to the most recent texture upload. */
  internalFormat: GLenum = 0;

  private sourceType?: TextureSourceType;

  bind (force?: boolean): void {
    if (!this.textureBuffer) {
      return;
    }
    (this.device as RenderingDeviceWebGL).bindTexture(this.target, this.textureBuffer, force);
  }

  protected override onInitialize (source: TextureSourceOptions): void {
    const gl = (this.device as RenderingDeviceWebGL).gl;
    const { target = gl.TEXTURE_2D, name } = source;

    this.textureBuffer = gl.createTexture();
    if (!this.textureBuffer) {
      throw new Error('Failed to create a WebGL texture.');
    }
    assignInspectorName(this.textureBuffer, name);
    this.target = target;
    this.update(source);
  }

  override update (source: TextureSourceOptions, sourceOptions: TextureSourceOptions = source) {
    // Sources are borrowed for this upload, never retained by the GPU resource.
    if (!this.textureBuffer) {
      this.width = 0;
      this.height = 0;

      return;
    }

    this.sourceType = source.sourceType;
    const target = this.target;
    const gl = (this.device as RenderingDeviceWebGL).gl;
    const { detail } = (this.device as RenderingDeviceWebGL).gpuCapability;
    const { sourceType } = source;
    const { data } = source as Texture2DSourceOptionsData;
    const { cube } = source as TextureCubeSourceOptionsImage;
    const { image } = source as Texture2DSourceOptionsImage;
    const { video } = source as Texture2DSourceOptionsVideo;
    const { mipmaps } = source as Texture2DSourceOptionsImageMipmaps;
    const { mipmaps: cubeMipmaps } = source as TextureCubeSourceOptionsImageMipmaps;
    const { data: optionsData, mipLevelCount = 1 } = sourceOptions as TextureFramebufferOptions;
    const { cube: optionsCube } = sourceOptions as TextureCubeSourceOptionsImage;
    const { generateMipmap = false } = sourceOptions as Texture2DSourceOptionsImage | Texture2DSourceOptionsData;
    const { mipmaps: optionsMipmaps } = sourceOptions as Texture2DSourceOptionsCompressed;
    let { format, type, internalFormat } = source as Required<TextureSourceOptions>;
    let width = 0;
    let height = 0;

    // TODO 原GLState的textureUnitDict参数未处理。
    this.bind(sourceType === TextureSourceType.video);

    // 选择 type 和 format
    if (type === glContext.HALF_FLOAT) {
      type = detail.halfFloatTexture;
      if (!type) {
        logger.error('Half float texture is not support.');
      }
      if (isWebGL2(gl) && internalFormat === format) {
        if (format === glContext.LUMINANCE) {
          format = glContext.RED;
        }
        internalFormat = FORMAT_HALF_FLOAT[format];
      }
    } else if (type === gl.FLOAT) {
      type = detail.floatTexture;
      if (!type) {
        logger.error('Float texture is not support.');
      }
      if (isWebGL2(gl) && internalFormat === format) {
        if (format === glContext.LUMINANCE) {
          format = glContext.RED;
        }
        internalFormat = FORMAT_FLOAT[format];
      }
    }

    this.internalFormat = internalFormat;

    // 处理是否RGB透明度相乘和Y轴反转, 默认值都为false。
    if (source.premultiplyAlpha === undefined) {
      source.premultiplyAlpha = false;
    }
    // gl的状态可能在外面被改变了，这里必须重新设置
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, source.premultiplyAlpha);
    if (source.flipY === undefined) {
      source.flipY = false;
    }
    // gl的状态可能在外面被改变了，这里必须重新设置
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, source.flipY);

    const createMipmap = (textureWidth: number, textureHeight: number) => {
      if ((isPowerOfTwo(textureWidth) && isPowerOfTwo(textureHeight)) || isWebGL2(gl)) {
        gl.generateMipmap(target);
      } else {
        console.error('Mipmap generation failed. Texture width and height must be power of two in WebGL1.');
      }
    };

    // 根据不同的 TextureSourceType 传输对应贴图数据到 GPU
    if (source.sourceType === TextureSourceType.layers && isWebGL2(gl)) {
      const images = source.layers;
      const alignment = gl.getParameter(gl.UNPACK_ALIGNMENT) as number;

      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      width = images[0][0].width;
      height = images[0][0].height;
      for (let level = 0; level < images.length; level++) {
        const layers = images[level];
        const size = layers[0];

        if (source.compressed) {
          const compressedLayers = layers as TextureDataType[];
          let byteLength = 0;

          for (const image of compressedLayers) {
            byteLength += image.data.byteLength;
          }
          const bytes = new Uint8Array(byteLength);
          let offset = 0;

          for (const image of compressedLayers) {
            const data = image.data;

            bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), offset);
            offset += data.byteLength;
          }
          gl.compressedTexImage3D(target, level, internalFormat, size.width, size.height, layers.length, 0, bytes);
        } else {
          gl.texImage3D(target, level, internalFormat, size.width, size.height, layers.length, 0, format, type, null);
          for (let layer = 0; layer < layers.length; layer++) {
            const image = layers[layer];

            if ('data' in image) {
              gl.texSubImage3D(target, level, 0, 0, layer, size.width, size.height, 1, format, type, image.data);
            } else {
              gl.texSubImage3D(target, level, 0, 0, layer, size.width, size.height, 1, format, type, image);
            }
          }
        }
      }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
      if (source.generateMipmap && images.length === 1) {
        createMipmap(width, height);
      }
    } else if (sourceType === TextureSourceType.framebuffer) {
      if (optionsData) {
        width = optionsData.width ?? 0;
        height = optionsData.height ?? 0;
        if (width && height && (this.width !== width || this.height !== height)) {
          const faceCount = target === gl.TEXTURE_CUBE_MAP ? 6 : 1;

          for (let level = 0; level < mipLevelCount; level++) {
            const mipWidth = Math.max(1, width >> level);
            const mipHeight = Math.max(1, height >> level);

            for (let face = 0; face < faceCount; face++) {
              const faceTarget = target === gl.TEXTURE_CUBE_MAP ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + face : target;

              gl.texImage2D(faceTarget, level, internalFormat, mipWidth, mipHeight, 0, format, type, null);
            }
          }
          if (isWebGL2(gl)) {
            gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, mipLevelCount - 1);
          }
        }
      } else {
        // FIXME: warning有点多先注释掉，没有大小的update需要排查一下
        // console.warn('No image size for setup framebuffer texture');
      }
    } else if (sourceType === TextureSourceType.data) {
      if (target === gl.TEXTURE_CUBE_MAP) {
        optionsCube.forEach((data, key) => {
          const [x, y] = this.texImage2DData(gl, gl.TEXTURE_CUBE_MAP_POSITIVE_X + key, 0, internalFormat, format, type, data as TextureDataType);

          width = Math.max(x, width);
          height = Math.max(y, height);
        });
      } else {
        [width, height] = this.texImage2DData(gl, target, 0, internalFormat, format, type, data);

        if (generateMipmap) {
          createMipmap(width, height);
        }
      }
    } else if (
      sourceType === TextureSourceType.image ||
      sourceType === TextureSourceType.video
    ) {
      if (target === gl.TEXTURE_CUBE_MAP) {
        cube.forEach((image, key) => {
          const [x, y] = this.texImage2D(gl, gl.TEXTURE_CUBE_MAP_POSITIVE_X + key, 0, internalFormat, format, type, image as HTMLImageElement);

          width = Math.max(x, width);
          height = Math.max(y, height);
        });
      } else if (target === gl.TEXTURE_2D) {
        const imageData = image ?? video;

        [width, height] = this.texImage2D(gl, target, 0, internalFormat, format, type, imageData);
      }

      if (generateMipmap) {
        createMipmap(width, height);
      }
    } else if (sourceType === TextureSourceType.mipmaps) {
      let ret;

      if (target === gl.TEXTURE_2D) {
        mipmaps.forEach((mipmap, level) => {
          if ('data' in mipmap) {
            ret = this.texImage2DData(gl, target, level, internalFormat, format, type, mipmap);
          } else {
            ret = this.texImage2D(gl, target, level, internalFormat, format, type, mipmap);
          }
          if (level === 0) {
            [width, height] = ret;
          }
        });
      } else if (target === gl.TEXTURE_CUBE_MAP) {
        cubeMipmaps.forEach((mipmap, level) => {
          mipmap.forEach((face, key) => {
            if ('data' in face) {
              ret = this.texImage2DData(gl, gl.TEXTURE_CUBE_MAP_POSITIVE_X + key, level, internalFormat, format, type, face);
            } else {
              ret = this.texImage2D(gl, gl.TEXTURE_CUBE_MAP_POSITIVE_X + key, level, internalFormat, format, type, face);
            }
            if (level === 0) {
              [width, height] = ret;
            }
          });
        });
      }
    } else if (sourceType === TextureSourceType.compressed) {
      if (optionsMipmaps && optionsMipmaps.length !== 0) {
        width = optionsMipmaps[0].width;
        height = optionsMipmaps[0].height;
        optionsMipmaps.forEach((mipmap, idx) => {
          gl.compressedTexImage2D(
            target,
            idx,
            internalFormat,
            mipmap.width,
            mipmap.height,
            0,
            mipmap.data);
        });
      }
    }
    this.width = width;
    this.height = height;
    this.setTextureFilters(gl, target, source);
  }

  setTextureFilters (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    target: GLenum,
    options: TextureOptionsBase,
  ) {
    const { anisotropic = 4, wrapS = gl.CLAMP_TO_EDGE, wrapT = gl.CLAMP_TO_EDGE } = options;
    const gpuCapability = (this.device as RenderingDeviceWebGL).gpuCapability;

    if (options.type === glContext.HALF_FLOAT && !gpuCapability.detail.halfFloatLinear) {
      options.minFilter = options.magFilter = gl.NEAREST;
      logger.warn('Half float linear not support, change to NEAREST.');
    } else if (options.type === gl.FLOAT && !gpuCapability.detail.floatLinear) {
      options.minFilter = options.magFilter = gl.NEAREST;
      logger.warn('Float linear not support, change to NEAREST.');
    }
    if (this.target === gl.TEXTURE_2D) {
      gpuCapability.setTextureAnisotropic(gl, this.target, anisotropic);
    }
    const isPot = isWebGL2(gl) || (isPowerOfTwo(this.width) && isPowerOfTwo(this.height));
    const magFilter = options.magFilter ?? gl.LINEAR;
    let minFilter = options.minFilter ?? gl.LINEAR;

    if (!isPot) {
      if (
        minFilter === gl.LINEAR_MIPMAP_LINEAR ||
        minFilter === gl.LINEAR_MIPMAP_NEAREST ||
        minFilter === gl.NEAREST_MIPMAP_LINEAR ||
        minFilter === gl.NEAREST_MIPMAP_NEAREST
      ) {
        minFilter = gl.LINEAR;
      }
    }

    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, magFilter);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, isPot ? wrapS : gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, isPot ? wrapT : gl.CLAMP_TO_EDGE);
  }

  private texImage2D (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    target: GLenum,
    level: number,
    internalformat: GLenum,
    format: GLenum,
    type: GLenum,
    image: spec.HTMLImageLike,
  ): spec.vec2 {
    const sourceType = this.sourceType;
    const maxSize = (this.device as RenderingDeviceWebGL).gpuCapability.detail.maxTextureSize ?? 2048;
    let img = image;
    let pooledCanvasAndContext: CanvasAndContext | undefined;

    if (sourceType !== TextureSourceType.video) {
      // 仅在图片超过 maxTextureSize 时才需要缩放上传；
      // 对于非 2 的幂（non-power-of-two） + LINEAR / 非 CLAMP_TO_EDGE 这种 WebGL1 受限场景，
      // 这里保持与历史版本一致不做强制 2 的幂（power-of-two）化（如需对齐由上层显式处理），
      // 否则会与旧版渲染结果出现整张纹理级别的差异。
      const isOversize = image.width > maxSize || image.height > maxSize;

      if (isOversize) {
        pooledCanvasAndContext = resizeImageByCanvas(image, maxSize);
        if (pooledCanvasAndContext) {
          img = pooledCanvasAndContext.canvas;
        }
      }
    }
    gl.texImage2D(target, level, internalformat, format, type, img);

    if (pooledCanvasAndContext) {
      canvasPool.releaseCanvasAndContext(pooledCanvasAndContext);
    }

    const size: spec.vec2 = [img.width, img.height];

    if (sourceType === TextureSourceType.video) {
      const { videoWidth, videoHeight } = image as HTMLVideoElement;

      return [videoWidth, videoHeight];
    }

    return size;
  }

  private texImage2DData (
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    target: GLenum,
    level: number,
    internalformat: GLenum,
    format: GLenum,
    type: GLenum,
    data: TextureDataType,
  ): spec.vec2 {
    const { data: bufferView, width, height } = data;
    // Uint8ClampedArray is incompatible in android
    const neoBuffer =
      format === gl.UNSIGNED_BYTE
        ? new Uint8Array(
          bufferView.buffer,
          bufferView.byteOffset,
          bufferView.byteLength / bufferView.BYTES_PER_ELEMENT,
        )
        : bufferView;

    gl.texImage2D(target, level, internalformat, width, height, 0, format, type, neoBuffer);

    return [width, height];
  }

  override offloadData () {
    if (!this.initialized) {
      return;
    }
    const target = this.target;
    const gl = (this.device as RenderingDeviceWebGL).gl;

    if (gl && this.textureBuffer) {
      const data = new Uint8Array([255]);

      this.bind();
      if (target === gl.TEXTURE_2D) {
        gl.texImage2D(target, 0, gl.LUMINANCE, 1, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, data);
      } else if (target === gl.TEXTURE_CUBE_MAP) {
        const faces = [
          gl.TEXTURE_CUBE_MAP_NEGATIVE_X,
          gl.TEXTURE_CUBE_MAP_NEGATIVE_Y,
          gl.TEXTURE_CUBE_MAP_NEGATIVE_Z,
          gl.TEXTURE_CUBE_MAP_POSITIVE_X,
          gl.TEXTURE_CUBE_MAP_POSITIVE_Y,
          gl.TEXTURE_CUBE_MAP_POSITIVE_Z,
        ];

        for (let i = 0; i < faces.length; i++) {
          gl.texImage2D(faces[i], 0, gl.LUMINANCE, 1, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, data);
        }
      }
      // rewrite mipmap
      gl.generateMipmap(target);
      this.width = 1;
      this.height = 1;
    }

  }

  override restore (source: TextureSourceOptions): void {
    this.initialize(source);
  }

  protected override onReleaseGPU (): void {
    if (this.textureBuffer) {
      const device = this.device as RenderingDeviceWebGL;

      device.invalidateTexture(this.textureBuffer);
      if (!device.gl.isContextLost()) {
        device.gl.deleteTexture(this.textureBuffer);
      }
    }
    this.textureBuffer = null;
    this.target = 0;
    this.sourceType = undefined;
    super.onReleaseGPU();
  }

}

function resizeImageByCanvas (
  image: spec.HTMLImageLike,
  maxSize: number,
): CanvasAndContext | undefined {
  const { width, height } = image;
  const nw = Math.min(maxSize, nearestPowerOfTwo(width));
  const nh = Math.min(maxSize, nearestPowerOfTwo(height));

  if (nh !== height || nw !== width) {
    const canvasAndContext = canvasPool.getCanvasAndContext(nw, nh);
    const { canvas, context } = canvasAndContext;

    canvas.width = nw;
    canvas.height = nh;
    context.drawImage(image, 0, 0, width, height, 0, 0, nw, nh);
    logger.warn(`Image resize from ${width}x${height} to ${nw}x${nh}.`);

    return canvasAndContext;
  }
}
