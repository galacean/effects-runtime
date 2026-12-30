import type { RenderStateOverrides } from '../material';
import type { Renderer } from './renderer';

export enum RendererListType {
  Renderers = 0,
  Shadows = 1,
}

/** 按原始子网格索引绘制，保留几何体与材质的对应关系。 */
export interface SubMeshRenderer {
  drawSubMeshes (renderer: Renderer, subMeshIndices: readonly number[], stateOverrides?: RenderStateOverrides): void,
}

export interface RendererListDraw {
  readonly renderer: SubMeshRenderer,
  readonly subMeshIndices: readonly number[],
}

/** 列表索引在清理后会复用，调用方应在本次绘制中将列表交给创建它的 Renderer。 */
export interface RendererList {
  readonly index: number,
  readonly type: RendererListType,
}
