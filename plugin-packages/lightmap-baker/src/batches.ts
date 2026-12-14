import type { AtlasPage, SurfaceRange } from './atlas';
import type { Size } from './packing';

export interface BakeRegion extends Size {
  x: number,
  y: number,
  ranges: SurfaceRange[],
}

const regionSize = 128;
const targetFrameMs = 1000 / 30;

export const maxRaysPerSample = 8;

// Limit a single submission to four full samples of one region.
const maxBatchRays = 4 * maxRaysPerSample;

// An editor tab can be hidden while a bake is waiting for the next frame.
export function nextBakeFrame (signal?: AbortSignal): Promise<number> {
  signal?.throwIfAborted();

  return new Promise((resolve, reject) => {
    const id = requestAnimationFrame(time => {
      signal?.removeEventListener('abort', abort);
      resolve(time);
    });

    function abort (): void {
      cancelAnimationFrame(id);
      reject(signal!.reason);
    }

    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function bakeRegions (page: AtlasPage, size: Size): BakeRegion[] {
  const regions: BakeRegion[] = [];

  for (let y = 0; y < size.height; y += regionSize) {
    for (let x = 0; x < size.width; x += regionSize) {
      const width = Math.min(regionSize, size.width - x);
      const height = Math.min(regionSize, size.height - y);
      const ranges: SurfaceRange[] = [];

      for (const range of page.ranges) {
        const uv = range.uvScale;

        // Include meshes on either side of a tile edge for subpixel jitter.
        if (uv.x * size.width < x + width + 1 && (uv.x + uv.z) * size.width > x - 1 &&
          uv.y * size.height < y + height + 1 && (uv.y + uv.w) * size.height > y - 1) {
          ranges.push(range);
        }
      }
      if (ranges.length) {
        regions.push({ x, y, width, height, ranges });
      }
    }
  }

  return regions;
}

/** Budget rays across all pages and regions, with only one GPU batch outstanding. */
export class BakeScheduler {
  private frameId: number;
  private lastFrame = 0;
  private frameMs = targetFrameMs;
  private usedRays = 0;
  private batchRays = maxRaysPerSample;
  raysPerFrame = maxRaysPerSample;

  constructor (private readonly device: GPUDevice, private readonly signal?: AbortSignal) {
    this.frameId = requestAnimationFrame(this.onFrame);
  }

  dispose (): void {
    cancelAnimationFrame(this.frameId);
  }

  // A frame can contain several submissions, and one submission can span several frames.
  private readonly onFrame = (time: number): void => {
    if (this.lastFrame && this.usedRays) {
      this.frameMs += (time - this.lastFrame - this.frameMs) * 0.2;
      if (this.frameMs < targetFrameMs * 0.9) {
        this.raysPerFrame = Math.min(this.raysPerFrame + maxRaysPerSample, 64);
      } else if (this.frameMs > targetFrameMs * 1.05) {
        this.raysPerFrame = Math.max(this.raysPerFrame - maxRaysPerSample, maxRaysPerSample);
      }
    }
    this.lastFrame = time;
    this.usedRays = 0;
    this.frameId = requestAnimationFrame(this.onFrame);
  };

  async run (
    count: number, rays: number, draw: (encoder: GPUCommandEncoder, steps: number) => void,
    progress?: (fraction: number) => void,
  ): Promise<void> {
    let completed = 0;

    while (completed < count) {
      this.signal?.throwIfAborted();
      if (this.usedRays + rays > this.raysPerFrame || performance.now() - this.lastFrame >= targetFrameMs) {
        await nextBakeFrame(this.signal);
      }
      const budget = Math.min(this.batchRays, this.raysPerFrame - this.usedRays);
      const steps = Math.min(Math.floor(budget / rays), count - completed);
      const start = performance.now();
      const encoder = this.device.createCommandEncoder();

      draw(encoder, steps);
      this.usedRays += steps * rays;
      this.device.queue.submit([encoder.finish()]);
      await this.device.queue.onSubmittedWorkDone();
      this.signal?.throwIfAborted();
      const elapsed = performance.now() - start;

      // Keep individual submissions short even when the viewport is refreshing quickly.
      if (elapsed > targetFrameMs * 0.9) {
        this.batchRays = Math.max(maxRaysPerSample, Math.floor(steps * rays * 0.75));
      } else if (elapsed < targetFrameMs * 0.6) {
        this.batchRays = Math.min(maxBatchRays, this.batchRays + maxRaysPerSample);
      }
      completed += steps;
      progress?.(completed / count);
    }
  }
}
