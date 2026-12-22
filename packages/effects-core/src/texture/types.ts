import type * as spec from '@galacean/effects-specification';

type DataRange = [start: number, length: number];
type ImageSource = HTMLImageElement | HTMLCanvasElement;

// TODO: 将环境贴图的球多项式系数 SphericalPolynomial 移入 spec。
export interface SphericalPolynomial {
  x: spec.vec3,
  y: spec.vec3,
  z: spec.vec3,
  xx: spec.vec3,
  yy: spec.vec3,
  zz: spec.vec3,
  yz: spec.vec3,
  zx: spec.vec3,
  xy: spec.vec3,
}

// TODO: 将环境贴图数据 EnvironmentTextureData 移入 spec。
export interface EnvironmentTextureData {
  sphericalPolynomial: SphericalPolynomial,
}

// TODO: spec.SerializedTextureCube 补齐 isRGBD 和 environment 后移除此接口。
export interface TextureCubeJSONOptions extends spec.SerializedTextureCube {
  isRGBD?: boolean,
  environment?: EnvironmentTextureData,
}

/** Uncompressed RGBA faces in mip order, with byte ranges into scene binaries. */
export interface SerializedRawCubemap extends TextureCubeJSONOptions {
  id: string,
  faceSize: number,
  type: WebGL2RenderingContext['HALF_FLOAT'] | WebGLRenderingContext['UNSIGNED_BYTE'],
}

// TODO: 将半浮点纹理的 width、height 和二进制资源引用纳入 spec。
/** Raw half-float pixels stored in a BinaryAsset. */
export interface SerializedHalfFloatTexture extends spec.SerializedTexture2DImageSource {
  id: string,
  source: spec.DataPath,
  type: WebGL2RenderingContext['HALF_FLOAT'],
  width: number,
  height: number,
}

export enum TextureLoadAction {
  whatever = 0,
  //preserve previous attachment
  //load = 1,
  //clear attachment
  clear = 2,
}

export enum TextureSourceType {
  none = 0,
  data = 1,
  image = 2,
  compressed = 3,
  video = 4,
  canvas = 5,
  framebuffer = 6,
  mipmaps = 7,
  layers = 8,
}

export type TextureSourceCubeData = [
  TEXTURE_CUBE_MAP_POSITIVE_X: ImageSource | { data: spec.TypedArray, width: number, height: number },
  TEXTURE_CUBE_MAP_NEGATIVE_X: ImageSource | { data: spec.TypedArray, width: number, height: number },
  TEXTURE_CUBE_MAP_POSITIVE_Y: ImageSource | { data: spec.TypedArray, width: number, height: number },
  TEXTURE_CUBE_MAP_NEGATIVE_Y: ImageSource | { data: spec.TypedArray, width: number, height: number },
  TEXTURE_CUBE_MAP_POSITIVE_Z: ImageSource | { data: spec.TypedArray, width: number, height: number },
  TEXTURE_CUBE_MAP_NEGATIVE_Z: ImageSource | { data: spec.TypedArray, width: number, height: number }
];

export type TextureCubeSourceURLMap = [
  TEXTURE_CUBE_MAP_POSITIVE_X: string,
  TEXTURE_CUBE_MAP_NEGATIVE_X: string,
  TEXTURE_CUBE_MAP_POSITIVE_Y: string,
  TEXTURE_CUBE_MAP_NEGATIVE_Y: string,
  TEXTURE_CUBE_MAP_POSITIVE_Z: string,
  TEXTURE_CUBE_MAP_NEGATIVE_Z: string
];

export type TextureFactorySource2DBinaryMipmapsFrom = {
  target?: WebGLRenderingContext['TEXTURE_2D'],
  type: TextureSourceType.mipmaps,
  bin: string,
  mipmaps: DataRange[],
};

export type TextureFactorySourceCubeBinaryMipmapsFrom = {
  target: WebGLRenderingContext['TEXTURE_CUBE_MAP'],
  type: TextureSourceType.mipmaps,
  bin: string,
  mipmaps: [
    TEXTURE_CUBE_MAP_POSITIVE_X: DataRange,
    TEXTURE_CUBE_MAP_NEGATIVE_X: DataRange,
    TEXTURE_CUBE_MAP_POSITIVE_Y: DataRange,
    TEXTURE_CUBE_MAP_NEGATIVE_Y: DataRange,
    TEXTURE_CUBE_MAP_POSITIVE_Z: DataRange,
    TEXTURE_CUBE_MAP_NEGATIVE_Z: DataRange
  ][],
};

export interface TextureFactorySource2DFrom {
  type: TextureSourceType.image | TextureSourceType.video,
  url: string,
  target?: WebGLRenderingContext['TEXTURE_2D'],
}

export type TextureFactorySourceCubeFrom = {
  type: TextureSourceType.image,
  map: TextureCubeSourceURLMap | string[],
  target: WebGLRenderingContext['TEXTURE_CUBE_MAP'],
};

export interface TextureFactorySourceCubeMipmapsFrom {
  type: TextureSourceType.mipmaps,
  target: WebGLRenderingContext['TEXTURE_CUBE_MAP'],
  maps: TextureCubeSourceURLMap[] | string[][],
}

