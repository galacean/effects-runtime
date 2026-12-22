import type { Texture, TextureSourceCubeData } from '@galacean/effects';
import type { BakeScene } from './scene';
import { type BakeGPU, bind, dispatch } from './gpu';
import code from './sky.wgsl?raw';

export function readSky (scene: BakeScene): TextureSourceCubeData | [] {
  if (!scene.sky || !scene.skyIntensity) {
    return [];
  }
  const { source } = scene.sky;

  if ('cube' in source) {
    return source.cube;
  }
  if ('mipmaps' in source && Array.isArray(source.mipmaps[0])) {
    return source.mipmaps[0];
  }

  throw new Error('The environment texture needs readable cube faces for baking.');
}

export function prepareSky (
  gpu: BakeGPU, encoder: GPUCommandEncoder, images: TextureSourceCubeData | [], texture?: Texture,
) {
  const { device, sampler } = gpu;
  const size = images.length ? images[0].width : 1;
  // These faces are the original source, even if the renderer already expanded RGBD.
  const rgbd = texture?.source.isRGBD;
  const source = gpu.texture('skySource', size, !rgbd && texture?.useSRGBBuffer ? 'rgba8unorm-srgb' : 'rgba8unorm',
    GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, 6);
  const buffer = gpu.buffer('skyDistribution', images.length ? (8192 + 64) * 16 : 16, GPUBufferUsage.STORAGE);

  if (!images.length) {
    return { buffer, view: source.createView({ dimension: 'cube' }) };
  }
  for (let i = 0; i < images.length; i++) {
    const face = images[i];
    const destination = { texture: source, origin: [0, 0, i] };

    if ('data' in face) {
      if (!(face.data instanceof Uint8Array) || face.data.length !== size * size * 4) {
        throw new Error('Baking requires RGBA8 environment faces.');
      }
      device.queue.writeTexture(destination, face.data, { bytesPerRow: size * 4 }, [size, size]);
    } else {
      device.queue.copyExternalImageToTexture({ source: face }, destination, [size, size]);
    }
  }
  const program = gpu.shader(code);
  const pass = encoder.beginComputePass();
  let cube = source;

  if (rgbd) {
    cube = gpu.texture('skyDecoded', size, 'rgba16float', GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING, 6);
    const decode = program.compute('decodeRGBD');

    dispatch(pass, decode, bind(device, decode, [undefined, undefined, undefined, source.createView(), cube.createView()]),
      Math.ceil(size / 8), Math.ceil(size / 8), 6);
  }
  const baseSize = Math.max(256, 2 ** Math.floor(Math.log2(size)));

  if (size !== baseSize || !rgbd) {
    const resample = program.compute(texture?.gammaSpace ? 'resampleGamma' : 'resample');
    const mirror = gpu.texture('skyResampled', baseSize, 'rgba16float', GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING, 6);
    const resources = [cube.createView({ dimension: 'cube' }), sampler, undefined, undefined, mirror.createView()];

    dispatch(pass, resample, bind(device, resample, resources), baseSize / 8, baseSize / 8, 6);
    cube = mirror;
  }
  const view = cube.createView({ dimension: 'cube' });
  const integrate = program.compute('integrate');
  const rows = program.compute('sumRows');
  const sum = program.compute('sumSky');

  dispatch(pass, integrate, bind(device, integrate, [view, sampler, { buffer }]), 16, 8);
  dispatch(pass, rows, bind(device, rows, [undefined, undefined, { buffer }]), 1);
  dispatch(pass, sum, bind(device, sum, [undefined, undefined, { buffer }]), 1);
  pass.end();

  return { buffer, view };
}
