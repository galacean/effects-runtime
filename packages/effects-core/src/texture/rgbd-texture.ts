import { glContext } from '../gl';
import { Material } from '../material/material';
import { RenderPassDestroyAttachmentType } from '../render/render-pass';
import screenMeshVert from '../shader/post-processing/screen-mesh.vert.glsl';
import rgbdDecodeFrag from '../shader/rgbd-decode.frag.glsl';
import { Texture } from './texture';
import { TextureSourceType } from './types';
import type { Texture2DSourceOptionsImage, TextureCubeSourceOptionsImageMipmaps, TextureSourceCubeData } from './types';

/** Decode uploaded images into a linear texture when float rendering is available. */
export function expandRGBDTexture (texture: Texture, source: Texture2DSourceOptionsImage | TextureCubeSourceOptionsImageMipmaps): boolean {
  const { engine } = texture;
  const device = engine.displayServer.renderingDevice;
  const { isWebGL2, detail } = device.gpuCapability;

  if (source.target === glContext.TEXTURE_CUBE_MAP && !isWebGL2) {
    return false;
  }
  const type = detail.halfFloatColorAttachment && detail.halfFloatLinear ? glContext.HALF_FLOAT
    : detail.floatColorAttachment && detail.floatLinear ? glContext.FLOAT : undefined;

  if (type === undefined) {
    return false;
  }

  texture.getGPUTexture().initialize({
    name: source.name,
    sourceType: TextureSourceType.framebuffer,
    target: source.target,
    data: { width: texture.width, height: texture.height },
    mipLevelCount: source.target === glContext.TEXTURE_CUBE_MAP ? source.mipmaps.length : 1,
    format: glContext.RGBA,
    internalFormat: glContext.RGBA,
    type,
    minFilter: source.minFilter,
    magFilter: source.magFilter,
    wrapS: source.wrapS,
    wrapT: source.wrapT,
  });

  const renderer = engine.renderer;
  const previousFramebuffer = renderer.getFramebuffer();
  const previousViewport = renderer.getViewport();
  const framebuffer = device.createFramebuffer({
    name: 'RGBDDecode',
    attachments: [texture],
    viewport: [0, 0, texture.width, texture.height],
    storeAction: {},
  });
  const material = Material.create(engine, {
    shader: {
      name: 'RGBDDecode',
      vertex: screenMeshVert,
      fragment: rgbdDecodeFrag,
    },
  });

  material.blending = false;
  material.depthTest = false;
  material.culling = false;
  framebuffer.initialize();

  const decodeImage = (image: TextureSourceCubeData[number], face: number, level: number): void => {
    const imageSource = 'data' in image
      ? { sourceType: TextureSourceType.data as const, data: image }
      : { sourceType: TextureSourceType.image as const, image };
    const input = new Texture(engine, {
      ...imageSource,
      flipY: source.flipY,
      premultiplyAlpha: false,
      minFilter: glContext.NEAREST,
      magFilter: glContext.NEAREST,
    });

    framebuffer.resetColorTextures([texture], face, level);
    renderer.blit(input, framebuffer, material);
    input.dispose();
  };

  if (source.target === glContext.TEXTURE_CUBE_MAP) {
    source.mipmaps.forEach((mip, level) => {
      framebuffer.viewport = [0, 0, mip[0].width, mip[0].height];
      mip.forEach((face, index) => decodeImage(face, index, level));
    });
  } else {
    decodeImage(source.image, 0, 0);
  }

  renderer.setFramebuffer(previousFramebuffer);
  renderer.setViewport(...previousViewport);
  framebuffer.dispose({ colorAttachment: RenderPassDestroyAttachmentType.keep });
  material.dispose();

  return true;
}