export interface TextureFactorySource2DMipmapsFrom {
  type: TextureSourceType.mipmaps,
  target?: WebGLRenderingContext['TEXTURE_2D'],
  urls: string[],
}

export interface TextureFactorySourceFromCompressed {
  type: TextureSourceType.compressed,
  url: string,
  // TODO 临时添加，通过下层setTexture类型检查，考虑该类型是否需要target。
  target?: number,
}

export type TextureFactorySourceFrom =
  | TextureFactorySource2DBinaryMipmapsFrom
  | TextureFactorySourceCubeBinaryMipmapsFrom
  | TextureFactorySource2DFrom
  | TextureFactorySourceCubeFrom
  | TextureFactorySourceCubeMipmapsFrom
  | TextureFactorySource2DMipmapsFrom
  | TextureFactorySourceFromCompressed;

export interface TextureConfigOptions extends spec.TextureConfigOptionsBase {
  isRGBD?: boolean,
  sourceFrom?: TextureFactorySourceFrom,
}

export interface TextureOptionsBase extends TextureConfigOptions, spec.TextureFormatOptions {
}

export interface TextureCubeSourceOptionsImage extends TextureOptionsBase {
  environment?: EnvironmentTextureData,
  sourceType: TextureSourceType.image | TextureSourceType.data,
  target: WebGLRenderingContext['TEXTURE_CUBE_MAP'],
  cube: TextureSourceCubeData,
}

export interface TextureCubeSourceOptionsImageMipmaps extends TextureOptionsBase {
  environment?: EnvironmentTextureData,
  sourceType?: TextureSourceType.mipmaps,
  mipmaps: TextureSourceCubeData[],
  target: WebGLRenderingContext['TEXTURE_CUBE_MAP'],
}

export type TextureCubeSourceOptions = TextureCubeSourceOptionsImage | TextureCubeSourceOptionsImageMipmaps | TextureCubeSourceOptionsFramebuffer;

export type TextureDataType = {
  data: spec.TypedArray,
  width: number,
  height: number,
};

export interface Texture2DSourceOptionsImage extends TextureOptionsBase {
  sourceType?: TextureSourceType.image,
  image: ImageSource,
  target?: WebGLRenderingContext['TEXTURE_2D'],
  generateMipmap?: boolean,
}

export interface Texture2DSourceOptionsData extends TextureOptionsBase {
  sourceType?: TextureSourceType.data,
  data: TextureDataType,
  target?: WebGLRenderingContext['TEXTURE_2D'],
}

export interface Texture2DSourceOptionsVideo extends TextureOptionsBase {
  sourceType?: TextureSourceType.video,
  video: HTMLVideoElement,
  target?: WebGLRenderingContext['TEXTURE_2D'],
  generateMipmap?: boolean,
}

export interface Texture2DSourceOptionsImageMipmaps extends TextureOptionsBase {
  sourceType?: TextureSourceType.mipmaps,
  mipmaps: (ImageSource | TextureDataType)[],
  target?: WebGLRenderingContext['TEXTURE_2D'],
}

export interface Texture2DSourceOptionsCompressed extends TextureOptionsBase {
  sourceType?: TextureSourceType.compressed,
  mipmaps: TextureDataType[],
  target?: WebGLRenderingContext['TEXTURE_2D'] | WebGLRenderingContext['TEXTURE_CUBE_MAP'],
}

export interface TextureFramebufferOptions extends TextureOptionsBase {
  sourceType: TextureSourceType.framebuffer,
  data?: { width: number, height: number },
  /** Number of mip levels allocated for rendering. Defaults to one. */
  mipLevelCount?: number,
}

export interface Texture2DSourceOptionsFramebuffer extends TextureFramebufferOptions {
  target?: WebGLRenderingContext['TEXTURE_2D'],
}

export interface TextureCubeSourceOptionsFramebuffer extends TextureFramebufferOptions {
  target: WebGLRenderingContext['TEXTURE_CUBE_MAP'],
}

export interface Texture2DSourceOptionsNone extends TextureOptionsBase {
  sourceType?: TextureSourceType.none,
  target?: GLenum,
}

export type Texture2DSourceOptions =
  | Texture2DSourceOptionsImage
  | Texture2DSourceOptionsData
  | Texture2DSourceOptionsVideo
  | Texture2DSourceOptionsImageMipmaps
  | Texture2DSourceOptionsCompressed
  | Texture2DSourceOptionsFramebuffer
  | Texture2DSourceOptionsNone;

// TODO texture的options太复杂，需要精简，构造函数很多参数传进去后没有给对象赋值，导致获取不到真实值（比如width和height）
export interface Texture2DArraySourceOptions extends TextureOptionsBase {
  target: WebGL2RenderingContext['TEXTURE_2D_ARRAY'],
  sourceType: TextureSourceType.layers,
  /** Images in mip level, then array layer order. */
  layers: (ImageSource | TextureDataType)[][],
  compressed: boolean,
}

export type TextureSourceOptions = Texture2DSourceOptions | TextureCubeSourceOptions | Texture2DArraySourceOptions;
