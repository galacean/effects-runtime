import type { VFXItem } from '../vfx-item';

export interface MaterialBlendingStates {
  blending?: boolean,
  blendFunction?: [blendSrc: GLenum, blendDst: GLenum, blendSrcAlpha: GLenum, blendDstAlpha: GLenum],
  blendEquation?: [blendEquationRGB: GLenum, blendEquationAlpha: GLenum],
  blendColor?: [r: number, g: number, b: number, a: number],
}

export interface MaterialStencilStates {
  stencilTest?: boolean,
  stencilReadMask?: [front: GLenum, back: GLenum],
  stencilWriteMask?: [front: GLenum, back: GLenum],
  stencilRef?: [front: GLenum, back: GLenum],
  stencilFunc?: [front: GLenum, back: GLenum],
  stencilOpFail?: [front: GLenum, back: GLenum],
  stencilOpZFail?: [front: GLenum, back: GLenum],
  stencilOZPass?: [front: GLenum, back: GLenum],
}

export interface MaterialSideStates {
  culling?: boolean,
  cullFace?: GLenum,
  frontFace?: GLenum,
}

export interface MaterialStates extends MaterialBlendingStates, MaterialStencilStates, MaterialSideStates {
  sampleAlphaToCoverage?: boolean,
  colorMask?: [r: boolean, g: boolean, b: boolean, a: boolean],
  depthTest?: boolean,
  depthMask?: boolean,
  depthFunc?: number,
  depthRange?: [zNear: number, zFar: number],
  polygonOffset?: [factor: number, units: number],
  polygonOffsetFill?: boolean,
}

/** 仅在本次绘制中覆盖材质的宏和渲染状态。 */
export interface MaterialOverrides {
  readonly macros: Readonly<Record<string, boolean | number>>,
  readonly blending?: boolean,
  readonly depthTest?: boolean,
  readonly depthMask?: boolean,
  readonly depthFunc?: number,
}

export enum ShaderType {
  vertex = 0,
  fragment = 1
}

/**
 * 可绘制模板遮罩的对象。
 */
export interface Maskable {
  item: VFXItem,
  drawStencilMask (maskRef: number): void,
}

/**
 * 轨道遮罩引用信息，支持正向和反向裁剪
 */
export interface TrackMatteReference {
  /**
   * 轨道遮罩来源
   */
  maskable: Maskable,
  /**
   * 是否反向蒙版（true: 反向遮挡，false: 正向遮挡）
   */
  inverted: boolean,
}

