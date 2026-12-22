import type { GizmoDataChange } from '../gizmo-action';
import {
  CompositionComponent,
  TransformPlayableAsset,
  TransformTrack,
  spec,
  type TrackAsset,
  type VFXItem,
} from '@galacean/effects';
import { Matrix4, Vector3 } from '../../math';
import { cloneConfigValue } from '../../configs/config-definition';

export type MotionPathTarget = {
  item: VFXItem,
  composition: CompositionComponent,
  clip: TransformPlayableAsset,
  path: spec.BezierCurvePathValue,
};

/** 通过统一资产入口更新路径，并让已编译的时间线在下一次采样读取新数据。 */
export function setMotionPath (
  { clip, composition }: Pick<MotionPathTarget, 'clip' | 'composition'>,
  path: spec.BezierCurvePathValue,
): void {
  const data = cloneConfigValue(clip.transformAnimationData);

  data.positionOverLifetime = {
    ...data.positionOverLifetime,
    path: [spec.ValueType.BEZIER_CURVE_PATH, cloneConfigValue(path)],
  };
  clip.setData(data);
  composition.timelineAsset?.markAsChanged();
}

function findTransformClips (item: VFXItem): Pick<MotionPathTarget, 'composition' | 'clip'>[] {
  const results: Pick<MotionPathTarget, 'composition' | 'clip'>[] = [];

  for (let ancestor: VFXItem | undefined = item; ancestor; ancestor = ancestor.parent) {
    const composition = ancestor.getComponent(CompositionComponent);

    if (!composition?.timelineAsset) {
      continue;
    }
    for (const track of composition.timelineAsset.flattenedTracks) {
      if (!(track instanceof TransformTrack)) {
        continue;
      }
      let target: object | undefined;

      for (let cursor: TrackAsset | undefined = track; cursor && !target; cursor = cursor.parent) {
        target = composition.getBinding(cursor);
      }
      if (target !== item) {
        continue;
      }
      for (const clip of track.getClips()) {
        if (clip instanceof TransformPlayableAsset) {
          results.push({ composition, clip });
        }
      }
    }
  }

  return results;
}

/** 按现有轨道绑定查找路径，不使用当前播放姿态推算动画基准。 */
export function findMotionPaths (item: VFXItem): MotionPathTarget[] {
  return findTransformClips(item).flatMap(target => {
    const path = target.clip.transformAnimationData.positionOverLifetime?.path;

    if (path?.[0] !== spec.ValueType.BEZIER_CURVE_PATH) {
      return [];
    }
    const data = path[1];
    const count = data[1].length;

    return count > 0 && data[0].length === count && (count === 1 || data[2].length === (count - 1) * 2)
      ? [{ ...target, item, path: data }] : [];
  });
}

/** 换父级前转换全部片段的位置坐标，包括非当前片段、单点和旧版路径。 */
export function rebaseMotionPaths (item: VFXItem, matrix: Matrix4): void {
  const point = new Vector3();
  const rebased = new Set<TransformPlayableAsset>();

  for (const { clip, composition } of findTransformClips(item)) {
    if (rebased.has(clip)) {
      composition.timelineAsset?.markAsChanged();

      continue;
    }
    const data = cloneConfigValue(clip.transformAnimationData);
    const path = data.positionOverLifetime?.path;

    if (!path) {
      continue;
    }
    const points = path[0] === spec.ValueType.CONSTANT_VEC3 ? [path[1]]
      : path[0] === spec.ValueType.LINEAR_PATH ? path[1][1] : [...path[1][1], ...path[1][2]];

    for (const value of points) {
      point.set(value[0], value[1], value[2]).applyMatrix(matrix);
      value[0] = point.x; value[1] = point.y; value[2] = point.z;
    }
    clip.setData(data); rebased.add(clip); composition.timelineAsset?.markAsChanged();
  }
}

export type MotionPathSnapshot = {
  item: VFXItem,
  parentMatrix: Matrix4,
  position: Vector3,
  paths: Pick<MotionPathTarget, 'clip' | 'composition' | 'path'>[],
};

/** 平移会话保存路径及其父坐标系；动画自身播放不触发路径改写。 */
export function captureMotionPaths (item: VFXItem): MotionPathSnapshot {
  return {
    item,
    parentMatrix: item.transform.getParentMatrix()?.clone() ?? new Matrix4(),
    position: item.transform.position.clone(),
    paths: findMotionPaths(item).map(({ clip, composition, path }) => ({ clip, composition, path: cloneConfigValue(path) })),
  };
}

/** 将元素的整体位移同步到全部路径和控制柄，兼容移动中的父级切换。 */
export function updateMotionPathTranslation (snapshot: MotionPathSnapshot): void {
  if (!snapshot.paths.length) {
    return;
  }
  const { item, parentMatrix, position } = snapshot;
  const parent = item.transform.getParentMatrix() ?? new Matrix4();

  if (Math.abs(parent.determinant()) < 1e-10) {
    return;
  }
  const translation = item.transform.position.clone().applyMatrix(parent)
    .subtract(position.clone().applyMatrix(parentMatrix));
  const matrix = parent.clone().invert().multiply(new Matrix4().setPosition(translation)).multiply(parentMatrix);
  const point = new Vector3();

  for (const target of snapshot.paths) {
    const original = target.path;
    // 时间关键帧保留独立副本；坐标直接生成，避免先深拷贝再逐点替换。
    const path: spec.BezierCurvePathValue = [cloneConfigValue(original[0]), [], []];

    for (const channel of [1, 2] as const) {
      for (const value of original[channel]) {
        point.set(value[0], value[1], value[2]).applyMatrix(matrix);
        path[channel].push([point.x, point.y, point.z]);
      }
    }
    setMotionPath(target, path);
  }
}

/** 和元素变换一起回滚，下一次时间线采样也读取原始路径。 */
export function restoreMotionPaths (snapshot: MotionPathSnapshot): void {
  for (const target of snapshot.paths) {
    setMotionPath(target, target.path);
  }
}

/** Full authored clip data for consumers that save only the commit event. */
export function motionPathChange (target: MotionPathTarget, original: spec.BezierCurvePathValue): Extract<GizmoDataChange, { kind: 'clip' }> {
  const after = cloneConfigValue(target.clip.transformAnimationData);
  const before = cloneConfigValue(after);
  const track = target.composition.timelineAsset?.flattenedTracks.find(track => track.getClips().includes(target.clip));

  before.positionOverLifetime = { ...before.positionOverLifetime, path: [spec.ValueType.BEZIER_CURVE_PATH, cloneConfigValue(original)] };

  return { kind: 'clip', itemId: target.item.getInstanceId(), targetId: target.item.getInstanceId(), propertyPaths: ['transform.position'],
    clipId: target.clip.getInstanceId(), compositionId: target.composition.getInstanceId(), trackId: track?.getInstanceId() ?? '',
    time: target.composition.getTime(), normalizedTime: (target.composition.getTime() - target.clip.start) / target.clip.duration,
    before: before as unknown as Extract<GizmoDataChange, { kind: 'clip' }>['before'],
    after: after as unknown as Extract<GizmoDataChange, { kind: 'clip' }>['after'] };
}
