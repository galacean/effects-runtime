import type { Keyframe, ValueGetter } from '@galacean/effects';
import {
  createValueGetter, InterpolationMode, math, oldBezierKeyFramesToNew, spec,
} from '@galacean/effects';
import type { OrderReductionSolver, Point3D } from './solver';

/** 轨道剪辑引用（兼容 3.9 前旧版 asset 嵌套结构与新版直连 ID） */
export type ClipReference =
  | { id: string }
  | { start?: number, duration?: number, endBehavior?: spec.EndBehavior, asset: { id: string } };

/** Vector3 属性轨道数据 */
export type Vector3PropertyTrackData = {
  id: string,
  dataType: 'Vector3PropertyTrack',
  path: string,
  children: Array<{ id: string }>,
  clips: Array<ClipReference>,
};

/** Vector3 属性可播放资源数据 */
export type Vector3PropertyPlayableAssetData = {
  id: string,
  dataType: 'Vector3PropertyPlayableAsset',
  start: number,
  duration: number,
  endBehavior: spec.EndBehavior,
  curveData: [spec.ValueType.VECTOR3_CURVE, spec.Vector3CurveData],
};

export interface ResolvedClip {
  assetId: string,
  start: number,
  duration: number,
  endBehavior: spec.EndBehavior,
  parsedKeyframes: Keyframe[][],
  getter: ValueGetter<math.Vector3>,
  hasNonLinearSegments: boolean,
}

export interface BuiltClipSpec {
  start: number,
  duration: number,
  endBehavior: spec.EndBehavior,
  samples: Array<{ u: number, points: Point3D[] }>,
}

export interface BuiltLayerPlan {
  initialPoints: Point3D[],
  clips: BuiltClipSpec[],
}

export interface BuiltTimelinePlan {
  /** 为 true 时存在多个不同动态活跃区间签名，需启用 FFDComponent.reducedLayers 分层保留运行时状态 */
  useReducedLayers: boolean,
  layers: BuiltLayerPlan[],
}

interface TimeInterval {
  start: number,
  end: number,
}

interface ClipGroup {
  start: number,
  duration: number,
  endBehavior: spec.EndBehavior,
  entries: Array<{ cpIndex: number, clip: ResolvedClip }>,
}

export const TIME_EPSILON = 1e-6;

export function createZeroPoints (count: number): Point3D[] {
  return Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0 }));
}

export function clonePoints (points: readonly Point3D[]): Point3D[] {
  return points.map(p => ({ x: p.x, y: p.y, z: p.z }));
}

export function getClipActiveEnd (clip: ResolvedClip): number {
  return clip.endBehavior === spec.EndBehavior.destroy ? clip.start + clip.duration : Infinity;
}

/**
 * 利用张量积 Bézier 降阶算子的线性性质，按活跃区间签名与精确片段时序构建降阶时间轴方案：
 * - 单一动态签名：所有动态控制点同起同止，静态控制点在活跃区间叠加常量投影，走单层 `controlPoints.*`；
 * - 多动态签名（晚启动或局部 destroy 等）：各签名独立成层 `reducedLayers.<layerIdx>.*`，
 *   纯静态点放独立无轨常量层，确保正播、倒退与直接跳转均精确保留运行时状态。
 */
