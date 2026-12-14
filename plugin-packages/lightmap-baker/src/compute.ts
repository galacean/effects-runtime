import type { Atlas } from './atlas';
import type { BakeScene } from './scene';
import { buildBVH } from './bvh';
import { bind, compute, dispatch, drawSurfaces, target, texture, upload } from './gpu';
import { prepareSky, readSky } from './sky';
import { filterAtlas } from './filter';
import { denoise } from './denoise';
import traceShader from './trace.wgsl?raw';
import bakeShader from './bake.wgsl?raw';
import resolveShader from './resolve.wgsl?raw';

export interface Sampling {
  resolution: number,
  rays: number,
  bounces: number,
  cacheSize: number,
  cacheSamples: number,
  denoise: boolean,
  stitchSeams: boolean,
  fillGutters: boolean,
  signal?: AbortSignal,
  onBatch (rays: number, samples: number): void,
}

interface PendingBatch {
  done: Promise<void>,
  rays: number,
  samples: number,
}

function halton (index: number, base: number): number {
  let fraction = 1;
  let value = 0;

  while (index > 0) {
    fraction /= base;
    value += fraction * (index % base);
    index = Math.floor(index / base);
  }

  return value;
}

function readPixels (device: GPUDevice, encoder: GPUCommandEncoder, image: GPUTexture): Promise<Uint16Array> {
  const size = image.width;
  const bytesPerRow = Math.ceil(size * 8 / 256) * 256;
  const buffer = device.createBuffer({ size: size * bytesPerRow, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

  encoder.copyTextureToBuffer({ texture: image }, { buffer, bytesPerRow }, [size, size]);
  device.queue.submit([encoder.finish()]);

  return buffer.mapAsync(GPUMapMode.READ).then(() => {
    const data = new Uint16Array(buffer.getMappedRange());
    const pixels = new Uint16Array(size * size * 3);
    let dest = 0;

    for (let y = 0; y < size; y++) {
      let offset = y * bytesPerRow / 2;

      for (let x = 0; x < size; x++) {
        pixels[dest++] = data[offset++];
        pixels[dest++] = data[offset++];
        pixels[dest++] = data[offset++];
        offset++;
      }
    }
    buffer.unmap();

    return pixels;
  });
}

export async function computeLighting (scene: BakeScene, atlas: Atlas, sampling: Sampling) {
  const adapter = await navigator.gpu?.requestAdapter();

  if (!adapter) {
    throw new Error('Lightmap baking requires a WebGPU device in a secure browser context.');
  }
  const blendable = 'float32-blendable' as GPUFeatureName;
  const floatSums = adapter.features.has(blendable);
  const device = await adapter.requestDevice({ requiredFeatures: floatSums ? [blendable] : [] });

  // The device and all of its allocations belong to this bake, including on cancellation.
  try {
    // Invalid commands can otherwise make a successful readback return only zeros.
    device.pushErrorScope('validation');
    const result = await render(device, scene, atlas, sampling, floatSums);
    const error = await device.popErrorScope();

    if (error) {
      throw new Error(error.message);
    }

    return result;
  } finally {
    device.destroy();
  }
}

async function render (
  device: GPUDevice, scene: BakeScene, atlas: Atlas, options: Sampling, floatSums: boolean,
) {
  const { resolution, rays, bounces, cacheSize, cacheSamples, signal } = options;
  const images = readSky(scene);
  const bvh = buildBVH(atlas);
  const module = device.createShaderModule({ label: 'Radiosity', code: traceShader + '\n' + bakeShader });
  const resolveModule = device.createShaderModule({ label: 'Resolve', code: resolveShader });
  const format = floatSums ? 'rgba32float' : 'rgba16float';
  const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  const moments = options.denoise && floatSums;
  const constants = {
    useAmbient: Number(!scene.ambientColor.isZero()),
    useSky: Number(images.length > 0), useEmitters: Number(atlas.emitters.length > 0),
    useCache: Number(bounces > 0), useLights: Number(scene.lights.length > 0),
  };

  function createRaster (variance: boolean) {
    const targets: GPUColorTargetState[] = [{ format, blend: { color: blend, alpha: blend } }];

    if (variance) {
      targets.push({ format: 'rg32float', blend: { color: blend, alpha: blend } });
    }

    return device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: {
        module, entryPoint: 'raster',
        buffers: [{
          arrayStride: 32, attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x4' },
            { shaderLocation: 1, offset: 16, format: 'float32x4' },
          ],
        }],
      },
      fragment: { module, entryPoint: variance ? 'bakeMoments' : 'bake', constants, targets },
    });
  }

  const raster = createRaster(false);
  const finalRaster = moments ? createRaster(true) : raster;
  const vertices = upload(device, atlas.vertices, GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE);
  const indices = upload(device, atlas.indices, GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE);
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const cache = texture(device, bounces ? cacheSize : 1);
  const setup = device.createCommandEncoder();
  const sky = prepareSky(device, setup, sampler, images, !!scene.sky?.source.isRGBD);
  const resources = [
    { buffer: upload(device, bvh.nodes) }, { buffer: upload(device, bvh.triangles) }, { buffer: vertices },
    { buffer: upload(device, atlas.materials) }, { buffer: upload(device, new Float32Array(scene.lights)) },
    { buffer: upload(device, atlas.emitters) }, { buffer: sky.buffer }, cache.createView(), sky.view, sampler, { buffer: indices },
  ];
  const stride = device.limits.minUniformBufferOffsetAlignment;
  const uniforms = device.createBuffer({
    size: stride * (bounces + cacheSamples + Math.ceil(rays / 2) + 1), usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const data = new Float32Array(16);
  const words = new Uint32Array(data.buffer);
  let firstRay = 8;
  let offset = 0;

  data[3] = images.length ? scene.skyIntensity : 0;
  words[6] = scene.lights.length / 16;
  words[7] = atlas.emitters.length / 16;
  words[8] = atlas.indexCount / 3;
  // The vec3 starts at the next 16-byte boundary after the solving flag.
  scene.ambientColor.fill(data, 12);

  function lightMapper (image: GPUTexture, pipeline: GPURenderPipeline, solving: boolean) {
    const size = image.width;
    const accum = target(device, size, format);
    const group = bind(device, pipeline, resources);
    const moment = !solving && moments ? target(device, size, 'rg32float') : undefined;
    const variance = moment ? texture(device, size, 'r32float') : undefined;
    const normalize = compute(device, resolveModule, moment ? 'estimateVariance' : 'normalizeColor');
    const output = bind(device, normalize, [accum.createView(), image.createView(), moment?.createView(), variance?.createView()]);
    const views = [accum.createView()];

    if (moment) {
      views.push(moment.createView());
    }

    function update (encoder: GPUCommandEncoder, start: number, count: number, perSample: number): void {
      for (let i = start; i < start + count; i++) {
        data[0] = (halton(i + 1, 2) - 0.5) * (2 / size);
        data[1] = (halton(i + 1, 3) - 0.5) * (2 / size);
        data[2] = floatSums ? 1 : (1 + (2 * halton(i + 1, 5) - 1) * Math.min(i / 2048, 1)) / 64;
        words[4] = firstRay;
        words[5] = perSample;
        words[9] = Number(solving);
        device.queue.writeBuffer(uniforms, offset, data);

        const colorAttachments: GPURenderPassColorAttachment[] = [];

        for (const view of views) {
          colorAttachments.push({ view, loadOp: i === 0 ? 'clear' : 'load', storeOp: 'store', clearValue: [0, 0, 0, 0] });
        }
        const pass = encoder.beginRenderPass({ colorAttachments });

        pass.setPipeline(pipeline);
        pass.setVertexBuffer(0, vertices);
        pass.setIndexBuffer(indices, 'uint32');
        pass.setBindGroup(0, group);
        pass.setBindGroup(1, bind(device, pipeline, [{ buffer: uniforms, offset, size: data.byteLength }], 1));
        drawSurfaces(pass, atlas);
        pass.end();
        firstRay += perSample;
        offset += stride;
      }

      const resolve = encoder.beginComputePass();

      dispatch(resolve, normalize, output, Math.ceil(size / 8), Math.ceil(size / 8));
      resolve.end();
    }

    return { update, variance };
  }

  const [cachePipeline, finalPipeline] = await Promise.all([raster, finalRaster]);

  signal?.throwIfAborted();
  if (bounces) {
    const bounce = lightMapper(cache, cachePipeline, true);

    // A new WebGPU texture is zero-filled. Each solve reads the last complete
    // cache, clears the accumulation and resolves once after all its samples.
    for (let i = 0; i < bounces; i++) {
      bounce.update(setup, 0, 1, 8);
    }
    bounce.update(setup, 0, cacheSamples, 8);
  }
  device.queue.submit([setup.finish()]);

  const image = texture(device, resolution);
  const mapper = lightMapper(image, finalPipeline, false);
  const firstSample = offset;
  const frames: number[] = [];
  const pending: PendingBatch[] = [];
  let last = 0;
  let average = 0;
  let perFrame = 8;
  let samples = 0;
  let submittedRays = 0;

  while (submittedRays < rays || pending.length > 0) {
    // Keep at most two batches in flight and report them in GPU completion order.
    if (pending.length === 2 || submittedRays >= rays) {
      const batch = pending.shift()!;

      await batch.done;
      signal?.throwIfAborted();
      options.onBatch(batch.rays, batch.samples);

      continue;
    }
    if (last) {
      await new Promise(requestAnimationFrame);
    }
    signal?.throwIfAborted();
    const now = performance.now();

    if (last) {
      average += (now - last - average) * 0.2;
      frames.push(now - last);
      if (frames.length > 60) {
        frames.shift();
      }
    }
    last = now;
    const sorted = [...frames].sort((a, b) => a - b);
    const refresh = Math.max(sorted[Math.floor(sorted.length * 0.2)] ?? 16, 4);

    perFrame = average > refresh * 1.25 ? Math.max(Math.floor(perFrame * 0.75), 1) : Math.min(perFrame + Math.ceil(perFrame / 4), 64);
    const budget = Math.min(perFrame, rays - submittedRays);
    const count = Math.ceil(budget / 8);
    const perSample = Math.max(2, Math.ceil(budget / count));
    const encoder = device.createCommandEncoder();

    mapper.update(encoder, samples, count, perSample);
    device.queue.submit([encoder.finish()]);
    samples += count;
    submittedRays += count * perSample;
    pending.push({ done: device.queue.onSubmittedWorkDone(), rays: submittedRays, samples });
  }

  signal?.throwIfAborted();
  const finish = device.createCommandEncoder();
  let output = image;

  if (options.denoise) {
    output = denoise(device, finish, atlas, vertices, indices, uniforms, firstSample, samples, image, mapper.variance);
  }
  output = filterAtlas(device, finish, atlas, output, options);
  const pixels = await readPixels(device, finish, output);

  signal?.throwIfAborted();

  return { pixels, samples, bakedRays: submittedRays };
}
