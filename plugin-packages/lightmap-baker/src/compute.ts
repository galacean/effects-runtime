import type { Camera } from '@galacean/effects';
import type { Atlas } from './atlas';
import type { BakeScene } from './scene';
import { BakeGPU, bind, dispatch, drawSurfaces, surfaceVertexLayout } from './gpu';
import { markVisible } from './visibility';
import { prepareSky, readSky } from './sky';
import { filterAtlas } from './filter';
import { filterDirectional } from './directional-filter';
import { denoise } from './denoise';
import traceShader from './trace.wgsl?raw';
import bakeShader from './bake.wgsl?raw';
import resolveShader from './resolve.wgsl?raw';

const radiosityShader = traceShader + '\n' + bakeShader;
const blendable = 'float32-blendable' as GPUFeatureName;

enum SampleRegion {
  All = 0,
  Visible = 1,
  Hidden = 2,
}

interface Preview {
  camera: Camera,
  display (pixels: Uint16Array, rays: number, samples: number): void,
}

export interface Sampling {
  resolution: number,
  rays: number,
  bounces: number,
  cacheSize: number,
  cacheSamples: number,
  directional: boolean,
  denoise: boolean,
  stitchSeams: boolean,
  fillGutters: boolean,
  signal?: AbortSignal,
  preview?: Preview,
  onBatch (rays: number, samples: number): void,
}

interface SampleBatch {
  rays: number,
  samples: number,
  perSample: number,
}

interface PendingBatch {
  done: Promise<void>,
  progress?: SampleBatch,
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

async function readPixels (
  gpu: BakeGPU, encoder: GPUCommandEncoder, image: GPUTexture, signal?: AbortSignal,
): Promise<Uint16Array> {
  const { device } = gpu;
  const size = image.width;
  const bytesPerRow = Math.ceil(size * 8 / 256) * 256;
  const buffer = gpu.buffer('readback', size * bytesPerRow, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  const pixels = new Uint16Array(size * size * 3 * image.depthOrArrayLayers);
  let dest = 0;

  // Read one layer at a time so the staging buffer fits even at 4096².
  for (let layer = 0; layer < image.depthOrArrayLayers; layer++) {
    if (layer > 0) {
      encoder = device.createCommandEncoder();
    }
    encoder.copyTextureToBuffer({ texture: image, origin: { z: layer } }, { buffer, bytesPerRow }, [size, size]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const data = new Uint16Array(buffer.getMappedRange());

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
    signal?.throwIfAborted();
  }

  return pixels;
}

export async function createBakeGPU (): Promise<BakeGPU> {
  const adapter = await navigator.gpu?.requestAdapter();

  if (!adapter) {
    throw new Error('Lightmap baking requires a WebGPU device in a secure browser context.');
  }
  const floatSums = adapter.features.has(blendable);
  const device = await adapter.requestDevice({ requiredFeatures: floatSums ? [blendable] : [] });

  return new BakeGPU(device);
}

export async function computeLighting (gpu: BakeGPU, scene: BakeScene, atlas: Atlas, sampling: Sampling) {
  const { device } = gpu;
  let error: GPUError | null;
  let result;

  // Pop the matching scope even when a preview is cancelled between batches.
  device.pushErrorScope('validation');
  try {
    result = await render(gpu, scene, atlas, sampling);
  } finally {
    error = await device.popErrorScope();
  }
  if (error) {
    throw new Error(error.message);
  }

  return result;
}

async function render (gpu: BakeGPU, scene: BakeScene, atlas: Atlas, options: Sampling) {
  const { resolution, rays, bounces, cacheSize, cacheSamples, directional, signal } = options;
  const { device, sampler } = gpu;
  const floatSums = device.features.has(blendable);
  const images = readSky(scene);
  const { module } = gpu.shader(radiosityShader);
  const resolveProgram = gpu.shader(resolveShader);
  const format = floatSums ? 'rgba32float' : 'rgba16float';
  const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  const moments = options.denoise && floatSums && !directional;
  const constants = {
    useAmbient: Number(!scene.ambientColor.isZero()),
    useSky: Number(images.length > 0), useEmitters: Number(atlas.emitters.length > 0),
    useCache: Number(bounces > 0), useLights: Number(scene.lights.length > 0),
  };

  // A single sample already covers the entire atlas.
  const preview = rays > 8 ? options.preview : undefined;

  function createRaster (variance: boolean, useSH: boolean) {
    const key = JSON.stringify({ ...constants, variance, useSH });
    const cached = gpu.rasterPipelines.get(key);

    if (cached) {
      return cached;
    }
    const targets: GPUColorTargetState[] = [];
    const entryPoint = useSH ? 'bakeDirectional' : variance ? 'bakeMoments' : 'bake';

    // Four half-float targets fit the 32-byte color attachment budget.
    for (let i = 0; i < (useSH ? 4 : 1); i++) {
      targets.push({ format: useSH ? 'rgba16float' : format, blend: { color: blend, alpha: blend } });
    }
    if (variance) {
      targets.push({ format: 'rg32float', blend: { color: blend, alpha: blend } });
    }

    const pipeline = device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module, entryPoint: 'raster', buffers: [surfaceVertexLayout] },
      fragment: { module, entryPoint, constants: { ...constants, directional: Number(useSH) }, targets },
    });

    gpu.rasterPipelines.set(key, pipeline);

    return pipeline;
  }

