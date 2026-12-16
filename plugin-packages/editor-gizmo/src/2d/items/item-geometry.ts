import { math, FrameComponent, ParticleSystem, RendererComponent, ShapeComponent, spec, type VFXItem } from '@galacean/effects';
import { Box2 } from '@galacean/effects-math/es/extension/index';
import type { Matrix3 } from '../../math';
import { Euler, EulerOrder, Matrix4, Quaternion, Vector2, Vector3, boxTransformFromCorners, getBoxTransformFromBox, getTransformedBox, hasBoxArea } from '../../math';
import { projectPoint, worldSizeToViewSize } from '../viewport/coordinates';
import { getItemWorldBoxes, isModel, worldBoxCorners } from '../../items/item-bounds';
import { isFramePlayerItem } from './item-predicates';
import { getCustomItemGeometry, type GizmoItemGeometry } from './custom-item-geometry';

/** 单位缩放下，发射器选框需在角点之间留出拖动区域（CSS 像素）。 */
const MIN_EMITTER_SIZE = 32;

// 首次 onStart 前还没有 renderer，此时也可以编辑发射器。
function getActiveEmitter (item: VFXItem): ParticleSystem | undefined {
  const system = item.getComponent(ParticleSystem);

  return system?.isActiveAndEnabled && system.renderer?.isActiveAndEnabled !== false ? system : undefined;
}

/** 保留时间轴原始选区，手柄、命中和变换只使用能投影出编辑几何的元素。 */
export function getSelectionGeometry (items: readonly VFXItem[], containerSize: Vector2) {
  const targets: { item: VFXItem, transform: Matrix3 }[] = [];

  for (const item of items) {
    const transform = getItemSelectionTransform(item, containerSize);

    if (transform) { targets.push({ item, transform }); }
  }

  return targets;
}

/**
 * 获取元素可见内容的视图 Box2。
 * @param item 播放器元素
 * @param containerSize 视图大小
 * @returns 视图坐标系中的轴对齐包围盒
 */
export function getItemViewBox (item: VFXItem, containerSize: Vector2): Box2 {
  const transform = getItemViewTransform(item, containerSize);

  return transform ? getTransformedBox(transform) : new Box2();
}

export function getSelectionBox (items: VFXItem[], containerSize: Vector2): Box2 {
  return getSelectionBounds(getSelectionGeometry(items, containerSize));
}

export function getSelectionBounds (targets: readonly { transform: Matrix3 }[]): Box2 {
  const box = new Box2();

  for (const { transform } of targets) { box.union(getTransformedBox(transform)); }

  return box;
}

/** 选区手柄、拖动命中和吸附共用同一份可编辑几何。 */
export function getItemSelectionTransform (item: VFXItem, containerSize: Vector2): Matrix3 | undefined {
  return projectItem(item, containerSize, 'selection');
}

/**
 * 获取归一化 Box2 到元素可见内容的视图变换，供悬停和框选使用。
 * @param item 播放器元素
 * @param containerSize 视图大小
 * @returns 有效变换；元素不可见或没有有效矩形时返回 undefined
 */
export function getItemViewTransform (item: VFXItem, containerSize: Vector2, includeChildren = true): Matrix3 | undefined {
  return projectItem(item, containerSize, 'content', includeChildren);
}