export function buildTimelinePlan (
  allClips: readonly ResolvedClip[],
  clipsByCP: Map<number, ResolvedClip[]>,
  sourceCount: number,
  staticFallback: readonly Point3D[],
  solver: OrderReductionSolver,
  maxSubdivisionDepth: number,
  nonLinearTolerance: number,
): BuiltTimelinePlan {
  if (allClips.length === 0) {
    const reduced = solver.reduce(staticFallback);

    return {
      useReducedLayers: false,
      layers: [{
        initialPoints: clonePoints(reduced),
        clips: [{
          start: 0,
          duration: 5,
          endBehavior: spec.EndBehavior.destroy,
          samples: [{ u: 0, points: reduced }, { u: 1, points: clonePoints(reduced) }],
        }],
      }],
    };
  }

  const staticIndices: number[] = [];
  const dynamicGroups = new Map<string, number[]>();

  for (let cpIndex = 0; cpIndex < sourceCount; cpIndex++) {
    const intervals = mergeIntervals(
      (clipsByCP.get(cpIndex) ?? [])
        .map(clip => ({ start: clip.start, end: getClipActiveEnd(clip) }))
        .filter(iv => isBefore(iv.start, iv.end)),
    );

    if (intervals.length === 0) {
      staticIndices.push(cpIndex);
      continue;
    }

    const sig = intervals.map(i => `${i.start || 0}:${i.end || 0}`).join(',');
    const list = dynamicGroups.get(sig);

    if (list) { list.push(cpIndex); } else { dynamicGroups.set(sig, [cpIndex]); }
  }

  if (dynamicGroups.size <= 1) {
    const dynamicIndices = dynamicGroups.values().next().value ?? [];

    return {
      useReducedLayers: false,
      layers: [buildLayerPlan(
        dynamicIndices,
        staticIndices,
        clipsByCP,
        sourceCount,
        staticFallback,
        solver,
        maxSubdivisionDepth,
        nonLinearTolerance,
      )],
    };
  }

  const layers: BuiltLayerPlan[] = [];

  if (staticIndices.some(i => staticFallback[i].x !== 0 || staticFallback[i].y !== 0 || staticFallback[i].z !== 0)) {
    const staticSource = createZeroPoints(sourceCount);

    for (const idx of staticIndices) {
      staticSource[idx] = { ...staticFallback[idx] };
    }
    layers.push({ initialPoints: solver.reduce(staticSource), clips: [] });
  }

  dynamicGroups.forEach(cpIndices => {
    layers.push(buildLayerPlan(
      cpIndices,
      [],
      clipsByCP,
      sourceCount,
      staticFallback,
      solver,
      maxSubdivisionDepth,
      nonLinearTolerance,
    ));
  });

  return { useReducedLayers: true, layers };
}

function buildLayerPlan (
  dynamicIndices: readonly number[],
  staticIndices: readonly number[],
  clipsByCP: Map<number, ResolvedClip[]>,
  sourceCount: number,
  staticFallback: readonly Point3D[],
  solver: OrderReductionSolver,
  maxSubdivisionDepth: number,
  nonLinearTolerance: number,
): BuiltLayerPlan {
  const scratchVec = new math.Vector3();
  const initialSource = createZeroPoints(sourceCount);

  for (const idx of [...dynamicIndices, ...staticIndices]) {
    initialSource[idx] = { ...staticFallback[idx] };
  }

  const clipGroups = new Map<string, ClipGroup>();
  const holdGroups = new Map<string, { start: number, duration: number, endBehavior: spec.EndBehavior, points: Point3D[] }>();
  const rawActiveIntervals: TimeInterval[] = [];

  const addHold = (start: number, duration: number, endBehavior: spec.EndBehavior, cpIndex: number, value: Point3D) => {
    if (value.x === 0 && value.y === 0 && value.z === 0) { return; }
    const key = `${start || 0}|${duration || 0}|${endBehavior}`;
    let group = holdGroups.get(key);

    if (!group) {
      group = { start, duration, endBehavior, points: createZeroPoints(sourceCount) };
      holdGroups.set(key, group);
    }
    group.points[cpIndex].x += value.x;
    group.points[cpIndex].y += value.y;
    group.points[cpIndex].z += value.z;
  };

  for (const cpIndex of dynamicIndices) {
    for (const clip of clipsByCP.get(cpIndex) ?? []) {
      const activeEnd = getClipActiveEnd(clip);

      if (!isBefore(clip.start, activeEnd)) { continue; }
      rawActiveIntervals.push({ start: clip.start, end: activeEnd });

      if (clip.duration <= TIME_EPSILON) {
        const val = clip.getter.getValue(0, scratchVec);

        addHold(clip.start, 1, spec.EndBehavior.freeze, cpIndex, { x: val.x, y: val.y, z: val.z });
        continue;
      }

      const key = `${clip.start || 0}|${clip.duration || 0}|${clip.endBehavior}`;
      let group = clipGroups.get(key);

      if (!group) {
        group = { start: clip.start, duration: clip.duration, endBehavior: clip.endBehavior, entries: [] };
        clipGroups.set(key, group);
      }
      group.entries.push({ cpIndex, clip });
    }
  }

  // 单层模式下，纯静态控制点在层活跃区间内按常量叠加
  if (staticIndices.length > 0 && rawActiveIntervals.length > 0) {
    for (const interval of mergeIntervals(rawActiveIntervals)) {
      const isInfinite = interval.end === Infinity;

      for (const cpIndex of staticIndices) {
        addHold(
          interval.start,
          isInfinite ? 1 : interval.end - interval.start,
          isInfinite ? spec.EndBehavior.freeze : spec.EndBehavior.destroy,
          cpIndex,
          staticFallback[cpIndex],
        );
      }
    }
  }

  const clips: BuiltClipSpec[] = [];

  for (const group of clipGroups.values()) {
    const sampleUs = collectNormalizedSampleTimes(group.entries, group.duration, maxSubdivisionDepth, nonLinearTolerance);
    const samples = sampleUs.map(u => {
      const sourcePoints = createZeroPoints(sourceCount);

      for (const { cpIndex, clip } of group.entries) {
        const val = clip.getter.getValue(u, scratchVec);

        sourcePoints[cpIndex].x += val.x;
        sourcePoints[cpIndex].y += val.y;
        sourcePoints[cpIndex].z += val.z;
      }

      return { u, points: solver.reduce(sourcePoints) };
    });

    clips.push({ start: group.start, duration: group.duration, endBehavior: group.endBehavior, samples });
  }

  for (const hold of holdGroups.values()) {
    const reduced = solver.reduce(hold.points);

    clips.push({
      start: hold.start,
      duration: hold.duration,
      endBehavior: hold.endBehavior,
      samples: [{ u: 0, points: reduced }, { u: 1, points: clonePoints(reduced) }],
    });
  }

  clips.sort((a, b) => a.start - b.start || a.duration - b.duration || a.endBehavior - b.endBehavior);

  return { initialPoints: solver.reduce(initialSource), clips };
}

