import { glContext } from '../gl';
import { Material } from '../material/material';
import { RenderPassDestroyAttachmentType } from '../render/render-pass';
import screenMeshVert from '../shader/post-processing/screen-mesh.vert.glsl';
import rgbdDecodeFrag from '../shader/rgbd-decode.frag.glsl';
import { Texture } from './texture';
import { TextureSourceType } from './types';
import type { TextureCubeSourceOptionsImageMipmaps } from './types';

/** Decode uploaded image faces into a linear cubemap when float rendering is available. */
export function expandRGBDCubemap (texture: Texture, source: TextureCubeSourceOptionsImageMipmaps): boolean {
  const { engine } = texture;
  const device = engine.displayServer.renderingDevice;
  const { isWebGL2, detail } = device.gpuCapability;

  if (!isWebGL2) {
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
    target: glContext.TEXTURE_CUBE_MAP,
    data: { width: texture.width, height: texture.height },
    mipLevelCount: source.mipmaps.length,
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

  source.mipmaps.forEach((mip, level) => {
    framebuffer.viewport = [0, 0, mip[0].width, mip[0].height];
    mip.forEach((face, index) => {
      const faceSource = 'data' in face
        ? { sourceType: TextureSourceType.data as const, data: face }
        : { sourceType: TextureSourceType.image as const, image: face };
      const input = new Texture(engine, {
        ...faceSource,
        flipY: source.flipY,
        premultiplyAlpha: false,
        minFilter: glContext.NEAREST,
        magFilter: glContext.NEAREST,
      });

      framebuffer.resetColorTextures([texture], index, level);
      renderer.blit(input, framebuffer, material);
      input.dispose();
    });
  });

  renderer.setFramebuffer(previousFramebuffer);
  renderer.setViewport(...previousViewport);
  framebuffer.dispose({ colorAttachment: RenderPassDestroyAttachmentType.keep });
  material.dispose();

  return true;
}
