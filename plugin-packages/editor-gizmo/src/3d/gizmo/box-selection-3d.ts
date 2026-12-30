import { BillboardComponent, math, MouseButton, RendererComponent, type VFXItem, type InputEventMouseButton, type InputEventMouseMotion } from '@galacean/effects';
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

/** Selects item bounds intersecting the clipped viewport drag frustum. */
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
    const size = this.viewport.viewportSize;

    if (!composition || size.x <= 0 || size.y <= 0) { return []; }
    const left = 2 * Math.max(0, rect.left) / size.x - 1;
    const right = 2 * Math.min(size.x, rect.right) / size.x - 1;
    const top = 1 - 2 * Math.max(0, rect.top) / size.y;
    const bottom = 1 - 2 * Math.min(size.y, rect.bottom) / size.y;

    if (left > right || bottom > top) { return []; }
    const { x, y, z, w } = composition.editorTransform;
    // Keep homogeneous coordinates so the near/far planes reject geometry behind the camera.
    const planes = [
      new math.Vector4(x, 0, 0, z - left),
      new math.Vector4(-x, 0, 0, right - z),
      new math.Vector4(0, y, 0, w - bottom),
      new math.Vector4(0, -y, 0, top - w),
      new math.Vector4(0, 0, 1, 1),
      new math.Vector4(0, 0, -1, 1),
    ];
    const viewProjection = composition.camera.getViewProjectionMatrix();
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
      const geometryHit = item.getComponents(RendererComponent).some(renderer => renderer.enabled && !renderer.forceRenderingOff && !renderer.isVisualizationComponent
        && this.intersectsFrustum(renderer.getBoundingBox(), renderer.transform.getWorldMatrix(), viewProjection, planes));
      const iconHit = item.getComponents(BillboardComponent).some(component => component.enabled
        && this.intersectsFrustum(component.bounds, component.worldMatrix, viewProjection, planes));

      if (geometryHit || iconHit) {
        hits.add(candidate);
      }
    }

    return Array.from(hits);
  }

  private intersectsFrustum (bounds: math.Box3, worldMatrix: math.Matrix4, viewProjection: math.Matrix4, planes: readonly math.Vector4[]): boolean {
    if (bounds.isEmpty()) { return false; }
    const matrix = new math.Matrix4().multiplyMatrices(viewProjection, worldMatrix);
    const corners: math.Vector4[] = [];

    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          corners.push(new math.Vector4(x, y, z, 1).applyMatrix(matrix));
        }
      }
    }

    return planes.every(plane => corners.some(point => plane.dot(point) >= 0));
  }

  cancel (): void {
    this.start = undefined;
    this.rect = undefined;
  }
}