function isBefore (a: number, b: number): boolean {
  if (a === Infinity) { return false; }
  if (b === Infinity) { return true; }

  return a < b - TIME_EPSILON;
}

function mergeIntervals (intervals: readonly TimeInterval[]): TimeInterval[] {
  if (intervals.length === 0) { return []; }
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: TimeInterval[] = [{ ...sorted[0] }];

  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];

    if (prev.end === Infinity) { break; }
    if (!isBefore(prev.end, curr.start)) {
      if (curr.end === Infinity || curr.end > prev.end) { prev.end = curr.end; }
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

function collectNormalizedSampleTimes (
  entries: ReadonlyArray<{ cpIndex: number, clip: ResolvedClip }>,
  duration: number,
  maxDepth: number,
  tolerance: number,
): number[] {
  const rawUs: number[] = [0, 1];
  const nonLinearClips: ResolvedClip[] = [];
  const seenAssets = new Set<string>();

  for (const { clip } of entries) {
    if (seenAssets.has(clip.assetId)) { continue; }
    seenAssets.add(clip.assetId);
    if (clip.hasNonLinearSegments) { nonLinearClips.push(clip); }

    for (const keyframes of clip.parsedKeyframes) {
      for (let ki = 0; ki < keyframes.length; ki++) {
        const u = Math.max(0, Math.min(1, keyframes[ki].time));

        if (u > TIME_EPSILON && u < 1 - TIME_EPSILON) { rawUs.push(u); }
        if (keyframes[ki].interpolationMode === InterpolationMode.Constant && ki + 1 < keyframes.length) {
          const nextU = Math.min(1, keyframes[ki + 1].time);
          const span = nextU - u;

          if (span > TIME_EPSILON * 4) {
            rawUs.push(nextU - Math.min(Math.max(1e-4, (TIME_EPSILON * 2) / Math.max(duration, 1)), span * 0.25));
          }
        }
      }
    }
  }

  const baseUs = deduplicateSortedTimes(rawUs);

  if (nonLinearClips.length === 0 || maxDepth <= 0) { return baseUs; }

  const expanded: number[] = [];
  const startVec = new math.Vector3();
  const sampleVec = new math.Vector3();
  const endVec = new math.Vector3();

  const subdivide = (u0: number, u1: number, depth: number) => {
    if (depth >= maxDepth || u1 - u0 <= TIME_EPSILON * 2) { return; }
    let maxDev = 0;

    for (const clip of nonLinearClips) {
      const p0 = clip.getter.getValue(u0, startVec);
      const p1 = clip.getter.getValue(u1, endVec);

      for (let q = 1; q <= 3; q++) {
        const r = q * 0.25;
        const p = clip.getter.getValue(u0 + (u1 - u0) * r, sampleVec);
        const dev = Math.hypot(
          p.x - (p0.x + (p1.x - p0.x) * r),
          p.y - (p0.y + (p1.y - p0.y) * r),
          p.z - (p0.z + (p1.z - p0.z) * r),
        );

        if (dev > maxDev) { maxDev = dev; }
      }
      if (maxDev > tolerance) { break; }
    }

    if (maxDev > tolerance) {
      const uMid = (u0 + u1) * 0.5;

      subdivide(u0, uMid, depth + 1);
      expanded.push(uMid);
      subdivide(uMid, u1, depth + 1);
    }
  };

  for (let i = 0; i < baseUs.length; i++) {
    expanded.push(baseUs[i]);
    if (i + 1 < baseUs.length) { subdivide(baseUs[i], baseUs[i + 1], 0); }
  }

  return deduplicateSortedTimes(expanded);
}

/** 仅返回已不被任何存活轨道引用的待删除旧轨道与旧资源 ID */
export function computeSafeRemovals (
  allRecords: readonly Record<string, unknown>[],
  candidateTrackIds: Set<string>,
  candidateAssetIds: Set<string>,
): { deletableTrackIds: Set<string>, deletableAssetIds: Set<string> } {
  const referencedTrackIds = new Set<string>();

  for (const obj of allRecords) {
    if (typeof obj.id === 'string' && candidateTrackIds.has(obj.id)) { continue; }
    for (const list of [obj.children, obj.tracks]) {
      if (!Array.isArray(list)) { continue; }
      for (const ref of list) {
        const id = (ref as { id?: unknown } | null)?.id;

        if (typeof id === 'string') { referencedTrackIds.add(id); }
      }
    }
  }

  const deletableTrackIds = new Set(Array.from(candidateTrackIds).filter(id => !referencedTrackIds.has(id)));
  const referencedAssetIds = new Set<string>();

  for (const obj of allRecords) {
    if ((typeof obj.id === 'string' && deletableTrackIds.has(obj.id)) || !Array.isArray(obj.clips)) { continue; }
    for (const clip of obj.clips) {
      const rec = clip as { id?: unknown, asset?: { id?: unknown } } | null;
      const assetId = typeof rec?.id === 'string' ? rec.id : rec?.asset?.id;

      if (typeof assetId === 'string') { referencedAssetIds.add(assetId); }
    }
  }

  const deletableAssetIds = new Set(Array.from(candidateAssetIds).filter(id => !referencedAssetIds.has(id)));

  return { deletableTrackIds, deletableAssetIds };
}

/** 判断场景版本是否早于 3.9（会触发 migrateTimelineClips 的旧版轨道剪辑格式） */
export function isLegacyClipSceneVersion (version: unknown): boolean {
  if (typeof version !== 'string') { return false; }
  if (/^\d+\.\d+\.\d+/.test(version)) { return true; }
  const match = /^(\d+)\.(\d+)$/.exec(version);

  return match !== null && (Number(match[1]) < 3 || (Number(match[1]) === 3 && Number(match[2]) < 9));
}

function parseCurveChannelKeyframes (channel: unknown): Keyframe[] {
  if (!Array.isArray(channel) || channel.length < 2) {
    return [];
  }
  const [valueType, valueData] = channel;

  if (valueType === spec.ValueType.LINE && Array.isArray(valueData)) {
    const lineKeyframes: spec.LineKeyframeValue[] = valueData.map(
      pair => [spec.BezierKeyframeType.LINE, pair as [number, number]],
    );

    return oldBezierKeyFramesToNew(lineKeyframes);
  }
  if (valueType === spec.ValueType.BEZIER_CURVE && Array.isArray(valueData)) {
    return oldBezierKeyFramesToNew(valueData as spec.BezierKeyframeValue[]);
  }

  return [];
}

export function resolveClip (
  clipRef: ClipReference,
  allObjects: Map<string, Record<string, unknown>>,
): ResolvedClip | undefined {
  const assetId = 'id' in clipRef ? clipRef.id : clipRef.asset?.id;
  const raw = assetId ? allObjects.get(assetId) as unknown as Partial<Vector3PropertyPlayableAssetData> | undefined : undefined;

  if (!assetId || !raw || raw.dataType !== spec.DataType.Vector3PropertyPlayableAsset || !raw.curveData) {
    return undefined;
  }

  const legacy = 'asset' in clipRef ? clipRef : undefined;
  const parsedKeyframes = raw.curveData[1].map(c => parseCurveChannelKeyframes(c));

  return {
    assetId,
    start: raw.start ?? legacy?.start ?? 0,
    duration: raw.duration ?? legacy?.duration ?? 0,
    endBehavior: raw.endBehavior ?? legacy?.endBehavior ?? spec.EndBehavior.destroy,
    parsedKeyframes,
    getter: createValueGetter(raw.curveData) as ValueGetter<math.Vector3>,
    hasNonLinearSegments: parsedKeyframes.some(kfs => kfs.slice(0, -1).some(kf => kf.interpolationMode === InterpolationMode.Cubic)),
  };
}

function deduplicateSortedTimes (times: readonly number[]): number[] {
  if (times.length === 0) { return []; }
  const sorted = [...times].sort((a, b) => a - b);
  const result = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - result[result.length - 1] > TIME_EPSILON) { result.push(sorted[i]); }
  }

  return result;
}
