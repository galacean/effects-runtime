import type { Box3 } from '@galacean/effects-math/es/core/box3';
import type { RendererComponent } from '../components/renderer-component';
import type { RendererListCommand } from './renderer-list';
import type { SceneRendering } from './scene-rendering';

/**
 * 平面按 x、y、z、w 连续存放。
 * @hidden
 */
export interface CullingParameters {
  readonly planes: number[],
}

/**
 * 空间测试完成后就地筛选本组的可见索引，保留原注册顺序。
 * @hidden
 */
export type CullResultsPostProcessor = (renderers: readonly RendererComponent[], indices: number[], group?: string) => void;

interface ShadowCasterData {
  readonly bounds: Box3,
  readonly prepare: (splitIndex: number) => RendererListCommand,
}

/**
 * 当前相机的可见物体、扩展绘制分组和各光源的阴影投射物。
 * @hidden
 */
export class CullingResults {
  readonly groups = new Map<string, RendererComponent[]>();
  private readonly shadowCasters: ShadowCasterData[] = [];

  /** @internal */
  constructor (readonly visibleRenderers: RendererComponent[]) {}

  /** @hidden */
  setShadowCasters (lightIndex: number, bounds: Box3, prepare: (splitIndex: number) => RendererListCommand): void {
    this.shadowCasters[lightIndex] = { bounds, prepare };
  }

  /** @hidden */
  getShadowCasterBounds (lightIndex: number, outBounds?: Box3): boolean {
    const casters = this.shadowCasters[lightIndex];

    if (!casters) {
      outBounds?.makeEmpty();

      return false;
    }
    outBounds?.copyFrom(casters.bounds);

    return true;
  }

  /** @internal */
  prepareDrawShadowsCommand (lightIndex: number, splitIndex: number): RendererListCommand {
    return this.shadowCasters[lightIndex].prepare(splitIndex);
  }
}

/** @internal */
export function cullScene (
  scene: SceneRendering, parameters?: CullingParameters, postProcessCullResults?: CullResultsPostProcessor,
): CullingResults {
  const results = new CullingResults(cullRenderers(scene.renderers, parameters, postProcessCullResults));

  for (const [name, renderers] of scene.groups) {
    const visible = cullRenderers(renderers, parameters, postProcessCullResults, name);

    if (visible.length) {
      results.groups.set(name, visible);
    }
  }

  return results;
}

/** @internal */
export function cullRenderers<T extends RendererComponent> (
  renderers: readonly T[], parameters?: CullingParameters, postProcessCullResults?: CullResultsPostProcessor, group?: string,
): T[] {
  const visible: T[] = [];
  const indices: number[] = [];

  for (let i = 0; i < renderers.length; i++) {
    const renderer = renderers[i];

    if (renderer.forceRenderingOff || renderer.maskProcessor.isTrackMatteSourceOnly) {
      continue;
    }
    if (parameters && renderer.getWorldRenderBounds && !intersectsPlanes(renderer.getWorldRenderBounds(), parameters)) {
      continue;
    }
    if (postProcessCullResults) {
      indices.push(i);
    } else {
      visible.push(renderer);
    }
  }
  if (postProcessCullResults) {
    postProcessCullResults(renderers, indices, group);
    for (const index of indices) {
      visible.push(renderers[index]);
    }
  }

  return visible;
}

/** @hidden */
export function intersectsPlanes (bounds: Box3, { planes }: CullingParameters): boolean {
  const { min, max } = bounds;

  for (let i = 0; i < planes.length; i += 4) {
    const x = planes[i];
    const y = planes[i + 1];
    const z = planes[i + 2];
    const distance = x * (x > 0 ? max.x : min.x) + y * (y > 0 ? max.y : min.y) + z * (z > 0 ? max.z : min.z) + planes[i + 3];

    if (distance < 0) {
      return false;
    }
  }

  return true;
}
