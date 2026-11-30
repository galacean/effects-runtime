import { math, type Camera } from '@galacean/effects';
import type { Point2 } from '../../math/types';
import { GizmoBoundsType, type GizmoBounds } from './gizmo-bounds';
import type { GizmoHandle } from './gizmo-drawing';
import { distanceOfPointAndLine, projectionOfPointAndLine } from '../../math/projected-line';

const { Vector3, Ray } = math;
const pickDistance = 5;
const circlePickScale = 0.3;

export interface GizmoHit {
  key: string,
  /** A world-space grab point, supplied by rotation rings and spatial hits. */
  position?: math.Vector3,
}

interface GizmoPickGeometry {
  readonly handles: ReadonlyMap<string, GizmoHandle>,
  readonly picking: 'screen' | 'depth',
  readonly matrix: math.Matrix4,
  readonly projection?: math.Matrix4,
}

type BoundsHit = { distance: number, position?: math.Vector3 };

/** Pick visible handles using the drawing's distance policy. */
export function hitTestGizmo (
  geometry: GizmoPickGeometry, ray: math.Ray, point: math.Vector2, camera: Camera, viewportSize: Point2,
): GizmoHit | undefined {
  return geometry.picking === 'screen'
    ? pickScreenHandles(geometry, point, camera, viewportSize)
    : pickDepthHandles(geometry, ray, point, camera, viewportSize);
}

function pickScreenHandles (
  geometry: GizmoPickGeometry, point: math.Vector2, camera: Camera, viewportSize: Point2,
): GizmoHit | undefined {
  const projection = camera.getViewProjectionMatrix();
  const view = camera.getInverseViewMatrix().transformNormal(new Vector3(0, 0, 1));
  const project = (position: math.Vector3) => {
    const ndc = position.clone().applyProjectionMatrix(projection);

    return new math.Vector2(ndc.x * viewportSize.x / 2, ndc.y * viewportSize.y / 2);
  };
  const mouse = new math.Vector2(point.x * viewportSize.x / 2, point.y * viewportSize.y / 2);
  let nearest: GizmoHit | undefined;
  let distance = pickDistance;

  for (const handle of geometry.handles.values()) {
    if (!handle.visible) { continue; }
    for (const bound of handle.bounds) {
      const hit = pickScreenBounds(bound, geometry.matrix, mouse, project, view);

      if (hit && hit.distance <= distance) {
        distance = hit.distance;
        nearest = { key: handle.id, position: hit.position };
      }
    }
  }

  return nearest;
}