  const finalRaster = createRaster(moments, directional);
  const raster = bounces ? createRaster(false, false) : finalRaster;
  const geometry = gpu.prepareAtlas(atlas);
  const { vertices, indices } = geometry;
  const cache = gpu.texture('bounceCache', bounces ? cacheSize : 1, 'rgba16float',
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT);
  const setup = device.createCommandEncoder();
  const sky = prepareSky(gpu, setup, images, !!scene.sky?.source.isRGBD);
  // The shared layout requires a texture even when full-atlas sampling skips the mask.
  const cacheView = cache.createView();
  const visibility = preview ? gpu.target('visibility', resolution, 'r8unorm').createView() : cacheView;
  const resources = [
    { buffer: geometry.nodes }, { buffer: geometry.triangles }, { buffer: vertices },
    { buffer: geometry.materials }, { buffer: gpu.upload('lights', new Float32Array(scene.lights)) },
    { buffer: geometry.emitters }, { buffer: sky.buffer }, cacheView, sky.view, sampler, { buffer: indices }, visibility,
  ];
  const data = new Float32Array(48);
  const alignment = device.limits.minUniformBufferOffsetAlignment;
  const stride = Math.ceil(data.byteLength / alignment) * alignment;
  const uniforms = gpu.buffer('uniforms', stride * (bounces + cacheSamples + Math.ceil(rays / 2) + 1),
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const words = new Uint32Array(data.buffer);
  let firstRay = 8;
  let offset = 0;

  data[3] = images.length ? scene.skyIntensity : 0;
  words[6] = scene.lights.length / 16;
  words[7] = atlas.emitters.length / 16;
  words[8] = atlas.indexCount / 3;
  // The vec3 starts at the next 16-byte boundary.
  scene.ambientColor.fill(data, 12);
  if (directional) {
    const world = scene.owner.transform.getWorldMatrix();

    data.set(world.clone().invert().elements, 16);
    data.set(world.elements, 32);
  }

  function lightMapper (image: GPUTexture, pipeline: GPURenderPipeline, solving: boolean) {
    const size = image.width;
    const useSH = directional && !solving;
    const accum = useSH
      ? gpu.directionalTexture('finalSum', size)
      : gpu.target(solving ? 'bounceSum' : 'finalSum', size, format);
    const group = bind(device, pipeline, resources);
    const moment = !solving && moments ? gpu.target('moments', size, 'rg32float') : undefined;
    const variance = moment ? gpu.texture('variance', size, 'r32float') : undefined;
    const normalize = resolveProgram.compute(useSH ? 'packDirectional' : moment ? 'estimateVariance' : 'normalizeColor');
    const output = bind(device, normalize, [accum.createView(), image.createView(), moment?.createView(), variance?.createView()]);
    const views: GPUTextureView[] = [];

    for (let i = 0; i < accum.depthOrArrayLayers; i++) {
      views.push(accum.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }));
    }
    if (moment) {
      views.push(moment.createView());
    }

    function update (encoder: GPUCommandEncoder, start: number, count: number, perSample: number, region = SampleRegion.All): void {
      for (let i = start; i < start + count; i++) {
        data[0] = (halton(i + 1, 2) - 0.5) * (2 / size);
        data[1] = (halton(i + 1, 3) - 0.5) * (2 / size);
        data[2] = useSH ? perSample / rays : floatSums ? 1 : (1 + (2 * halton(i + 1, 5) - 1) * Math.min(i / 2048, 1)) / 64;
        words[4] = firstRay;
        words[5] = perSample;
        words[9] = Number(solving);
        // One sample covers the entire atlas before the two regions diverge.
        words[10] = i === 0 ? SampleRegion.All : region;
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

      if (solving) {
        resolve(encoder);
      }
    }

    function resolve (encoder: GPUCommandEncoder): void {
      const pass = encoder.beginComputePass();

      dispatch(pass, normalize, output, Math.ceil(size / 8), Math.ceil(size / 8));
      pass.end();
    }

    return { update, resolve, variance, accum };
  }

