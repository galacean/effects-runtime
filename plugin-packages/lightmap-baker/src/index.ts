import type { Composition, Geometry } from '@galacean/effects';
import type { MeshComponent } from '@galacean/effects-plugin-model';
import { collectScene } from './scene';
import { type Atlas, buildAtlas } from './atlas';
import { computeLighting, createBakeGPU } from './compute';
import type { BakeGPU } from './gpu';
import { LightingBake } from './lighting';
import { defaultTexelSize } from './unwrap';

export { prepareLightmapUVs } from './geometry';

export type { BakedMesh } from './atlas';
export { LightingBake, type AppliedLighting } from './lighting';

export enum BakePhase {
  Preparing = 'preparing',
  Baking = 'baking',
  Finished = 'finished',
}

export interface BakeStatus {
  phase: BakePhase,
  done: boolean,
  resolution: number,
  width: number,
  height: number,
  pages: number,
  preparedMeshes: number,
  totalMeshes: number,
  bakedRays: number,
  samples: number,
  targetRays: number,
  progress: number,
  elapsedMs: number,
}

export interface BakeOptions {
  /** Maximum atlas side in pixels, default 2048. */
  resolution?: number,
  /** World space units per lightmap texel, default 0.2. */
  texelSize?: number,
  /** Gather rays per texel, default 512. */
  rays?: number,
  /** Diffuse cache iterations, default 16. */
  bounces?: number,
  /** Resolution of the diffuse bounce cache, default 256. */
  cacheSize?: number,
  /** Samples for the final cache solve, default 32. */
  cacheSamples?: number,
  /** Filter the final diffuse lighting using surface guides and variance, default false. */
  denoise?: boolean,
  stitchSeams?: boolean,
  fillGutters?: boolean,
  /** Sample the source meshes while a previous bake is still displayed. */
  sourceGeometries?: ReadonlyMap<MeshComponent, Geometry>,
  signal?: AbortSignal,
  onProgress?: (status: BakeStatus) => void,
  /** Prioritize the composition camera and publish intermediate lightmaps before final filtering. */
  onPreview?: (bake: LightingBake) => void,
}

/** Reuse the device and scene preparation while editing a composition. */
export class LightmapBaker {
  private gpu?: BakeGPU;
  private atlas?: Atlas;
  private pending?: Promise<LightingBake | void>;

  bake (composition: Composition, options: BakeOptions = {}): Promise<LightingBake> {
    // Cancellation can arrive while the previous readback still owns the shared buffer.
    const run = () => this.run(composition, options);
    const task = this.pending ? this.pending.then(run, run) : run();

    this.pending = task;

    return task;
  }

  dispose (): void {
    const release = () => {
      this.gpu?.device.destroy();
      this.gpu = undefined;
      this.atlas = undefined;
    };

    this.pending = this.pending?.then(release, release);
  }

  private async run (composition: Composition, options: BakeOptions): Promise<LightingBake> {
    const { resolution = 2048, texelSize = defaultTexelSize, rays = 512, bounces = 16, cacheSize = 256, cacheSamples = 32, signal } = options;

    checkRange('resolution', resolution, 16, 4096);
    if (!Number.isFinite(texelSize) || texelSize <= 0) {
      throw new Error('Texel Size must be a positive number.');
    }
    checkRange('rays', rays, 1, 1024);
    checkRange('bounces', bounces, 0, 64);
    checkRange('cacheSize', cacheSize, 8, 2048);
    checkRange('cacheSamples', cacheSamples, 1, 256);
    const start = performance.now();

    signal?.throwIfAborted();
    const scene = collectScene(composition);
    const totalMeshes = scene.receivers.length;
    let preparedMeshes = 0;
    let width = 0;
    let height = 0;
    let pages = 0;

    function status (phase: BakePhase, bakedRays: number, samples: number, progress = Math.min(bakedRays / rays, 1)): BakeStatus {
      return {
        phase, done: phase === BakePhase.Finished, resolution, bakedRays, targetRays: rays, samples,
        width, height, pages, preparedMeshes, totalMeshes, progress, elapsedMs: performance.now() - start,
      };
    }

    function report (phase: BakePhase, bakedRays: number, samples: number, fraction?: number): BakeStatus {
      const progress = status(phase, bakedRays, samples, fraction);

      options.onProgress?.(progress);

      return progress;
    }

    report(BakePhase.Preparing, 0, 0);
    if (!this.gpu) {
      const gpu = await createBakeGPU();

      this.gpu = gpu;
      // A preview may outlive its device after a GPU reset.
      void gpu.device.lost.then(() => {
        if (this.gpu === gpu) {
          this.gpu = undefined;
        }
      });
    }

    signal?.throwIfAborted();
    const gpu = this.gpu;
    const atlas = await buildAtlas(scene, {
      resolution, texelSize, signal, sourceGeometries: options.sourceGeometries, layerLimit: gpu.device.limits.maxTextureArrayLayers,
      onUnwrap (completed) {
        preparedMeshes = completed;
        report(BakePhase.Preparing, 0, 0);
      },
    }, this.atlas);

    signal?.throwIfAborted();
    this.atlas = atlas;
    preparedMeshes = totalMeshes;
    ({ width, height, pages } = atlas.layout);

    report(BakePhase.Baking, 0, 0);
    const { onPreview } = options;
    const result = await computeLighting(gpu, scene, atlas, {
      rays, bounces, cacheSize, cacheSamples, signal,
      denoise: options.denoise === true, stitchSeams: options.stitchSeams !== false, fillGutters: options.fillGutters !== false,
      onBatch: (baked, samples, progress) => report(BakePhase.Baking, baked, samples, progress),
      preview: onPreview && {
        camera: composition.camera,
        display: (pixels, baked, samples) => onPreview(new LightingBake(scene.owner, atlas.meshes, pixels, status(BakePhase.Baking, baked, samples))),
      },
    });

    return new LightingBake(scene.owner, atlas.meshes, result.pixels, report(BakePhase.Finished, result.bakedRays, result.samples));
  }
}

/** Sample once without retaining any GPU resources after completion. */
export async function bakeLighting (composition: Composition, options: BakeOptions = {}): Promise<LightingBake> {
  const baker = new LightmapBaker();

  try {
    return await baker.bake(composition, options);
  } finally {
    baker.dispose();
  }
}

function checkRange (name: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(name + ' must be an integer between ' + min + ' and ' + max + '.');
  }
}
