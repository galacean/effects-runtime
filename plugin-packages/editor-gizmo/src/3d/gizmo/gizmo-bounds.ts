import type { math } from '@galacean/effects';

type Vector3 = math.Vector3;

/**
 * 包围盒类型
 */
export enum GizmoBoundsType {
  box,
  sphere,
  convexHull,
  line,
  circle,
}

export interface GizmoCircleBounds {
  type: GizmoBoundsType.circle,
  normal: Vector3,
  radius: number,
  frontOnly?: boolean,
}

/**
 * 线条包围盒类型
 */
export interface GizmoLineBounds {
  type: GizmoBoundsType.line,
  // 线条包围盒两端点
  points: [Vector3, Vector3],
}

/**
 * 立方体包围盒类型
 */
export interface GizmoBoxBounds {
  type: GizmoBoundsType.box,
  //包围形状相对于元素位置的偏移，默认[0,0,0]
  center?: Vector3,
  //包围盒的xyz长度，当type为box时生效
  size: Vector3,
}

/**
 * 球体包围盒类型
 */
export interface GizmoSphereBounds {
  type: GizmoBoundsType.sphere,
  //包围形状相对于元素位置的偏移，默认[0,0,0]
  center?: Vector3,
  //包围球的半径，当type为sphere时生效
  radius: number,
}

/**
 * 箭头和平面手柄的局部顶点，投影后取凸包。
 */
export interface GizmoConvexHullBounds {
  type: GizmoBoundsType.convexHull,
  points: readonly Vector3[],
}

export type GizmoBounds =
  | GizmoBoxBounds
  | GizmoSphereBounds
  | GizmoConvexHullBounds
  | GizmoLineBounds
  | GizmoCircleBounds
  ;