function pickScreenBounds (
  bound: GizmoBounds, matrix: math.Matrix4, mouse: math.Vector2,
  project: (point: math.Vector3) => math.Vector2, view: math.Vector3,
): BoundsHit | undefined {
  switch (bound.type) {
    case GizmoBoundsType.line: {
      const from = project(bound.points[0].clone().applyMatrix(matrix));
      const to = project(bound.points[1].clone().applyMatrix(matrix));

      return { distance: closestPointOnSegment(mouse, from, to).point.distance(mouse) };
    }
    case GizmoBoundsType.box:
      return { distance: distanceToScreenBox(mouse, bound.center ?? Vector3.ZERO, bound.size, matrix, project) };
    case GizmoBoundsType.circle: {
      const normal = bound.normal.clone().normalize();
      const u = new Vector3().crossVectors(normal, Math.abs(normal.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).normalize();
      const v = new Vector3().crossVectors(normal, u);
      const center = matrix.getTranslation(new Vector3());
      const worldNormal = matrix.transformNormal(normal).normalize();
      let previous = u.clone().multiply(bound.radius).applyMatrix(matrix);
      let nearest: BoundsHit | undefined;

      for (let i = 1; i <= 96; i++) {
        const angle = i * Math.PI * 2 / 96;
        const current = u.clone().multiply(Math.cos(angle)).add(v.clone().multiply(Math.sin(angle))).multiply(bound.radius).applyMatrix(matrix);
        const visible = !bound.frontOnly || Math.abs(worldNormal.dot(view)) > 0.999
          || previous.clone().add(current).multiply(0.5).subtract(center).dot(view) >= 0;

        if (visible) {
          const closest = closestPointOnSegment(mouse, project(previous), project(current));
          const distance = closest.point.distance(mouse) * circlePickScale;

          if (!nearest || distance <= nearest.distance) {
            nearest = { distance, position: previous.clone().multiply(1 - closest.t).add(current.clone().multiply(closest.t)) };
          }
        }
        previous = current;
      }

      return nearest;
    }
    default:
      return;
  }
}

function pickDepthHandles (
  geometry: GizmoPickGeometry, ray: math.Ray, point: math.Vector2, camera: Camera, viewportSize: Point2,
): GizmoHit | undefined {
  let nearest: GizmoHit | undefined;
  let distance = Infinity;

  for (const handle of geometry.handles.values()) {
    if (!handle.visible) { continue; }
    for (const bound of handle.bounds) {
      const hit = pickDepthBounds(bound, geometry, ray, point, camera, viewportSize);

      if (hit && hit.distance < distance) {
        distance = hit.distance;
        nearest = { key: handle.id, position: hit.position };
      }
    }
  }

  return nearest;
}

function pickDepthBounds (
  bound: GizmoBounds, geometry: GizmoPickGeometry, ray: math.Ray, point: math.Vector2, camera: Camera, viewportSize: Point2,
): BoundsHit | undefined {
  let position: math.Vector3 | undefined;
  let viewDepth: number | undefined;

  switch (bound.type) {
    case GizmoBoundsType.line:
      position = intersectRayLine(new Vector3(), point, bound.points, bound.width / 2, geometry.matrix, camera);

      break;
    case GizmoBoundsType.triangle:
      for (const triangle of bound.triangles) {
        const hit = ray.intersectTriangle({
          p0: new Vector3().copyFrom(triangle.p0).applyMatrix(geometry.matrix),
          p1: new Vector3().copyFrom(triangle.p1).applyMatrix(geometry.matrix),
          p2: new Vector3().copyFrom(triangle.p2).applyMatrix(geometry.matrix),
        }, new Vector3(), bound.backfaceCulling);

        if (hit && (!position || ray.origin.distanceSquared(hit) < ray.origin.distanceSquared(position))) { position = hit; }
      }

      break;
    case GizmoBoundsType.sphere: {
      const center = geometry.matrix.projectPoint(bound.center ?? Vector3.ZERO, new Vector3());

      if (geometry.projection) {
        const projection = geometry.projection.clone().multiply(camera.getViewMatrix());
        const screenCenter = projection.projectPoint(center, new Vector3());
        const up = camera.getInverseViewMatrix().transformNormal(new Vector3(0, 1, 0)).multiply(bound.radius);
        const edge = projection.projectPoint(center.clone().add(up), new Vector3()).toVector2().subtract(screenCenter.toVector2());
        const delta = point.clone().subtract(screenCenter.toVector2());

        delta.set(delta.x * viewportSize.x / 2, delta.y * viewportSize.y / 2);
        edge.set(edge.x * viewportSize.x / 2, edge.y * viewportSize.y / 2);
        if (delta.length() < edge.length() * 1.2) {
          position = center;
          viewDepth = -camera.getViewMatrix().projectPoint(center, new Vector3()).z;
        }
      } else {
        const inverse = geometry.matrix.clone().invert();
        const localRay = new Ray(inverse.projectPoint(ray.origin, new Vector3()), inverse.transformNormal(ray.direction));
        const hit = localRay.intersectSphere({ center: bound.center ?? Vector3.ZERO, radius: bound.radius }, new Vector3());

        if (hit) { position = geometry.matrix.projectPoint(hit, new Vector3()); }
      }

      break;
    }
    case GizmoBoundsType.box: {
      const inverse = geometry.matrix.clone().invert();
      const localRay = new Ray(inverse.projectPoint(ray.origin, new Vector3()), inverse.transformNormal(ray.direction));
      const center = bound.center ?? Vector3.ZERO;
      const half = bound.size.clone().multiply(0.5);
      const hit = localRay.intersectBox({ min: center.clone().subtract(half), max: center.clone().add(half) }, new Vector3());

      if (hit) { position = geometry.matrix.projectPoint(hit, new Vector3()); }

      break;
    }
  }

  return position ? { position, distance: viewDepth ?? ray.origin.distanceSquared(position) } : undefined;
}

function closestPointOnSegment (point: math.Vector2, from: math.Vector2, to: math.Vector2): { point: math.Vector2, t: number } {
  const delta = to.clone().subtract(from);
  const t = delta.lengthSquared() > 0 ? Math.max(0, Math.min(1, point.clone().subtract(from).dot(delta) / delta.lengthSquared())) : 0;

  return { point: from.clone().add(delta.multiply(t)), t };
}

/** Distance to the projected silhouette, including the interior of the box. */
function distanceToScreenBox (
  point: math.Vector2, center: math.Vector3, size: math.Vector3, matrix: math.Matrix4,
  project: (point: math.Vector3) => math.Vector2,
): number {
  const corners: math.Vector2[] = [];

  for (const x of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        corners.push(project(new Vector3(center.x + x * size.x, center.y + y * size.y, center.z + z * size.z).applyMatrix(matrix)));
      }
    }
  }
  corners.sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a: math.Vector2, b: math.Vector2, c: math.Vector2) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const hull: math.Vector2[] = [];

  for (const corner of corners) {
    while (hull.length > 1 && cross(hull[hull.length - 2], hull[hull.length - 1], corner) <= 0) { hull.pop(); }
    hull.push(corner);
  }
  const lower = hull.length;

  for (let i = corners.length - 2; i >= 0; i--) {
    while (hull.length > lower && cross(hull[hull.length - 2], hull[hull.length - 1], corners[i]) <= 0) { hull.pop(); }
    hull.push(corners[i]);
  }
  hull.pop();
  let distance = Infinity;
  let inside = hull.length > 2;

  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];

    distance = Math.min(distance, closestPointOnSegment(point, a, b).point.distance(point));
    inside &&= cross(a, b, point) >= 0;
  }

  return inside ? 0 : distance;
}

