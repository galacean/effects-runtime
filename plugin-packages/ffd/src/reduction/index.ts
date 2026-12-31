export type { FFDShaderConfig } from './tier';
export {
  DEFAULT_MAX_BLOCK_NUM,
  FIXED_UNIFORM_OVERHEAD,
  MAX_BLOCK_NUM,
  MIN_BLOCK_NUM,
  MIN_VERTEX_UNIFORMS,
  REDUCTION_TIERS,
  getOptimalBlockNum,
  resolveShaderConfig,
  resolveTargetResolution,
} from './tier';

export type { OrderReductionSolver, Point3D } from './solver';
export {
  bernstein,
  createOrderReductionSolver,
  evaluateBezierSurface,
} from './solver';

export type {
  ClipReference,
  Vector3PropertyPlayableAssetData,
  Vector3PropertyTrackData,
} from './timeline';

export type { FFDComponentDataWithLayers, ReduceFFDOptions } from './scene';
export {
  adaptSceneFFDForDevice,
  reduceFFDOrderForSceneData,
} from './scene';
