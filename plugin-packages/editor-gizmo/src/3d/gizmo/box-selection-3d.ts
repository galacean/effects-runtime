import { math, MouseButton, RendererComponent, type VFXItem, type InputEventMouseButton, type InputEventMouseMotion } from '@galacean/effects';
import type { Point2 } from '../../math/types';
import type { Editor3D } from '../editor-3d';

interface MarqueeRect {
  readonly left: number,
  readonly top: number,
  readonly right: number,
  readonly bottom: number,
}

function rectBetween (start: Point2, end: Point2): MarqueeRect {
  return {
    left: Math.min(start.x, end.x), top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x), bottom: Math.max(start.y, end.y),
  };
}

/** Selects projected item bounds inside a viewport drag rectangle. */
export class BoxSelection3D {
  constructor (private readonly viewport: Editor3D) {}
  private start?: math.Vector2;
  private rect?: MarqueeRect;

  get marqueeRect (): MarqueeRect | undefined { return this.rect; }

  onMouseDown (event: InputEventMouseButton): void {
    if (event.buttonIndex !== MouseButton.Left) { return; }
    this.start = event.position.clone();
    this.rect = undefined;
    event.accept();
  }

  onMouseDrag (event: InputEventMouseMotion): void {
    if (!this.start) { return; }
    this.rect = rectBetween(this.start, event.position);
    event.accept();
  }

  onMouseUp (event: InputEventMouseButton): void {
    if (!this.start) { return; }
    if (!event.isCanceled()) {
      if (!this.rect) {
        this.viewport.transformGizmo.pick(event);
      } else {
        const subtractive = event.ctrlPressed || event.metaPressed;
        const additive = event.shiftPressed || subtractive;
        const hits = this.itemsInRect(rectBetween(this.start, event.position));
        const result = new Set<VFXItem>(additive ? this.viewport.selectedItems : []);
        const active = additive ? this.viewport.transformGizmo.activeItem : undefined;

        for (const item of hits) {
          if (subtractive) { result.delete(item); } else { result.add(item); }
        }
        this.viewport.select(Array.from(result), active);
      }
    }
    this.cancel();
    event.accept();
  }

  private itemsInRect (rect: MarqueeRect): VFXItem[] {
    const composition = this.viewport.composition;

    if (!composition) { return []; }
    const candidates = new Set(this.viewport.getSelectionCandidates());
    const hits = new Set<VFXItem>();

    for (const item of composition.items) {
      let candidate: VFXItem | undefined = item;

      // Resolve geometry to its nearest selectable ancestor, matching pointer picking.
      while (candidate && !candidates.has(candidate)) {
        if (!candidate.isActive || !candidate.isVisible) {
          candidate = undefined;

          break;
        }
        candidate = candidate.parent;
      }
      if (!candidate || hits.has(candidate)) { continue; }
      if (item.getComponents(RendererComponent).some(renderer => renderer.enabled && this.intersectsRect(renderer, rect))) {
        hits.add(candidate);
      }
    }

    return Array.from(hits);
  }

  private intersectsRect (renderer: RendererComponent, rect: MarqueeRect): boolean {
    const bounds = renderer.getBoundingBox();

    if (bounds.isEmpty()) { return false; }
    const matrix = renderer.transform.getWorldMatrix();
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;

    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          const point = this.viewport.project(new math.Vector3(x, y, z).applyMatrix(matrix));

          if (!point) { continue; }
          left = Math.min(left, point.x);
          top = Math.min(top, point.y);
          right = Math.max(right, point.x);
          bottom = Math.max(bottom, point.y);
        }
      }
    }

    return left <= rect.right && right >= rect.left && top <= rect.bottom && bottom >= rect.top;
  }

  cancel (): void {
    this.start = undefined;
    this.rect = undefined;
  }
}
