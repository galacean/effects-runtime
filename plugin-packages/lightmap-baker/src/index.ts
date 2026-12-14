import type { Composition } from '@galacean/effects';
import { collectScene } from './scene';
import { buildAtlas } from './atlas';
import { computeLighting } from './compute';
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
  bakedRays: number,
  samples: number,
  targetRays: number,
  progress: number,
  elapsedMs: number,
}

export interface BakeOptions {
  /** Square atlas size in pixels, default 1024. */
  resolution?: number,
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
  signal?: AbortSignal,
  onProgress?: (status: BakeStatus) => void,
}

/** Sample the live composition. Its meshes and lighting stay untouched until apply(). */
export async function bakeLighting (composition: Composition, options: BakeOptions = {}): Promise<LightingBake> {
  const { resolution = 1024, rays = 512, bounces = 16, cacheSize = 256, cacheSamples = 32, signal } = options;

  checkRange('resolution', resolution, 16, 4096);
  checkRange('rays', rays, 1, 1024);
  checkRange('bounces', bounces, 0, 64);
  checkRange('cacheSize', cacheSize, 8, 2048);
  checkRange('cacheSamples', cacheSamples, 1, 256);
  const start = performance.now();

  function report (phase: BakePhase, bakedRays: number, samples: number): BakeStatus {
    const status = {
      phase, done: phase === BakePhase.Finished, resolution, bakedRays, targetRays: rays, samples,
      progress: Math.min(bakedRays / rays, 1), elapsedMs: performance.now() - start,
    };

    options.onProgress?.(status);

    return status;
  }

  signal?.throwIfAborted();
  report(BakePhase.Preparing, 0, 0);
  const scene = collectScene(composition);
  const atlas = buildAtlas(scene, resolution);

  report(BakePhase.Baking, 0, 0);
  const result = await computeLighting(scene, atlas, {
    resolution, rays, bounces, cacheSize, cacheSamples, signal,
    denoise: options.denoise === true, stitchSeams: options.stitchSeams !== false, fillGutters: options.fillGutters !== false,
    onBatch: (baked, samples) => report(BakePhase.Baking, baked, samples),
  });

  return new LightingBake(scene.owner, atlas.meshes, result.pixels, report(BakePhase.Finished, result.bakedRays, result.samples));
}

function checkRange (name: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(name + ' must be an integer between ' + min + ' and ' + max + '.');
  }
}
