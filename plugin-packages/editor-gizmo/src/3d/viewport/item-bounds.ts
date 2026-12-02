import { math, RendererComponent, type VFXItem } from '@galacean/effects';
import { Vector3 } from '../../math/core';

/** World-space geometry bounds of items and their descendants. */
export function getItemWorldBoundsCorners (roots: readonly VFXItem[]): Vector3[] {
  const points: Vector3[] = [];
  const items = new Set(roots.flatMap(item => [item, ...item.getDescendants()]));

  items.forEach(item => {
    const geometryBounds = new math.Box3();
    const matrix = item.transform.getWorldMatrix();

    for (const renderer of item.getComponents(RendererComponent)) {
      geometryBounds.union(renderer.getBoundingBox());
    }
    if (geometryBounds.isEmpty()) {
      const bounds = item.definition.content?.options?.bounding as { center?: number[], size?: number[] } | undefined;
      const [cx, cy, cz] = bounds?.center ?? [0, 0, 0];
      const [width, height, depth] = bounds?.size ?? [item.transform.size.x, item.transform.size.y, 0];

      geometryBounds.min.set(cx - width / 2, cy - height / 2, cz - depth / 2);
      geometryBounds.max.set(cx + width / 2, cy + height / 2, cz + depth / 2);
    }
    for (const x of [geometryBounds.min.x, geometryBounds.max.x]) {
      for (const y of [geometryBounds.min.y, geometryBounds.max.y]) {
        for (const z of [geometryBounds.min.z, geometryBounds.max.z]) {
          points.push(new Vector3(x, y, z).applyMatrix(matrix));
        }
      }
    }
  });

  return points;
}