function projectItem (
  item: VFXItem, containerSize: Vector2, purpose: 'content' | 'selection', includeChildren = true,
): Matrix3 | undefined {
  if (!item.isVisible || item.isActive === false) {
    // A disabled model root may still have independently rendered descendants.
    return isModel(item) && includeChildren && item.children?.length
      ? projectBoxes(item, containerSize, getItemWorldBoxes([item])) : undefined;
  }
  const customGeometry = getCustomItemGeometry(item)
    ?? (purpose === 'selection' && item.type === spec.ItemType.particle ? getEmitterGeometry(item, containerSize) : undefined);

  if (!customGeometry && isModel(item)) {
    return projectBoxes(item, containerSize, getItemWorldBoxes([item]));
  }

  const hasFrameComponent = item.type === spec.ItemType.null && !!item.getComponent(FrameComponent);
  let viewTransform: Matrix3 | undefined;

  if (!customGeometry && item.type === spec.ItemType.particle) {
    if (purpose === 'content') { viewTransform = projectParticles(item, containerSize); }
  } else if (!customGeometry && (item.type === spec.ItemType.spine || item.type === spec.ItemType.effect)) {
    const renderer = item.getComponent(RendererComponent);
    const bounds = renderer?.isActiveAndEnabled && renderer.getBoundingBox();

    if (bounds && !bounds.isEmpty()) {
      viewTransform = projectBoxes(item, containerSize, [worldBoxCorners(bounds, item.transform.getWorldMatrix())]);
    }
  } else if (customGeometry || supportsRect(item) || hasFrameComponent) {
    const { transform } = item;

    transform.updateLocalMatrix();
    const pathBounds = !customGeometry && item.type === spec.ItemType.shape
      ? item.getComponent(ShapeComponent)?.getBoundingBox()
      : undefined;
    const hasLocalBounds = customGeometry
      || (pathBounds ? !pathBounds.isEmpty() : transform.size.x !== 0 && transform.size.y !== 0);

    if (hasLocalBounds) {
      const left = customGeometry?.min[0] ?? pathBounds?.min.x ?? -transform.size.x / 2;
      const right = customGeometry?.max[0] ?? pathBounds?.max.x ?? transform.size.x / 2;
      const top = customGeometry?.max[1] ?? pathBounds?.max.y ?? transform.size.y / 2;
      const bottom = customGeometry?.min[1] ?? pathBounds?.min.y ?? -transform.size.y / 2;
      const itemWorldMatrix = transform.getWorldMatrix();
      const project = (x: number, y: number) =>
        projectPoint(new Vector3(x, y, 0).applyMatrix(itemWorldMatrix), item, containerSize);

      const points = [project(left, top), project(right, top), project(right, bottom), project(left, bottom)];

      viewTransform = boxTransformFromCorners(points);
      // 侧对相机的平面仍需保留轴手柄，允许从 90° 继续旋转。悬停和框选只使用有面积的投影。
      if (purpose === 'selection' && !viewTransform) {
        const [a, b, c, d] = points;
        const area = (p: Vector2) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

        if (Math.abs(area(c)) < 1e-8 && Math.abs(area(d)) < 1e-8) {
          viewTransform = boxTransformFromCorners([a, b, b, a]);
        }
      } else if (purpose === 'content' && viewTransform && left !== right && top !== bottom && !hasBoxArea(viewTransform)) {
        viewTransform = undefined;
      }
    }
  } else if (item.type !== spec.ItemType.null && item.type !== spec.ItemType.composition && item.type !== spec.ItemType.node) {
    return;
  }

  if (!includeChildren || (customGeometry ? !customGeometry.includeChildren : hasFrameComponent)) {
    return viewTransform;
  }

  const box = viewTransform ? getTransformedBox(viewTransform) : new Box2();
  let hasChildBox = false;

  for (const child of item.children ?? []) {
    const childTransform = projectItem(child, containerSize, purpose);

    if (childTransform) {
      box.union(getTransformedBox(childTransform));
      hasChildBox = true;
    }
  }

  return hasChildBox ? getBoxTransformFromBox(box) : viewTransform;
}

