import { BillboardComponent, math, RendererComponent, spec, type VFXItem } from '@galacean/effects';
import { ModelMeshComponent } from '@galacean/effects-plugin-model';
import { Vector3 } from '../math/core';

export function isModel (item: VFXItem): boolean {
  return item.type === spec.ItemType.mesh || item.type === spec.ItemType.tree;
}

// A synchronous frame may ask for the same skinned bounds from the handles, focus and 2D projection.
const frameBounds = new WeakMap<RendererComponent, { time: number, matrix: math.Matrix4, box: math.Box3 }>();

function localBounds (renderer: RendererComponent): math.Box3 {
  if (!(renderer instanceof ModelMeshComponent) || !renderer.content?.hasSkin) {
    return renderer.getBoundingBox();
  }
  const time = renderer.item.composition?.time;

  if (time === undefined) {
    return renderer.getBoundingBox();
  }
  const matrix = renderer.transform.getWorldMatrix();
  const cached = frameBounds.get(renderer);

  if (cached?.time === time && matrix.elements.every((value, i) => value === cached.matrix.elements[i])) {
    return cached.box;
  }
  const box = renderer.getBoundingBox();

  frameBounds.set(renderer, { time, matrix: matrix.clone(), box });
  if (!cached) {
    queueMicrotask(() => frameBounds.delete(renderer));
  }

  return box;
}

export function worldBoxCorners (box: math.Box3, matrix: math.Matrix4): Vector3[] {
  const result: Vector3[] = [];

  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        result.push(new Vector3(x, y, z).applyMatrix(matrix));
      }
    }
  }

  return result;
}

/** Keep the eight corners together for near-plane clipping in 2D. */
export function getItemWorldBoxes (roots: readonly VFXItem[]): Vector3[][] {
  const boxes: Vector3[][] = [];
  const visited = new Set<VFXItem>();

  function visit (item: VFXItem): void {
    if (visited.has(item)) { return; }
    visited.add(item);

    // VFXItem 的激活和显隐只控制自身组件，子节点独立参与渲染。
    if (item.isVisible && item.isActive) {
      const box = new math.Box3();
      const renderers = item.getComponents(RendererComponent)
        .filter(renderer => !renderer.isVisualizationComponent && !(renderer instanceof BillboardComponent));

      for (const renderer of renderers) {
        if (!renderer.isActiveAndEnabled || renderer instanceof ModelMeshComponent && !renderer.getVisible()) { continue; }
        box.union(localBounds(renderer));
      }
      // Empty hierarchy nodes and markers must not expand a model's bounds.
      const bounds = item.definition.content?.options?.bounding as { center?: number[], size?: number[] } | undefined;

      if (!renderers.length && bounds?.size) {
        const [cx, cy, cz] = bounds.center ?? [0, 0, 0];
        const [width, height, depth] = bounds.size;

        box.min.set(cx - width / 2, cy - height / 2, cz - depth / 2);
        box.max.set(cx + width / 2, cy + height / 2, cz + depth / 2);
      }
      if (!box.isEmpty()) {
        const points = worldBoxCorners(box, item.transform.getWorldMatrix());

        if (points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))) {
          boxes.push(points);
        }
      }
    }
    for (const child of item.children) { visit(child); }
  }

  for (const root of roots) { visit(root); }

  return boxes;
}

/** World-space geometry bounds of items and their descendants. */
export function getItemWorldBoundsCorners (roots: readonly VFXItem[]): Vector3[] {
  return getItemWorldBoxes(roots).flat();
}
