import type { Camera } from '@galacean/effects';
import type { Atlas } from './atlas';
import type { BakeScene } from './scene';
import { BakeGPU, bind, dispatch, drawSurfaces, surfaceVertexLayout } from './gpu';
import { markVisible } from './visibility';
import { prepareSky, readSky } from './sky';
import { filterAtlas } from './filter';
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
  rays: number,
  bounces: number,
  cacheSize: number,
  cacheSamples: number,
  denoise: boolean,
  stitchSeams: boolean,
  fillGutters: boolean,
  signal?: AbortSignal,
  preview?: Preview,
  onBatch (rays: number, samples: number, progress: number): void,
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

function layerView (image: GPUTexture, slice: number): GPUTextureView {
  return image.createView({ dimension: '2d', baseArrayLayer: slice, arrayLayerCount: 1 });
}

function readPixels (gpu: BakeGPU, encoder: GPUCommandEncoder, image: GPUTexture, pixels: Uint16Array, slice: number): Promise<void> {
  const { device } = gpu;
  const { width, height } = image;
  const bytesPerRow = Math.ceil(width * 8 / 256) * 256;
  const buffer = gpu.buffer('readback', height * bytesPerRow, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);

  encoder.copyTextureToBuffer({ texture: image }, { buffer, bytesPerRow }, [width, height]);
  device.queue.submit([encoder.finish()]);

  return buffer.mapAsync(GPUMapMode.READ).then(() => {
    const data = new Uint16Array(buffer.getMappedRange());
    let dest = slice * width * height * 3;

    for (let y = 0; y < height; y++) {
      let offset = y * bytesPerRow / 2;

      for (let x = 0; x < width; x++) {
        pixels[dest++] = data[offset++];
        pixels[dest++] = data[offset++];
        pixels[dest++] = data[offset++];
        offset++;
      }
    }
    buffer.unmap();
  });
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
  const { rays, bounces, cacheSize, cacheSamples, signal } = options;
  const { layout, pages } = atlas;
  const { device, sampler } = gpu;

  const floatSums = device.features.has(blendable);
  const images = readSky(scene);
  const { module } = gpu.shader(radiosityShader);
  const resolveProgram = gpu.shader(resolveShader);
  const format = floatSums ? 'rgba32float' : 'rgba16float';
  const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  const moments = options.denoise && floatSums;
  const constants = {
    useAmbient: Number(!scene.ambientColor.isZero()),
    useSky: Number(images.length > 0), useEmitters: Number(atlas.emitters.length > 0),
    useCache: Number(bounces > 0), useLights: Number(scene.lights.length > 0),
  };

  // A single sample already covers the entire atlas.
  const preview = rays > 8 ? options.preview : undefined;

  function createRaster (variance: boolean) {
    const key = JSON.stringify({ ...constants, variance });
    const cached = gpu.rasterPipelines.get(key);

    if (cached) {
      return cached;
    }
    const targets: GPUColorTargetState[] = [{ format, blend: { color: blend, alpha: blend } }];

    if (variance) {
      targets.push({ format: 'rg32float', blend: { color: blend, alpha: blend } });
    }

    const pipeline = device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module, entryPoint: 'raster', buffers: [surfaceVertexLayout] },
      fragment: { module, entryPoint: variance ? 'bakeMoments' : 'bake', constants, targets },
    });

    gpu.rasterPipelines.set(key, pipeline);

    return pipeline;
  }

  const raster = createRaster(false);
  const finalRaster = moments ? createRaster(true) : raster;
  const geometry = gpu.prepareAtlas(atlas);
  const { vertices, indices } = geometry;
  const cacheWidth = Math.min(cacheSize, layout.width);
  const cacheExtent = { width: cacheWidth, height: Math.round(cacheWidth * layout.height / layout.width) };
  const cacheUsage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT;
  let cache = gpu.texture('bounceCache', bounces ? cacheExtent : 1, 'rgba16float', cacheUsage, bounces ? pages.length : 1);
  const setup = device.createCommandEncoder();
  const sky = prepareSky(gpu, setup, images, !!scene.sky?.source.isRGBD);
  const layers = preview ? pages.length : 1;
  const visibility = gpu.target('visibility', preview ? layout : 1, 'r8unorm', layers);
  const resources = [
    { buffer: geometry.nodes }, { buffer: geometry.triangles }, { buffer: vertices },
    { buffer: geometry.materials }, { buffer: gpu.upload('lights', new Float32Array(scene.lights)) },
    { buffer: geometry.emitters }, { buffer: sky.buffer },
  ];
  const stride = device.limits.minUniformBufferOffsetAlignment;
  const uniforms = gpu.buffer('uniforms', stride * (bounces + cacheSamples + Math.ceil(rays / 2) + 1),
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const data = new Float32Array(16);
  const words = new Uint32Array(data.buffer);
  let firstRay = 8;
  let offset = 0;

  data[3] = images.length ? scene.skyIntensity : 0;
  words[6] = scene.lights.length / 16;
  words[7] = atlas.emitters.length / 16;
  words[8] = atlas.indexCount / 3;
  // The vec3 starts at the next 16-byte boundary.
  scene.ambientColor.fill(data, 12);

  const [cachePipeline, finalPipeline] = await Promise.all([raster, finalRaster]);

  function samplesFor (
    start: number, count: number, perSample: number, solving: boolean, region = SampleRegion.All,
  ): GPUBindGroup[] {
    const groups: GPUBindGroup[] = [];
    const { width, height } = solving ? cacheExtent : layout;

    for (let i = start; i < start + count; i++) {
      data[0] = (halton(i + 1, 2) - 0.5) * (2 / width);
      data[1] = (halton(i + 1, 3) - 0.5) * (2 / height);
      data[2] = floatSums ? 1 : (1 + (2 * halton(i + 1, 5) - 1) * Math.min(i / 2048, 1)) / 64;
      words[4] = firstRay;
      words[5] = perSample;
      words[9] = Number(solving);
      words[10] = i === 0 ? SampleRegion.All : region;
      device.queue.writeBuffer(uniforms, offset, data);
      groups.push(bind(device, solving ? cachePipeline : finalPipeline, [{ buffer: uniforms, offset, size: data.byteLength }], 1));
      firstRay += perSample;
      offset += stride;
    }

    return groups;
  }

  function lightMapper (image: GPUTexture, slice: number, solving: boolean) {
    const pipeline = solving ? cachePipeline : finalPipeline;
    const layer = !solving && preview ? slice : 0;
    const depth = solving ? 1 : layers;
    const accum = gpu.target(solving ? 'bounceSum' : 'finalSum', image, format, depth);
    const group = bind(device, pipeline, [
      ...resources, cache.createView({ dimension: '2d-array' }), sky.view, sampler, { buffer: indices }, layerView(visibility, layer),
    ]);
    const moment = !solving && moments ? gpu.target('moments', image, 'rg32float', depth) : undefined;
    const variance = moment ? gpu.texture('variance', image, 'r32float') : undefined;
    const normalize = resolveProgram.compute(moment ? 'estimateVariance' : 'normalizeColor');
    const views = [layerView(accum, layer)];

    if (moment) {
      views.push(layerView(moment, layer));
    }
    const output = bind(device, normalize, [views[0], layerView(image, solving ? slice : 0), views[1], variance?.createView()]);

    function update (encoder: GPUCommandEncoder, groups: GPUBindGroup[], clear: boolean): void {
      for (const sample of groups) {
        const colorAttachments: GPURenderPassColorAttachment[] = [];

        for (const view of views) {
          colorAttachments.push({ view, loadOp: clear ? 'clear' : 'load', storeOp: 'store', clearValue: [0, 0, 0, 0] });
        }
        const pass = encoder.beginRenderPass({ colorAttachments });

        pass.setPipeline(pipeline);
        pass.setVertexBuffer(0, vertices);
        pass.setIndexBuffer(indices, 'uint32');
        pass.setBindGroup(0, group);
        pass.setBindGroup(1, sample);
        drawSurfaces(pass, pages[slice]);
        pass.end();
        clear = false;
      }
    }

    function resolve (encoder: GPUCommandEncoder): void {
      const pass = encoder.beginComputePass();

      dispatch(pass, normalize, output, Math.ceil(image.width / 8), Math.ceil(image.height / 8));
      pass.end();
    }

    return { update, resolve, variance, slice };
  }

  signal?.throwIfAborted();
  if (bounces) {
    let next = gpu.texture('nextBounce', cacheExtent, 'rgba16float', cacheUsage, pages.length);

    for (let slice = 0; slice < pages.length; slice++) {
      setup.beginRenderPass({ colorAttachments: [
        { view: layerView(cache, slice), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
      ] }).end();
    }
    // Every hit reads the previous complete iteration, including hits on other pages.
    for (let i = 0; i <= bounces; i++) {
      const groups = samplesFor(0, i === bounces ? cacheSamples : 1, 8, true);

      for (let slice = 0; slice < pages.length; slice++) {
        const bounce = lightMapper(next, slice, true);

        bounce.update(setup, groups, true);
        bounce.resolve(setup);
      }
      [cache, next] = [next, cache];
    }
  }
  if (preview) {
    for (let i = 0; i < pages.length; i++) {
      markVisible(gpu, setup, geometry, preview.camera, layerView(visibility, i), pages[i]);
    }
  }
  device.queue.submit([setup.finish()]);

  const image = gpu.texture('lightmap', layout);
  const firstSample = offset;
  const rayStart = firstRay;
  const pixels = new Uint16Array(layout.width * layout.height * pages.length * 3);

  // Progressive previews refine the visible region of all pages together.
  // A final build reuses a single accumulation target and readback buffer.
  async function renderPages (first: number) {
    const mappers = [];

    offset = firstSample;
    firstRay = rayStart;
    for (let layer = 0; layer < layers; layer++) {
      mappers.push(lightMapper(image, first + layer, false));
    }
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
        const fraction = Math.min(progress.rays / rays, 1);

        options.onBatch(progress.rays, progress.samples, (first + layers * fraction) / pages.length);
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
      const perSample = Math.max(2, Math.ceil(budget / count));

      const groups = samplesFor(samples, count, perSample, false, preview ? SampleRegion.Visible : SampleRegion.All);

      for (const mapper of mappers) {
        mapper.update(encoder, groups, samples === 0);
      }
      samples += count;
      submittedRays += count * perSample;
      const batch = { rays: submittedRays, samples, perSample };

      if (preview) {
        deferred.push(batch);
        if (now >= nextPreview || submittedRays >= rays) {
          const snapshot = new Uint16Array(pixels.length);

          for (const mapper of mappers) {
            const read = mapper.slice === 0 ? encoder : device.createCommandEncoder();

            mapper.resolve(read);
            await readPixels(gpu, read, image, snapshot, mapper.slice);
            signal?.throwIfAborted();
          }
          preview.display(snapshot, submittedRays, samples);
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

        const groups = samplesFor(start, batch.samples - start, batch.perSample, false, SampleRegion.Hidden);

        for (const mapper of mappers) {
          mapper.update(encoder, groups, false);
        }
        start = batch.samples;
        submit(encoder, batch);
      }
    }
    while (pending.length) {
      await completeBatch();
    }

    for (const mapper of mappers) {
      signal?.throwIfAborted();
      const finish = device.createCommandEncoder();
      const page = pages[mapper.slice];
      let output = image;

      mapper.resolve(finish);
      if (options.denoise) {
        output = denoise(gpu, finish, geometry, page, uniforms, firstSample, samples, image, mapper.variance);
      }
      output = filterAtlas(gpu, finish, geometry, page, output, options);
      await readPixels(gpu, finish, output, pixels, mapper.slice);
    }

    return { samples, bakedRays: submittedRays };
  }

  let result = await renderPages(0);

  for (let i = layers; i < pages.length; i += layers) {
    signal?.throwIfAborted();
    result = await renderPages(i);
  }
  signal?.throwIfAborted();

  return { pixels, ...result };
}
