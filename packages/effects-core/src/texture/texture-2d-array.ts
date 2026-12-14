import type * as spec from '@galacean/effects-specification';
import { effectsClass } from '../decorators';
import { glContext } from '../gl';
import { Texture } from './texture';
import { TextureSourceType } from './types';
import type { Texture2DSourceOptions, TextureDataType } from './types';

// TODO: spec 补齐 Texture2DArray 资源协议后改用 spec.Texture2DArrayData。
interface Texture2DArrayData {
  id: string,
  name?: string,
  dataType: spec.DataType | 'Texture2DArray',
  images?: spec.DataPath[],
}

function hasMipmaps (image: Texture): boolean {
  const source = image.source;

  return ('mipmaps' in source && source.mipmaps.length > 1) || source.generateMipmap === true;
}

function getLevels (image: Texture): (HTMLImageElement | HTMLCanvasElement | TextureDataType)[] {
  if (image.source.target === glContext.TEXTURE_CUBE_MAP) {
    return [];
  }
  const source = image.source as Texture2DSourceOptions;

  if ('mipmaps' in source) {
    return source.mipmaps;
  }
  if (source.sourceType === TextureSourceType.image && 'image' in source) {
    return [source.image];
  }
  if (source.sourceType === TextureSourceType.data && 'data' in source) {
    return [source.data];
  }

  return [];
}

function sameFormat (first: Texture, image: Texture): boolean {
  return image.width === first.width && image.height === first.height
    && image.source.format === first.source.format && image.source.type === first.source.type
    && image.source.internalFormat === first.source.internalFormat && hasMipmaps(image) === hasMipmaps(first);
}

@effectsClass('Texture2DArray')
export class Texture2DArray extends Texture {
  private layers: Texture[] = [];

  get images (): Texture[] {
    return this.getImages();
  }

  set images (images: Texture[]) {
    this.setImages(images);
  }

  getFormat (): number {
    return this.layers[0]?.source.internalFormat ?? 0;
  }

  override getWidth (): number {
    return this.layers[0]?.width ?? 0;
  }

  override getHeight (): number {
    return this.layers[0]?.height ?? 0;
  }

  getLayers (): number {
    return this.layers.length;
  }

  hasMipmaps (): boolean {
    return this.layers.length > 0 && hasMipmaps(this.layers[0]);
  }

  getLayerData (layer: number): Texture | null {
    return this.layers[layer] ?? null;
  }

  createFromImages (images: Texture[]): number {
    const first = images[0];

    if (!first || !first.width || !first.height) {
      return 31; // ERR_INVALID_PARAMETER
    }
    for (let layer = 1; layer < images.length; layer++) {
      if (!sameFormat(first, images[layer])) {
        return 31;
      }
    }
    this.layers = images.slice();
    this.updateTexture();

    return 0;
  }

  updateLayer (image: Texture, layer: number): void {
    if (this.layers[layer] && sameFormat(this.layers[layer], image)) {
      this.layers[layer] = image;
      this.updateTexture();
    }
  }

  getImages (): Texture[] {
    return this.layers.slice();
  }

  setImages (images: Texture[]): void {
    this.createFromImages(images);
  }

  override initialize (): void {
    if (this.engine.displayServer.renderingDevice.gpuCapability.level === 2 && this.source.sourceType === TextureSourceType.layers) {
      super.initialize();
    } else {
      for (const layer of this.layers) {
        layer.initialize();
      }
    }
  }

  private updateTexture (): void {
    const first = this.layers[0];
    const levels = getLevels(first);
    const mipmaps: (HTMLImageElement | HTMLCanvasElement | TextureDataType)[][] = [];

    // An uploaded image can release its CPU pixels. Its individual GPU texture remains available.
    if (levels.length === 0) {
      this.source = { sourceType: TextureSourceType.none };

      return;
    }
    for (const level of levels) {
      mipmaps.push([level]);
    }
    for (let layer = 1; layer < this.layers.length; layer++) {
      const images = getLevels(this.layers[layer]);

      if (images.length !== mipmaps.length) {
        this.source = { sourceType: TextureSourceType.none };

        return;
      }
      for (let level = 0; level < images.length; level++) {
        mipmaps[level].push(images[level]);
      }
    }

    const source = first.source;

    this.updateSource({
      sourceType: TextureSourceType.layers,
      target: glContext.TEXTURE_2D_ARRAY,
      format: source.format,
      internalFormat: source.internalFormat,
      type: source.type,
      flipY: source.flipY,
      compressed: source.sourceType === TextureSourceType.compressed,
      generateMipmap: source.generateMipmap,
      layers: mipmaps,
    });
  }

  override fromData (data: Texture2DArrayData): void {
    if (data.images === undefined) {
      return;
    }
    const images: Texture[] = [];

    for (const path of data.images) {
      images.push(this.findObject<Texture>(path));
    }
    this.setImages(images);
  }

  override dispose (): void {
    this.layers.length = 0;
    this.source = { sourceType: TextureSourceType.none };
    super.dispose();
  }
}
