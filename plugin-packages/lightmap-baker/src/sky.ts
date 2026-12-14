import type { TextureSourceCubeData } from '@galacean/effects';
import type { BakeScene } from './scene';
import { bind, compute, dispatch } from './gpu';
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
  device: GPUDevice, encoder: GPUCommandEncoder, sampler: GPUSampler, images: TextureSourceCubeData | [], rgbd: boolean,
) {
  const size = images.length ? images[0].width : 1;
  const source = device.createTexture({
    size: [size, size, 6], format: rgbd ? 'rgba8unorm' : 'rgba8unorm-srgb',
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const buffer = device.createBuffer({ size: images.length ? (8192 + 64) * 16 : 16, usage: GPUBufferUsage.STORAGE });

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
  const module = device.createShaderModule({ code });
  const pass = encoder.beginComputePass();
  let cube = source;

  if (rgbd) {
    cube = device.createTexture({
      size: [size, size, 6], format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    const decode = compute(device, module, 'decodeRGBD');

    dispatch(pass, decode, bind(device, decode, [undefined, undefined, undefined, source.createView(), cube.createView()]),
      Math.ceil(size / 8), Math.ceil(size / 8), 6);
  }
  const baseSize = Math.max(256, 2 ** Math.floor(Math.log2(size)));

  if (size !== baseSize || !rgbd) {
    const resample = compute(device, module, 'resample');
    const mirror = device.createTexture({
      size: [baseSize, baseSize, 6], format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    const resources = [cube.createView({ dimension: 'cube' }), sampler, undefined, undefined, mirror.createView()];

    dispatch(pass, resample, bind(device, resample, resources), baseSize / 8, baseSize / 8, 6);
    cube = mirror;
  }
  const view = cube.createView({ dimension: 'cube' });
  const integrate = compute(device, module, 'integrate');
  const rows = compute(device, module, 'sumRows');
  const sum = compute(device, module, 'sumSky');

  dispatch(pass, integrate, bind(device, integrate, [view, sampler, { buffer }]), 16, 8);
  dispatch(pass, rows, bind(device, rows, [undefined, undefined, { buffer }]), 1);
  dispatch(pass, sum, bind(device, sum, [undefined, undefined, { buffer }]), 1);
  pass.end();

  return { buffer, view };
}