/**
 * 线条包围盒射线检测算法
 * @param out - 射线与包围盒交点位置
 * @param pointInCanvas - 归一化的画布交互点坐标
 * @param points - 线条包围盒两端点位置
 * @param radius - 线条包围盒辐射半径
 * @param camera - 相机对象
 * @returns 射线与包围盒交点位置 | undefined
 */
function intersectRayLine (
  out: math.Vector3,
  pointInCanvas: math.Vector2,
  points: [p0: math.Vector3, p1: math.Vector3],
  radius: number,
  worldMat4: math.Matrix4,
  camera: Camera,
): math.Vector3 | undefined {
  // 构造一个辐射半径边缘的点 radiusPoint
  const up = new Vector3(
    worldMat4.elements[1],
    worldMat4.elements[5],
    worldMat4.elements[9],
  ).normalize();

  const radiusPoint = up.clone().multiply(radius);

  radiusPoint.add(points[0]);

  // 计算 start、end、radius 在屏幕空间上的投影
  const mvpMat4 = camera.getModelViewProjection(new math.Matrix4(), worldMat4);

  const screenStart = mvpMat4.projectPoint(points[0], new Vector3());
  const screenEnd = mvpMat4.projectPoint(points[1], new Vector3());
  const screenRadiusPoint = mvpMat4.projectPoint(radiusPoint, new Vector3());

  const screenRadiusVector = screenRadiusPoint.clone().subtract(screenStart);

  const screenRadius = screenRadiusVector.length();

  // 计算屏幕交互点与线条的距离
  const { distance, isInLine } = distanceOfPointAndLine(pointInCanvas, [screenStart.toVector2(), screenEnd.toVector2()]);

  if (distance <= screenRadius && isInLine) { // 距离小于阈值且交互点在线条上的投影位于线段内
    // 计算交互点在线条上的投影并转换为世界坐标
    const screenPosition = projectionOfPointAndLine(pointInCanvas, [screenStart, screenEnd]);
    const inverseViewProjection = camera.getInverseViewProjectionMatrix();

    inverseViewProjection.projectPoint(screenPosition, out);

    return out;
  }
}