/** 发射器变换作用于局部发射范围，已经发出的世界空间粒子可能仍在原处。 */
function getEmitterGeometry (item: VFXItem, size: Vector2): GizmoItemGeometry | undefined {
  const system = getActiveEmitter(item);
  const camera = item.composition?.camera;

  if (!camera || !system) { return; }
  const world = item.transform.getWorldMatrix();
  const projection = camera.getProjectionMatrix();
  const origin = new math.Vector4(0, 0, 0, 1).applyMatrix(world).applyMatrix(camera.getViewMatrix()).applyMatrix(projection);

  if (origin.w <= 0 || origin.z < -origin.w) { return; }
  const shape = system.props?.shape;
  const diameter = shape && 'radius' in shape ? Math.abs(shape.radius) * 2 : 0;
  // 点、线发射器没有完整的二维面积，用元素自身尺寸补齐缺失的轴。
  const width = shape && 'width' in shape ? Math.abs(shape.width) : diameter;
  const height = shape && 'height' in shape ? Math.abs(shape.height) : diameter;
  // 按父空间换算像素下限，保留发射器自身的缩放，让拖动时对角点保持固定。
  const parentScale = item.transform.parentTransform?.getWorldMatrix().getScale(new Vector3());
  const minHalfWidth = MIN_EMITTER_SIZE * origin.w / Math.abs(projection.elements[0] * size.x * (parentScale?.x ?? 1));
  const minHalfHeight = MIN_EMITTER_SIZE * origin.w / Math.abs(projection.elements[5] * size.y * (parentScale?.y ?? 1));

  if (!Number.isFinite(minHalfWidth) || !Number.isFinite(minHalfHeight)) { return; }
  const halfWidth = Math.max((width || Math.abs(item.transform.size.x) || 1) / 2, minHalfWidth);
  const halfHeight = Math.max((height || Math.abs(item.transform.size.y) || 1) / 2, minHalfHeight);

  return { min: [-halfWidth, -halfHeight], max: [halfWidth, halfHeight], includeChildren: true };
}

/** 粒子默认已在世界空间中，跟随父节点时才应用发射器变换。 */
function projectParticles (item: VFXItem, size: Vector2): Matrix3 | undefined {
  const system = getActiveEmitter(item);
  const camera = item.composition?.camera;

  if (!camera || !system?.renderer || !system.particleCount) { return; }
  const view = camera.getViewMatrix().clone();
  const projection = camera.getProjectionMatrix();
  const box = new Box2();

  const point = new Vector3();
  const clip = new math.Vector4();

  if (system.options.particleFollowParent) { view.multiply(item.transform.getWorldMatrix()); }
  for (const { center, size: extent } of system.getParticleBoxes()) {
    point.copyFrom(center).applyMatrix(view);

    for (const sign of [-0.5, 0.5]) {
      clip.set(point.x + sign * extent.x, point.y + sign * extent.y, point.z, 1).applyMatrix(projection);
      if (clip.z >= -clip.w) { includeProjectedPoint(box, clip, size); }
    }
  }

  return getBoxTransformFromBox(box);
}

function includeProjectedPoint (box: Box2, p: math.Vector4, size: Vector2): void {
  if (p.w <= 0) { return; }
  const x = (1 + p.x / p.w) * size.x / 2, y = (1 - p.y / p.w) * size.y / 2;

  if (Number.isFinite(x) && Number.isFinite(y)) { box.expandByPoint(new Vector2(x, y)); }
}

/** Clip the twelve box edges against z = -w before dividing by w. */
function projectBoxes (item: VFXItem, size: Vector2, boxes: Vector3[][]): Matrix3 | undefined {
  const camera = item.composition?.camera;

  if (!camera) { return; }
  const vp = camera.getProjectionMatrix().clone().multiply(camera.getViewMatrix());
  const box = new Box2();

  for (const corners of boxes) {
    const points = corners.map(p => new math.Vector4(p.x, p.y, p.z, 1).applyMatrix(vp));

    points.forEach((p, i) => {
      const d = p.z + p.w;

      if (d >= 0) { includeProjectedPoint(box, p, size); }
      // Adjacent corners differ in exactly one min/max bit.
      for (const bit of [1, 2, 4]) {
        if (i & bit) { continue; }
        const q = points[i | bit], e = q.z + q.w;

        if ((d < 0) !== (e < 0)) { includeProjectedPoint(box, p.clone().lerp(q, d / (d - e)), size); }
      }
    });
  }

  return getBoxTransformFromBox(box);
}

