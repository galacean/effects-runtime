import type { Composition, Geometry } from '@galacean/effects';
import type { MeshComponent } from '@galacean/effects-plugin-model';
import { collectScene } from './scene';
import { type Atlas, buildAtlas } from './atlas';
import { computeLighting, createBakeGPU } from './compute';
import type { BakeGPU } from './gpu';
import { LightingBake } from './lighting';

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
  directional: boolean,
  bakedRays: number,
  samples: number,
  targetRays: number,
  progress: number,
  elapsedMs: number,
}

export interface BakeOptions {
  /** Square atlas size in pixels, default 1024. */
  resolution?: number,
  /** Bake first-order spherical harmonics in four RGB16F layers, default false. */
  directional?: boolean,
  /** Gather rays per texel, default 512. */
  rays?: number,
  /** Diffuse cache iterations, default 16. */
  bounces?: number,
  /** Resolution of the diffuse bounce cache, default 256. */
  cacheSize?: number,
  /** Samples for the final cache solve, default 32. */
  cacheSamples?: number,
  /** Denoise the final lighting using surface guides, default false. */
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
    const { resolution = 1024, directional = false, rays = 512, bounces = 16, cacheSize = 256, cacheSamples = 32, signal } = options;

    checkRange('resolution', resolution, 16, 4096);
    checkRange('rays', rays, 1, 1024);
    checkRange('bounces', bounces, 0, 64);
    checkRange('cacheSize', cacheSize, 8, 2048);
    checkRange('cacheSamples', cacheSamples, 1, 256);
    const start = performance.now();

    function status (phase: BakePhase, bakedRays: number, samples: number): BakeStatus {
      return {
        phase, done: phase === BakePhase.Finished, resolution, directional, bakedRays, targetRays: rays, samples,
        progress: Math.min(bakedRays / rays, 1), elapsedMs: performance.now() - start,
      };
    }

    function report (phase: BakePhase, bakedRays: number, samples: number): BakeStatus {
      const progress = status(phase, bakedRays, samples);

      options.onProgress?.(progress);

      return progress;
    }

    signal?.throwIfAborted();
    report(BakePhase.Preparing, 0, 0);
    const scene = collectScene(composition);
    const atlas = buildAtlas(scene, resolution, options.sourceGeometries, this.atlas);

    this.atlas = atlas;

    report(BakePhase.Baking, 0, 0);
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
    const { onPreview } = options;
    const result = await computeLighting(this.gpu, scene, atlas, {
      resolution, directional, rays, bounces, cacheSize, cacheSamples, signal,
      denoise: options.denoise === true, stitchSeams: options.stitchSeams !== false, fillGutters: options.fillGutters !== false,
      onBatch: (baked, samples) => report(BakePhase.Baking, baked, samples),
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
