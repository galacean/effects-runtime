import type { CullingResults } from './culling';
import type { Renderer } from './renderer';

export enum RendererListType {
  Renderers = 0,
  Shadows = 1,
}

/** @hidden */
export enum SortingCriteria {
  None = 0,
  RendererPriority = 1 << 6,
}

/** @hidden */
export interface RendererListParams {
  readonly cullingResults: CullingResults,
  readonly sortingCriteria: SortingCriteria,
  /** 指定扩展绘制分组，省略时使用主场景的可见物体。 */
  readonly group?: string,
}

/** 一份准备好的列表命令可以在当前视图内重复执行。 */
export interface RendererListCommand {
  execute (renderer: Renderer): void,
}

/** @hidden */
export interface ShadowDrawingSettings {
  readonly cullingResults: CullingResults,
  readonly lightIndex: number,
  readonly splitIndex: number,
}

/** 索引按类型独立分配，清理后会复用。列表只在创建它的 Renderer 的本次绘制中有效。 */
export interface RendererList {
  readonly index: number,
  readonly type: RendererListType,
}
