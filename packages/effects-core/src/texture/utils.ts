import type * as spec from '@galacean/effects-specification';
import type {
  SerializedRawCubemap, SerializedTexture2DArray, Texture2DArraySourceOptions, Texture2DSourceOptions,
  TextureCubeSourceOptions, TextureCubeSourceOptionsImageMipmaps, TextureDataType, TextureSourceCubeData, TextureSourceOptions,
} from './types';
import { TextureSourceType } from './types';
import { loadImage } from '../downloader';
import { glContext } from '../gl';

/** Read source dimensions independently of GPU allocation and upload limits. */
export function getTextureSourceSize (source: TextureSourceOptions): spec.vec2 {
  if (source.sourceType === TextureSourceType.layers) {
    const image = source.layers[0][0];

    return [image.width, image.height];
  }
  if (source.sourceType === TextureSourceType.video) {
    return [source.video.videoWidth, source.video.videoHeight];
  }
  if (source.sourceType === TextureSourceType.framebuffer) {
    return [source.data?.width ?? 0, source.data?.height ?? 0];
  }

  let images: ({ width: number, height: number })[] = [];

  if ((source.sourceType === TextureSourceType.mipmaps || source.sourceType === TextureSourceType.compressed) && source.mipmaps.length) {
    const baseLevel = source.mipmaps[0];

    images = Array.isArray(baseLevel) ? baseLevel : [baseLevel];
  } else if (source.target === glContext.TEXTURE_CUBE_MAP && 'cube' in source) {
    images = source.cube;
  } else if (source.sourceType === TextureSourceType.image && 'image' in source) {
    images = [source.image];
  } else if (source.sourceType === TextureSourceType.data && 'data' in source) {
    images = [source.data];
  }
  let width = 0;
  let height = 0;

  for (const image of images) {
    width = Math.max(width, image.width);
    height = Math.max(height, image.height);
  }

  return [width, height];
}

export function deserializeRawCubemap (texture: SerializedRawCubemap, bins: ArrayBuffer[]): TextureCubeSourceOptionsImageMipmaps {
  const mipmaps: TextureSourceCubeData[] = [];
  const PixelArray = texture.type === glContext.HALF_FLOAT ? Uint16Array : Uint8Array;

  for (let level = 0; level < texture.mipmaps.length; level++) {
    const size = texture.faceSize >> level;
    const faces = texture.mipmaps[level];
    const read = (index: number) => {
      const [bin, offset] = faces[index][1];
      const data = new PixelArray(bins[bin], offset, size * size * 4);

      return { width: size, height: size, data };
    };

    mipmaps.push([read(0), read(1), read(2), read(3), read(4), read(5)]);
  }

  return { ...texture, mipmaps, sourceType: TextureSourceType.mipmaps };
}

/** @internal Reuse the selected layer's pixel buffers for a 2D sampler. */
export function getTextureLayerSource (source: Texture2DArraySourceOptions, layer: number): Texture2DSourceOptions {
  const { format, internalFormat, type, flipY, generateMipmap, minFilter, magFilter, wrapS, wrapT } = source;
  const options = { target: glContext.TEXTURE_2D, format, internalFormat, type, flipY, generateMipmap, minFilter, magFilter, wrapS, wrapT };
  const mipmaps = [];

  for (const level of source.layers) {
    mipmaps.push(level[layer]);
  }
  if (source.compressed) {
    return { ...options, sourceType: TextureSourceType.compressed, mipmaps: mipmaps as TextureDataType[] };
  }

  return { ...options, sourceType: TextureSourceType.mipmaps, mipmaps };
}

export async function deserializeMipmapTexture (
  textureOptions: spec.TextureJSONOptions | SerializedTexture2DArray,
  bins: ArrayBuffer[],
  imageSources: Record<string, any>,
  files: spec.BinaryFile[] = [],
): Promise<Texture2DSourceOptions | TextureCubeSourceOptions | Texture2DArraySourceOptions> {
  if (textureOptions.target === 35866) {
    const { mipmaps, width, height, ...options } = textureOptions;
    const layers: TextureDataType[][] = [];

    for (let level = 0; level < mipmaps.length; level++) {
      const images: TextureDataType[] = [];
      const mipWidth = Math.max(1, width >> level);
      const mipHeight = Math.max(1, height >> level);

      for (const [, [index, offset, byteLength]] of mipmaps[level]) {
        const length = byteLength === undefined ? undefined : byteLength / Uint16Array.BYTES_PER_ELEMENT;
        const data = new Uint16Array(bins[index], offset, length);

        images.push({ data, width: mipWidth, height: mipHeight });
      }
      layers.push(images);
    }

    return { ...options, sourceType: TextureSourceType.layers, layers, compressed: false };
  }
  if (textureOptions.target === 34067) {
    if ('faceSize' in textureOptions) {
      return deserializeRawCubemap(textureOptions as SerializedRawCubemap, bins);
    }
    const { mipmaps, target } = textureOptions;
    const jobs = mipmaps.map(mipmap => Promise.all(mipmap.map(pointer => {
      // @ts-expect-error
      if (pointer.id) {
        // @ts-expect-error
        const loadedImage = imageSources[pointer.id];

        return loadedImage;
      } else {
        return loadMipmapImage(pointer, bins);
      }
    })));

    const loadedMipmaps = await Promise.all(jobs);
    const first = mipmaps[0]?.[0];
    const bin = Array.isArray(first) ? first[1][0] : undefined;
    const file = bin === undefined ? undefined : files[bin];
    const binarySource = file && mipmaps.every(mip => mip.every(pointer => Array.isArray(pointer) && pointer[1][0] === bin)) ? {
      target, type: TextureSourceType.mipmaps, bin: file.url,
      mipmaps: mipmaps.map(mip => mip.map(pointer => [pointer[1][1] ?? 0, pointer[1][2]])),
    } : undefined;

    return {
      keepImageSource: false,
      ...textureOptions,
      ...{
        mipmaps: loadedMipmaps,
        sourceType: TextureSourceType.mipmaps,
        sourceFrom: binarySource,
      } as TextureCubeSourceOptions,
    };
  } else {
    // TODO: 补充测试用例
    const { mipmaps, target } = textureOptions as spec.SerializedTexture2DMipmapSource;
    const jobs = mipmaps.map(pointer => loadMipmapImage(pointer, bins));
    const loadedMipmaps = await Promise.all(jobs);
    const bin = files[mipmaps[0][1][0]].url;

    return {
      keepImageSource: false,
      ...textureOptions,
      ...{
        mipmaps: loadedMipmaps,
        sourceType: TextureSourceType.mipmaps,
        sourceFrom: {
          target,
          bin,
          type: TextureSourceType.mipmaps,
          mipmaps: mipmaps.map(pointer => [pointer[1][1], pointer[1][2]]),
        },
      } as Texture2DSourceOptions,
    };
  }
}

async function loadMipmapImage (pointer: spec.BinaryPointer, bins: ArrayBuffer[]) {
  const [index, start, length] = pointer[1];
  const bin = bins[index];

  if (!bin) {
    throw new Error(`Invalid bin pointer: ${JSON.stringify(pointer)}.`);
  }

  return loadImage(new Blob([new Uint8Array(bin, start, length)]));
}