  const [cachePipeline, finalPipeline] = await Promise.all([raster, finalRaster]);

  signal?.throwIfAborted();
  if (bounces) {
    const bounce = lightMapper(cache, cachePipeline, true);

    // The first solve must not gather light left by a previous bake.
    setup.beginRenderPass({ colorAttachments: [
      { view: cache.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
    ] }).end();
    for (let i = 0; i < bounces; i++) {
      bounce.update(setup, 0, 1, 8);
    }
    bounce.update(setup, 0, cacheSamples, 8);
  }
  if (preview) {
    markVisible(gpu, setup, geometry, preview.camera, visibility);
  }
  device.queue.submit([setup.finish()]);

  const image = directional ? gpu.directionalTexture('lightmap', resolution) : gpu.texture('lightmap', resolution);
  const mapper = lightMapper(image, finalPipeline, false);
  const firstSample = offset;
  const rayStart = firstRay;
  const frames: number[] = [];
  const pending: PendingBatch[] = [];
  const deferred: SampleBatch[] = [];
  let nextPreview = 0;
  let last = 0;
  let average = 0;
  let perFrame = 8;
  let samples = 0;
  let submittedRays = 0;

  function submit (encoder: GPUCommandEncoder, progress?: SampleBatch): void {
    device.queue.submit([encoder.finish()]);
    pending.push({ done: device.queue.onSubmittedWorkDone(), progress });
  }

  async function completeBatch (): Promise<void> {
    const { done, progress } = pending.shift()!;

    await done;
    signal?.throwIfAborted();
    if (progress) {
      options.onBatch(progress.rays, progress.samples);
    }
  }

  async function beginBatch (): Promise<GPUCommandEncoder> {
    // Keep at most two batches in flight, including the deferred pass.
    if (pending.length === 2) {
      await completeBatch();
    }
    if (last) {
      await new Promise(requestAnimationFrame);
    }
    signal?.throwIfAborted();

    return device.createCommandEncoder();
  }

  while (submittedRays < rays) {
    const encoder = await beginBatch();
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
    const batchSize = Math.max(2, Math.ceil(budget / count));
    const perSample = directional ? Math.min(batchSize, Math.floor((rays - submittedRays) / count)) : batchSize;

    mapper.update(encoder, samples, count, perSample, preview ? SampleRegion.Visible : SampleRegion.All);
    samples += count;
    submittedRays += count * perSample;
    const batch = { rays: submittedRays, samples, perSample };

    if (preview) {
      deferred.push(batch);
      if (now >= nextPreview || submittedRays >= rays) {
        mapper.resolve(encoder);
        const pixels = await readPixels(gpu, encoder, image, signal);

        preview.display(pixels, submittedRays, samples);
        nextPreview = performance.now() + 100;

        continue;
      }
    }
    submit(encoder, preview ? undefined : batch);
  }

  if (deferred.length) {
    // The visible pass has been read back. Reuse its uniform slots and exact
    // ray sequence, skipping the first sample that already covers both regions.
    let start = 1;

    offset = firstSample + stride;
    firstRay = rayStart + deferred[0].perSample;
    for (const batch of deferred) {
      const encoder = await beginBatch();

      mapper.update(encoder, start, batch.samples - start, batch.perSample, SampleRegion.Hidden);
      start = batch.samples;
      submit(encoder, batch);
    }
  }
  while (pending.length) {
    await completeBatch();
  }

  signal?.throwIfAborted();
  let finish = device.createCommandEncoder();
  let output = image;

  mapper.resolve(finish);
  if (options.denoise) {
    output = await denoise(gpu, finish, geometry, { uniforms, offset: firstSample, stride, samples }, image, mapper.accum, mapper.variance, signal);
    finish = device.createCommandEncoder();
  }
  output = directional
    ? filterDirectional(gpu, finish, geometry, output, output === image ? mapper.accum : image, options)
    : filterAtlas(gpu, finish, geometry, output, options);
  const pixels = await readPixels(gpu, finish, output, signal);

  return { pixels, samples, bakedRays: submittedRays };
}