/** @returns 元素类型是否提供矩形编辑几何。 */
function supportsRect (item: VFXItem): boolean {
  return item.type === spec.ItemType.sprite
    || item.type === spec.ItemType.plugin
    || item.type === spec.ItemType.video
    || item.type === spec.ItemType.richtext
    || item.type === spec.ItemType.text
    || item.type === spec.ItemType.interact
    || item.type === spec.ItemType.shape;
}

/**
 * 获取播放器元素在视图中的锚点坐标。
 * @param item 播放器元素
 * @param containerSize 视图容器大小
 * @returns 视图锚点坐标
 */
export function getItemViewAnchor (item: VFXItem, containerSize: Vector2): Vector2 {
  const anchor = item.transform.anchor ?? item.transform.position;

  const worldAnchor = new Vector3().copyFrom(anchor).applyMatrix(new Matrix4().copyFrom(item.transform.getWorldMatrix()));
  const viewAnchor = projectPoint(worldAnchor, item, containerSize).multiply(100).round().divide(100);

  return viewAnchor;
}

/**
 * 获取元素的变换矩阵和父级变换矩阵。
 * @param item 播放器元素
 * @returns 元素的变换矩阵和父级变换矩阵
 */
export function getItemTransform (item: VFXItem): { matrix: Matrix4, parentMatrix: Matrix4 } {
  const transform = {
    matrix: new Matrix4(),
    parentMatrix: new Matrix4(),
  };

  if (item.transform !== undefined) {
    item.transform.updateLocalMatrix();
    transform.matrix.copyFrom(item.transform.getWorldMatrix());
    transform.parentMatrix.copyFrom(item.transform.parentTransform?.getWorldMatrix() ?? new Matrix4());
  }

  return transform;
}

/** 元素的世界分解变换。 */
export type DecomposedItemTransform = {
  /** 元素的世界矩阵。 */
  matrix: Matrix4,
  /** 父元素的世界矩阵。 */
  parentMatrix: Matrix4,
  /** 元素的世界位置。 */
  position: Vector3,
  /** 元素的世界旋转。 */
  rotation: Euler,
  /** 元素的世界缩放。 */
  scale: Vector3,
};

/**
 * 获取元素的世界变换。
 * @param item 播放器元素
 * @returns 分解后的世界变换
 */
export function decomposeItemTransform (item: VFXItem): DecomposedItemTransform {
  const { matrix, parentMatrix } = getItemTransform(item);
  const position = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3();

  item.transform.assignWorldTRS(position, quaternion, scale);

  return {
    matrix,
    parentMatrix,
    position,
    rotation: new Euler(0, 0, 0, EulerOrder.XYZ).setFromQuaternion(quaternion),
    scale,
  };
}

/**
 * 获取播放器元素在视图中的尺寸。
 * @param item 播放器元素
 * @param containerSize 视图容器大小
 * @returns 视图尺寸
 */
export function getItemViewSize (item: VFXItem, containerSize: Vector2): Vector2 {
  if (isFramePlayerItem(item)) {
    return worldSizeToViewSize(getItemWorldSize(item), containerSize, item);
  } else {
    return getItemViewBox(item, containerSize).getSize();
  }
}

/**
 * 获取元素在所属合成坐标系中的实际世界尺寸。
 *
 * `transform.size` 是元素本地尺寸；这里叠加元素到合成根之间的缩放，
 * 但排除合成本身的世界变换，与 Frame 尺寸写回使用的坐标系保持一致。
 * @param item 播放器元素
 * @returns 元素在所属合成坐标系中的尺寸
 */
export function getItemWorldSize (item: VFXItem): Vector2 {
  const { transform, composition } = item;

  transform.updateLocalMatrix();

  const compositionWorldInverse = new Matrix4()
    .copyFrom(composition?.transform.getWorldMatrix() ?? new Matrix4())
    .invert();
  const itemToComposition = compositionWorldInverse.multiply(transform.getWorldMatrix());
  const worldScale = new Vector3();

  itemToComposition.decompose(new Vector3(), new Quaternion(), worldScale);

  return new Vector2(
    Math.abs(transform.size.x * worldScale.x),
    Math.abs(transform.size.y * worldScale.y),
  );
}
