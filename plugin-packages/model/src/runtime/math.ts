import { math } from '@galacean/effects';

export const {
  Vector2, Vector3, Vector4, Matrix3, Matrix4, Color, Euler, EulerOrder, Quaternion,
  Box3, Sphere, Ray, DEG2RAD,
} = math;

export type Ray = math.Ray;
export type Euler = math.Euler;
export type Vector2 = math.Vector2;
export type Vector3 = math.Vector3;
export type Vector4 = math.Vector4;
export type Matrix3 = math.Matrix3;
export type Matrix4 = math.Matrix4;
export type Color = math.Color;
export type Quaternion = math.Quaternion;

/** Transform the center and project the half extents onto each axis without allocating eight corner points. */
export function transformBounds (box: math.Box3, matrix: Matrix4, out: math.Box3): math.Box3 {
  if (box.isEmpty()) {
    return out.makeEmpty();
  }
  const m = matrix.elements;
  const { min, max } = box;
  const x = (max.x - min.x) * 0.5;
  const y = (max.y - min.y) * 0.5;
  const z = (max.z - min.z) * 0.5;
  const dx = Math.abs(m[0]) * x + Math.abs(m[4]) * y + Math.abs(m[8]) * z;
  const dy = Math.abs(m[1]) * x + Math.abs(m[5]) * y + Math.abs(m[9]) * z;
  const dz = Math.abs(m[2]) * x + Math.abs(m[6]) * y + Math.abs(m[10]) * z;
  const center = matrix.transformPoint(out.min.set(min.x + x, min.y + y, min.z + z));

  out.max.set(center.x + dx, center.y + dy, center.z + dz);
  out.min.set(center.x - dx, center.y - dy, center.z - dz);

  return out;
}
