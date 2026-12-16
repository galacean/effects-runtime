import type { Camera } from '@galacean/effects';
import type { Atlas } from './atlas';
import type { BakeScene } from './scene';
import { BakeGPU, bind, dispatch, drawSurfaces, surfaceVertexLayout } from './gpu';
import { BakeScheduler, bakeRegions, maxRaysPerSample, type BakeRegion } from './batches';
import { layersPerPage } from './lighting';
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
  directional: boolean,
  denoise: boolean,
  stitchSeams: boolean,
  bicubicFilter: boolean,
  fillGutters: boolean,
  signal?: AbortSignal,
  preview?: Preview,
  onIndirect (progress: number): void,
  onBatch (rays: number, samples: number, progress: number): void,
}

interface SampleBatch {
  rays: number,
  samples: number,
  perSample: number,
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

async function readPixels (
  gpu: BakeGPU, encoder: GPUCommandEncoder, image: GPUTexture, pixels: Uint16Array, slice: number, options: Sampling,
): Promise<void> {
  const { device } = gpu;
  const { width, height } = image;
  const layers = layersPerPage(options.directional);
  const bytesPerRow = Math.ceil(width * 8 / 256) * 256;
  const buffer = gpu.buffer('readback', height * bytesPerRow, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  let dest = slice * width * height * 3 * layers;

  // Read one layer at a time so the staging buffer fits even at 4096².
  for (let layer = 0; layer < layers; layer++) {
    if (layer > 0) {
      encoder = device.createCommandEncoder();
    }
    encoder.copyTextureToBuffer({ texture: image, origin: { z: layer } }, { buffer, bytesPerRow }, [width, height]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const data = new Uint16Array(buffer.getMappedRange());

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
    options.signal?.throwIfAborted();
  }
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
  const scheduler = new BakeScheduler(device, sampling.signal);
  let error: GPUError | null;
  let result;

  // Pop the matching scope even when a preview is cancelled between batches.
  device.pushErrorScope('validation');
  try {
    result = await render(gpu, scene, atlas, sampling, scheduler);
  } finally {
    scheduler.dispose();
    error = await device.popErrorScope();
  }
  if (error) {
    throw new Error(error.message);
  }

  return result;
}

async function render (gpu: BakeGPU, scene: BakeScene, atlas: Atlas, options: Sampling, scheduler: BakeScheduler) {
  const { directional, rays, bounces, cacheSize, cacheSamples, signal } = options;
  const { layout, pages } = atlas;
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
  const preview = rays > maxRaysPerSample ? options.preview : undefined;

  function createRaster (variance: boolean, useSH: boolean) {
    const key = JSON.stringify({ ...constants, variance, useSH });
    const cached = gpu.rasterPipelines.get(key);

    if (cached) {
      return cached;
    }
    const targets: GPUColorTargetState[] = [];
    const entryPoint = useSH ? 'bakeDirectional' : variance ? 'bakeMoments' : 'bake';

    // Four half-float targets fit the 32-byte color attachment budget.
    for (let i = 0; i < layersPerPage(useSH); i++) {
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
  const [geometry, cachePipeline, finalPipeline] = await Promise.all([gpu.prepareAtlas(atlas, signal), raster, finalRaster]);

  signal?.throwIfAborted();
  const { vertices, indices } = geometry;
  const cacheWidth = Math.min(cacheSize, layout.width);
  const cacheExtent = { width: cacheWidth, height: Math.round(cacheWidth * layout.height / layout.width) };
  const cacheUsage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT;
  let cache = gpu.texture('bounceCache', bounces ? cacheExtent : 1, 'rgba16float', cacheUsage, bounces ? pages.length : 1);
  const setup = device.createCommandEncoder();
  const sky = prepareSky(gpu, setup, images, scene.sky);
  const activePages = preview ? pages.length : 1;
  const pageLayers = layersPerPage(directional);
  const visibility = gpu.target('visibility', preview ? layout : 1, 'r8unorm', activePages);
  const resources = [
    { buffer: geometry.nodes }, { buffer: geometry.triangles }, { buffer: vertices },
    { buffer: geometry.materials }, { buffer: gpu.upload('lights', new Float32Array(scene.lights)) },
    { buffer: geometry.emitters }, { buffer: sky.buffer },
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

  // Atlas jitter and diffuse accumulation weights follow examples/jsm/lighting/LightMapper.js (three.js, 9bf6d406a1).
  function samplesFor (
    start: number, count: number, perSample: number, solving: boolean, region = SampleRegion.All,
  ): GPUBindGroup[] {
    const groups: GPUBindGroup[] = [];
    const { width, height } = solving ? cacheExtent : layout;

    for (let i = start; i < start + count; i++) {
      data[0] = (halton(i + 1, 2) - 0.5) * (2 / width);
      data[1] = (halton(i + 1, 3) - 0.5) * (2 / height);
      data[2] = directional && !solving ? perSample / rays : floatSums ? 1 : (1 + (2 * halton(i + 1, 5) - 1) * Math.min(i / 2048, 1)) / 64;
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

  function lightMapper (image: GPUTexture, slice: number, solving: boolean, regions: BakeRegion[]) {
    const pipeline = solving ? cachePipeline : finalPipeline;
    const useSH = directional && !solving;
    const layer = !solving && preview ? slice : 0;
    const depth = solving ? 1 : activePages;
    const layerCount = layersPerPage(useSH);
    const baseArrayLayer = layer * layerCount;
    const accum = useSH
      ? gpu.directionalTexture('finalSum', image, depth * layerCount)
      : gpu.target(solving ? 'bounceSum' : 'finalSum', image, format, depth);
    const group = bind(device, pipeline, [
      ...resources, cache.createView({ dimension: '2d-array' }), sky.view, sampler, { buffer: indices }, layerView(visibility, layer),
    ]);
    const moment = !solving && moments ? gpu.target('moments', image, 'rg32float', depth) : undefined;
    const variance = moment ? gpu.texture('variance', image, 'r32float') : undefined;
    const views: GPUTextureView[] = [];

    for (let i = 0; i < layerCount; i++) {
      views.push(layerView(accum, baseArrayLayer + i));
    }
    if (moment) {
      views.push(layerView(moment, layer));
    }
    const source = useSH ? accum.createView({ dimension: '2d-array', baseArrayLayer, arrayLayerCount: layerCount }) : views[0];
    const target = solving ? layerView(image, slice) : image.createView();
    const resolve = variance
      ? createResolver('estimateVariance', views[1], variance.createView())
      : createResolver(useSH ? 'packDirectional' : solving ? 'normalizePadded' : 'normalizeColor');
    const resolvePreview = preview && !solving && !useSH ? createResolver('normalizePadded') : resolve;

    function draw (encoder: GPUCommandEncoder, groups: GPUBindGroup[], start: number, end: number, clear: boolean): void {
      const colorAttachments: GPURenderPassColorAttachment[] = [];

      // A clear affects the entire attachment, even with a scissor rectangle.
      for (const view of views) {
        colorAttachments.push({ view, loadOp: clear ? 'clear' : 'load', storeOp: 'store', clearValue: [0, 0, 0, 0] });
      }
      const pass = encoder.beginRenderPass({ colorAttachments });

      pass.setPipeline(pipeline);
      pass.setVertexBuffer(0, vertices);
      pass.setIndexBuffer(indices, 'uint32');
      pass.setBindGroup(0, group);
      for (let step = start; step < end;) {
        const index = step % regions.length;

        pass.setBindGroup(1, groups[Math.floor(step / regions.length)]);
        if (index === 0 && end - step >= regions.length) {
          // Avoid repeating vertex work when a full page fits in the current batch.
          pass.setScissorRect(0, 0, image.width, image.height);
          drawSurfaces(pass, pages[slice]);
          step += regions.length;
        } else {
          const region = regions[index];

          pass.setScissorRect(region.x, region.y, region.width, region.height);
          drawSurfaces(pass, region);
          step++;
        }
      }
      pass.end();
    }

    function createResolver (entryPoint: string, ...extra: GPUTextureView[]) {
      const normalize = resolveProgram.compute(entryPoint);
      const output = bind(device, normalize, [source, target, ...extra]);

      return (encoder: GPUCommandEncoder) => {
        const pass = encoder.beginComputePass();

        dispatch(pass, normalize, output, Math.ceil(image.width / 8), Math.ceil(image.height / 8));
        pass.end();
      };
    }

    return { draw, resolve, resolvePreview, accum, variance, slice, solving, regionCount: regions.length };
  }

  async function accumulate (
    mappers: ReturnType<typeof lightMapper>[], groups: GPUBindGroup[], perSample: number, clear: boolean,
    progress?: (fraction: number) => void,
  ): Promise<void> {
    let count = 0;

    for (const mapper of mappers) {
      count += mapper.regionCount * groups.length;
    }
    let layer = 0;
    let step = 0;

    await scheduler.run(count, perSample, (encoder, steps) => {
      while (steps > 0) {
        const mapper = mappers[layer];
        const length = mapper.regionCount * groups.length;
        const end = Math.min(step + steps, length);

        mapper.draw(encoder, groups, step, end, clear && step === 0);
        steps -= end - step;
        step = end;
        if (step === length) {
          if (mapper.solving) {
            mapper.resolve(encoder);
          }
          layer++;
          step = 0;
        }
      }
    }, progress);
  }

  if (bounces) {
    for (let slice = 0; slice < pages.length; slice++) {
      setup.beginRenderPass({ colorAttachments: [
        { view: layerView(cache, slice), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
      ] }).end();
    }
  }
  if (preview) {
    for (let i = 0; i < pages.length; i++) {
      markVisible(gpu, setup, geometry, preview.camera, layerView(visibility, i), pages[i]);
    }
  }
  device.queue.submit([setup.finish()]);

  if (bounces) {
    let next = gpu.texture('nextBounce', cacheExtent, 'rgba16float', cacheUsage, pages.length);
    const regions: BakeRegion[][] = [];

    options.onIndirect(0);
    for (const page of pages) {
      regions.push(bakeRegions(page, cacheExtent));
    }
    for (let i = 0; i <= bounces; i++) {
      const groups = samplesFor(0, i === bounces ? cacheSamples : 1, maxRaysPerSample, true);
      const mappers = [];

      for (let slice = 0; slice < pages.length; slice++) {
        mappers.push(lightMapper(next, slice, true, regions[slice]));
      }
      // All pages read the same previous iteration, including rays crossing page boundaries.
      await accumulate(mappers, groups, maxRaysPerSample, true, fraction => {
        options.onIndirect((i + fraction * groups.length) / (bounces + cacheSamples));
      });
      [cache, next] = [next, cache];
    }
  }

  options.onBatch(0, 0, 0);
  const image = directional ? gpu.directionalTexture('lightmap', layout, pageLayers) : gpu.texture('lightmap', layout);
  const firstSample = offset;
  const rayStart = firstRay;
  const pixels = new Uint16Array(layout.width * layout.height * pages.length * pageLayers * 3);

  // Progressive previews refine the visible region of all pages together.
  // A final build reuses a single accumulation target and readback buffer.
  async function renderPages (first: number) {
    const mappers = [];

    offset = firstSample;
    firstRay = rayStart;
    for (let layer = 0; layer < activePages; layer++) {
      const slice = first + layer;

      mappers.push(lightMapper(image, slice, false, bakeRegions(pages[slice], layout)));
    }
    const deferred: SampleBatch[] = [];
    let nextPreview = 0;
    let samples = 0;
    let submittedRays = 0;

    function report (completed: number, sampleCount: number, progressRays = completed): void {
      const fraction = Math.min(progressRays / rays, 1);

      options.onBatch(completed, sampleCount, (first + activePages * fraction) / pages.length);
    }

    while (submittedRays < rays) {
      const budget = Math.min(scheduler.raysPerFrame, rays - submittedRays);
      const count = Math.ceil(budget / maxRaysPerSample);
      const batchSize = Math.max(2, Math.ceil(budget / count));
      const perSample = directional ? Math.min(batchSize, Math.floor((rays - submittedRays) / count)) : batchSize;
      const groups = samplesFor(samples, count, perSample, false, preview ? SampleRegion.Visible : SampleRegion.All);

      await accumulate(mappers, groups, perSample, samples === 0, preview ? undefined : fraction => {
        const completed = Math.floor(fraction * count);

        report(submittedRays + completed * perSample, samples + completed, submittedRays + fraction * count * perSample);
      });
      samples += count;
      submittedRays += count * perSample;

      if (preview) {
        deferred.push({ rays: submittedRays, samples, perSample });
        if (performance.now() >= nextPreview || submittedRays >= rays) {
          const snapshot = new Uint16Array(pixels.length);

          for (const mapper of mappers) {
            const read = device.createCommandEncoder();

            mapper.resolvePreview(read);
            await readPixels(gpu, read, image, snapshot, mapper.slice, options);
          }
          preview.display(snapshot, submittedRays, samples);
          nextPreview = performance.now() + 100;
        }
      }
    }

    if (deferred.length) {
      // Replay the same ray sequences outside the visible region. The first sample covered both.
      let start = 1;

      offset = firstSample + stride;
      firstRay = rayStart + deferred[0].perSample;
      for (const batch of deferred) {
        const groups = samplesFor(start, batch.samples - start, batch.perSample, false, SampleRegion.Hidden);

        await accumulate(mappers, groups, batch.perSample, false);
        start = batch.samples;
        report(batch.rays, batch.samples);
      }
    }

    for (const mapper of mappers) {
      signal?.throwIfAborted();
      let finish = device.createCommandEncoder();
      const page = pages[mapper.slice];
      let output = image;

      // Only directional sums support storage writes. Reuse the first page after resolving it.
      const scratch = !directional && (options.denoise || options.fillGutters) ? gpu.texture('filter', layout) : mapper.accum;

      mapper.resolve(finish);
      if (options.denoise) {
        output = await denoise(gpu, finish, geometry, page, { uniforms, offset: firstSample, stride, samples },
          image, scratch, mapper.variance, signal);
        finish = device.createCommandEncoder();
      }
      output = filterAtlas(gpu, finish, geometry, page, output, output === image ? scratch : image, options);
      await readPixels(gpu, finish, output, pixels, mapper.slice, options);
    }

    return { samples, bakedRays: submittedRays };
  }

  let result = await renderPages(0);

  for (let i = activePages; i < pages.length; i += activePages) {
    signal?.throwIfAborted();
    result = await renderPages(i);
  }
  signal?.throwIfAborted();

  return { pixels, ...result };
}
