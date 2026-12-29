import { generateGUID, spec } from '@galacean/effects';
import type { Point3D } from './solver';
import { createOrderReductionSolver } from './solver';
import {
  MAX_BLOCK_NUM, MIN_BLOCK_NUM, MIN_VERTEX_UNIFORMS, REDUCTION_TIERS, resolveShaderConfig,
} from './tier';
import type {
  BuiltLayerPlan, BuiltTimelinePlan, ClipReference, ResolvedClip,
  Vector3PropertyPlayableAssetData, Vector3PropertyTrackData,
} from './timeline';
import {
  buildTimelinePlan, clonePoints, computeSafeRemovals, createZeroPoints,
  getClipActiveEnd, isLegacyClipSceneVersion, resolveClip,
} from './timeline';

/** 附带多层状态初值的 FFD 组件数据（仅在存在多动态区间签名时写入） */
export type FFDComponentDataWithLayers = spec.FFDComponentData & {
  reducedLayers?: Point3D[][],
  /** 运行时缓存标记：因存在不支持重建的动画轨道而被跳过，禁止 onStart 静态截短控制点 */
  skipStaticReduction?: boolean,
};

/** 场景 FFD 降阶可选项 */
export interface ReduceFFDOptions {
  /** 采样密度倍数，默认 4 */
  sampleMultiplier?: number,
  /** 非线性曲线段最大细分深度（默认 3；设 0 关闭） */
  maxNonLinearSubdivisionDepth?: number,
  /** 非线性曲线段线性逼近误差阈值，默认 1e-3 */
  nonLinearCurveTolerance?: number,
  /** 预设降级档位（从大到小排列），仅在按设备自适应降阶时使用 */
  reductionTiers?: readonly number[],
  /** 日志回调 */
  logger?: (message: string) => void,
}

interface ObjectBindingTrackRecord {
  id: string,
  dataType: string,
  children: Array<{ id: string }>,
  [key: string]: unknown,
}

interface CompositionComponentRecord {
  id?: string,
  dataType?: string,
  sceneBindings?: Array<{ key?: { id?: string }, value?: { id?: string } }>,
}

interface ReductionPlan {
  ffdComponent: spec.FFDComponentData,
  targetRowNum: number,
  targetColNum: number,
  bindingTracks: ObjectBindingTrackRecord[],
  directBoundTrackIds: Set<string>,
  controlPointTracks: Vector3PropertyTrackData[],
}

interface ExecutedReduction {
  plan: ReductionPlan,
  updatedControlPoints: Point3D[],
  reducedLayers?: Point3D[][],
  oldTrackIds: Set<string>,
  oldAssetIds: Set<string>,
  newTracks: Vector3PropertyTrackData[],
  newAssets: Vector3PropertyPlayableAssetData[],
}

const CONTROL_POINT_PATH_REGEX = /^controlPoints\.(\d+)$/;
const REDUCED_LAYER_PATH_REGEX = /^reducedLayers\.(\d+)\.(\d+)$/;
const ANY_FFD_PROPERTY_PATH_REGEX = /^(?:controlPoints|reducedLayers)\.\d+(?:\.|$)/;

function isValidDimension (value: number): boolean {
  return Number.isInteger(value) && value >= MIN_BLOCK_NUM && value <= MAX_BLOCK_NUM;
}

function isFFDTrackPath (path: string): boolean {
  return CONTROL_POINT_PATH_REGEX.test(path) || REDUCED_LAYER_PATH_REGEX.test(path);
}

function isAnyFFDPropertyPath (path: unknown): boolean {
  return typeof path === 'string' && ANY_FFD_PROPERTY_PATH_REGEX.test(path);
}

function applyReducedComponentFields (target: FFDComponentDataWithLayers, res: ExecutedReduction): void {
  target.rowNum = res.plan.targetRowNum;
  target.colNum = res.plan.targetColNum;
  target.controlPoints = res.updatedControlPoints;
  delete target.skipStaticReduction;
  if (res.reducedLayers) {
    target.reducedLayers = res.reducedLayers;
  } else {
    delete target.reducedLayers;
  }
}

/** 在场景 JSON 数据层面对所有需要降阶的 FFDComponent 执行静态/动态降阶 */
export function reduceFFDOrderForSceneData (
  jsonScene: Record<string, unknown>,
  targetRowNum: number,
  targetColNum: number,
  options?: ReduceFFDOptions,
): boolean {
  const log = options?.logger ?? (() => {});

  if (!isValidDimension(targetRowNum) || !isValidDimension(targetColNum)) {
    log(`无效的目标分辨率: ${targetRowNum}x${targetColNum}（允许范围 ${MIN_BLOCK_NUM}~${MAX_BLOCK_NUM}）`);

    return false;
  }

  const components = jsonScene.components as Array<Record<string, unknown>> | undefined;
  const miscs = jsonScene.miscs as Array<Record<string, unknown>> | undefined;

  if (!components || !miscs) { return false; }

  const allObjects = new Map<string, Record<string, unknown>>();

  for (const item of [...components, ...miscs]) {
    if (typeof item.id === 'string') { allObjects.set(item.id, item); }
  }

  const { results } = executeSceneReductions(
    components.filter(c => c.dataType === spec.DataType.FFDComponent) as unknown as spec.FFDComponentData[],
    components as CompositionComponentRecord[],
    allObjects,
    ffd => ({ rowNum: Math.min(ffd.rowNum, targetRowNum), colNum: Math.min(ffd.colNum, targetColNum) }),
    options,
    log,
    isLegacyClipSceneVersion(jsonScene.version),
  );

  if (results.length === 0) { return false; }

  const candidateTrackIds = new Set<string>();
  const candidateAssetIds = new Set<string>();
  const addedMiscs: Array<Record<string, unknown>> = [];

  for (const res of results) {
    applyReducedComponentFields(res.plan.ffdComponent as FFDComponentDataWithLayers, res);
    if (res.newTracks.length === 0) { continue; }
    res.oldTrackIds.forEach(id => candidateTrackIds.add(id));
    res.oldAssetIds.forEach(id => candidateAssetIds.add(id));
    addedMiscs.push(...res.newAssets, ...res.newTracks);
    const newRefs = res.newTracks.map(t => ({ id: t.id }));

    for (const binding of res.plan.bindingTracks) {
      binding.children = [...binding.children.filter(c => !res.oldTrackIds.has(c.id)), ...newRefs];
    }

    if (res.plan.directBoundTrackIds.size > 0) {
      const insertDirectRefs = res.plan.bindingTracks.length === 0 ? newRefs : [];

      for (const item of miscs) {
        for (const key of ['tracks', 'children'] as const) {
          const list = item[key] as Array<{ id: string }> | undefined;

          if (!Array.isArray(list) || !list.some(ref => res.plan.directBoundTrackIds.has(ref.id))) {
            continue;
          }
          item[key] = [...list.filter(ref => !res.plan.directBoundTrackIds.has(ref.id)), ...insertDirectRefs];
        }
      }

      const ffdId = res.plan.ffdComponent.id;
      const newBindings = res.plan.bindingTracks.length === 0
        ? res.newTracks.map(t => ({ key: { id: t.id }, value: { id: ffdId } }))
        : [];

      for (const comp of components as CompositionComponentRecord[]) {
        if (!Array.isArray(comp.sceneBindings)) { continue; }
        if (!comp.sceneBindings.some(b => b.value?.id === ffdId && b.key?.id && res.plan.directBoundTrackIds.has(b.key.id))) {
          continue;
        }
        comp.sceneBindings = [
          ...comp.sceneBindings.filter(b => !(b.value?.id === ffdId && b.key?.id && res.plan.directBoundTrackIds.has(b.key.id))),
          ...newBindings,
        ];
      }
    }
  }

  if (candidateTrackIds.size > 0 || candidateAssetIds.size > 0 || addedMiscs.length > 0) {
    const { deletableTrackIds, deletableAssetIds } = computeSafeRemovals([...miscs, ...addedMiscs], candidateTrackIds, candidateAssetIds);

    jsonScene.miscs = [
      ...miscs.filter(m => {
        const id = m.id as string;

        return !(
          (m.dataType === spec.DataType.Vector3PropertyTrack && deletableTrackIds.has(id))
          || (m.dataType === spec.DataType.Vector3PropertyPlayableAsset && deletableAssetIds.has(id))
        );
      }),
      ...addedMiscs,
    ];
  }

  return true;
}

/** 运行时按设备 GPU 能力对 Scene.objectsDataCache 执行非破坏式自适应降阶（不修改原始 jsonScene） */
export function adaptSceneFFDForDevice (
  objectsDataCache: Map<string, spec.EffectsObjectData>,
  maxVertexUniforms: number,
  options?: ReduceFFDOptions,
): boolean {
  const log = options?.logger ?? (() => {});

  if (!Number.isFinite(maxVertexUniforms) || maxVertexUniforms < MIN_VERTEX_UNIFORMS || objectsDataCache.size === 0) {
    return false;
  }

  const ffdComponents: spec.FFDComponentData[] = [];
  const compComponents: CompositionComponentRecord[] = [];
  const allObjects = new Map<string, Record<string, unknown>>();

  objectsDataCache.forEach((data, id) => {
    const record = data as unknown as Record<string, unknown>;

    allObjects.set(id, record);
    if (data.dataType === spec.DataType.FFDComponent) {
      ffdComponents.push(data as spec.FFDComponentData);
    } else if (data.dataType === spec.DataType.CompositionComponent) {
      compComponents.push(record as CompositionComponentRecord);
    }
  });

  const tiers = options?.reductionTiers ?? REDUCTION_TIERS;
  const { results, skippedComponents } = executeSceneReductions(
    ffdComponents,
    compComponents,
    allObjects,
    ffd => {
      const config = resolveShaderConfig(ffd.rowNum, ffd.colNum, maxVertexUniforms, tiers);

      return config ? { rowNum: config.targetRowNum, colNum: config.targetColNum } : { rowNum: ffd.rowNum, colNum: ffd.colNum };
    },
    options,
    log,
  );

  for (const skipped of skippedComponents) {
    objectsDataCache.set(skipped.id, {
      ...skipped,
      skipStaticReduction: true,
    } as unknown as spec.EffectsObjectData);
  }

  if (results.length === 0) { return false; }

  const candidateTrackIds = new Set<string>();
  const candidateAssetIds = new Set<string>();

  for (const res of results) {
    const updatedComponent: FFDComponentDataWithLayers = { ...res.plan.ffdComponent };

    applyReducedComponentFields(updatedComponent, res);
    objectsDataCache.set(res.plan.ffdComponent.id, updatedComponent);

    if (res.newTracks.length === 0) { continue; }
    res.oldTrackIds.forEach(id => candidateTrackIds.add(id));
    res.oldAssetIds.forEach(id => candidateAssetIds.add(id));
    for (const item of [...res.newAssets, ...res.newTracks]) {
      objectsDataCache.set(item.id, item as unknown as spec.EffectsObjectData);
    }

    const newRefs = res.newTracks.map(t => ({ id: t.id }));

    for (const binding of res.plan.bindingTracks) {
      const current = (objectsDataCache.get(binding.id) as unknown as ObjectBindingTrackRecord | undefined) ?? binding;

      objectsDataCache.set(binding.id, {
        ...current,
        children: [...current.children.filter(c => !res.oldTrackIds.has(c.id)), ...newRefs],
      } as unknown as spec.EffectsObjectData);
    }

    if (res.plan.directBoundTrackIds.size > 0) {
      const insertDirectRefs = res.plan.bindingTracks.length === 0 ? newRefs : [];

      for (const [id, data] of Array.from(objectsDataCache.entries())) {
        const record = data as unknown as Record<string, unknown>;
        let updated: Record<string, unknown> | undefined;

        for (const key of ['tracks', 'children'] as const) {
          const list = record[key] as Array<{ id: string }> | undefined;

          if (!Array.isArray(list) || !list.some(ref => res.plan.directBoundTrackIds.has(ref.id))) {
            continue;
          }
          updated = { ...(updated ?? record), [key]: [...list.filter(ref => !res.plan.directBoundTrackIds.has(ref.id)), ...insertDirectRefs] };
        }
        if (updated) {
          objectsDataCache.set(id, updated as unknown as spec.EffectsObjectData);
        }
      }

      const ffdId = res.plan.ffdComponent.id;
      const newBindings = res.plan.bindingTracks.length === 0
        ? res.newTracks.map(t => ({ key: { id: t.id }, value: { id: ffdId } }))
        : [];

      for (const comp of compComponents) {
        if (!comp.id) { continue; }
        const current = (objectsDataCache.get(comp.id) as unknown as CompositionComponentRecord | undefined) ?? comp;

        if (!Array.isArray(current.sceneBindings)) { continue; }
        if (!current.sceneBindings.some(b => b.value?.id === ffdId && b.key?.id && res.plan.directBoundTrackIds.has(b.key.id))) {
          continue;
        }
        objectsDataCache.set(comp.id, {
          ...current,
          sceneBindings: [
            ...current.sceneBindings.filter(b => !(b.value?.id === ffdId && b.key?.id && res.plan.directBoundTrackIds.has(b.key.id))),
            ...newBindings,
          ],
        } as unknown as spec.EffectsObjectData);
      }
    }
  }

  if (candidateTrackIds.size > 0 || candidateAssetIds.size > 0) {
    const records = Array.from(objectsDataCache.values()) as unknown as Array<Record<string, unknown>>;
    const { deletableTrackIds, deletableAssetIds } = computeSafeRemovals(records, candidateTrackIds, candidateAssetIds);

    deletableTrackIds.forEach(id => objectsDataCache.delete(id));
    deletableAssetIds.forEach(id => objectsDataCache.delete(id));
  }

  return true;
}

function executeSceneReductions (
  ffdComponents: readonly spec.FFDComponentData[],
  compComponents: readonly CompositionComponentRecord[],
  allObjects: Map<string, Record<string, unknown>>,
  resolveTarget: (ffd: spec.FFDComponentData) => { rowNum: number, colNum: number },
  options: ReduceFFDOptions | undefined,
  log: (message: string) => void,
  preferLegacyClipFormat = false,
): { results: ExecutedReduction[], skippedComponents: spec.FFDComponentData[] } {
  if (ffdComponents.length === 0) { return { results: [], skippedComponents: [] }; }

  const bindingMap = new Map<string, string[]>();
  const claimedBindingIds = new Set<string>();

  for (const comp of compComponents) {
    for (const binding of comp.sceneBindings ?? []) {
      const trackId = binding.key?.id;
      const targetId = binding.value?.id;

      if (!trackId || !targetId) { continue; }
      claimedBindingIds.add(trackId);
      const list = bindingMap.get(targetId);

      if (list) {
        if (!list.includes(trackId)) { list.push(trackId); }
      } else {
        bindingMap.set(targetId, [trackId]);
      }
    }
  }

  const results: ExecutedReduction[] = [];
  const skippedComponents: spec.FFDComponentData[] = [];
  const sampleMultiplier = options?.sampleMultiplier ?? 4;

  for (const ffd of ffdComponents) {
    if (!isValidDimension(ffd.rowNum) || !isValidDimension(ffd.colNum)) { continue; }
    const target = resolveTarget(ffd);

    if (
      !isValidDimension(target.rowNum) || !isValidDimension(target.colNum)
      || (target.rowNum >= ffd.rowNum && target.colNum >= ffd.colNum)
    ) {
      continue;
    }

    const { bindingTracks, directBoundTrackIds, controlPointTracks, hasUnsupportedTracks } = resolveControlPointTracksForComponent(
      ffd, ffdComponents.length, allObjects, bindingMap, claimedBindingIds,
    );

    if (hasUnsupportedTracks) {
      log(`跳过 FFD 降阶 (${ffd.id}): 存在不支持降阶的控制点属性轨道`);
      skippedComponents.push(ffd);
      continue;
    }

    const plan: ReductionPlan = {
      ffdComponent: ffd,
      targetRowNum: target.rowNum,
      targetColNum: target.colNum,
      bindingTracks,
      directBoundTrackIds,
      controlPointTracks,
    };

    if (controlPointTracks.length > 0) {
      log(`动态 FFD 降阶 (${ffd.id}): ${ffd.rowNum}x${ffd.colNum} -> ${target.rowNum}x${target.colNum}`);
      const executed = reduceDynamicFFDComponent(plan, allObjects, options, log, preferLegacyClipFormat);

      if (executed) {
        results.push(executed);
      } else {
        skippedComponents.push(ffd);
      }
    } else {
      log(`静态 FFD 降阶 (${ffd.id}): ${ffd.rowNum}x${ffd.colNum} -> ${target.rowNum}x${target.colNum}`);
      const points = ffd.controlPoints ?? [];
      const updatedControlPoints = points.length === 0
        ? createZeroPoints(target.rowNum * target.colNum)
        : createOrderReductionSolver(ffd.rowNum, ffd.colNum, target.rowNum, target.colNum, sampleMultiplier)
          .reduce(normalizeControlPoints(points, ffd.rowNum * ffd.colNum));

      results.push({ plan, updatedControlPoints, oldTrackIds: new Set(), oldAssetIds: new Set(), newTracks: [], newAssets: [] });
    }
  }

  return { results, skippedComponents };
}

function resolveControlPointTracksForComponent (
  ffd: spec.FFDComponentData,
  totalFFDCount: number,
  allObjects: Map<string, Record<string, unknown>>,
  bindingMap: Map<string, string[]>,
  claimedBindingIds: Set<string>,
): {
    bindingTracks: ObjectBindingTrackRecord[],
    directBoundTrackIds: Set<string>,
    controlPointTracks: Vector3PropertyTrackData[],
    hasUnsupportedTracks: boolean,
  } {
  const bindingTracks: ObjectBindingTrackRecord[] = [];
  const directBoundTrackIds = new Set<string>();
  const controlPointTracks: Vector3PropertyTrackData[] = [];
  const seenTrackIds = new Set<string>();
  let hasUnsupportedTracks = false;

  const inspectPropertyTrack = (obj: Record<string, unknown>, isDirect: boolean): Vector3PropertyTrackData | null => {
    if (!isAnyFFDPropertyPath(obj.path)) {
      return null;
    }
    if (obj.dataType === spec.DataType.Vector3PropertyTrack && isFFDTrackPath(obj.path as string)) {
      const track = obj as unknown as Vector3PropertyTrackData;

      if (isDirect) { directBoundTrackIds.add(track.id); }
      if (!seenTrackIds.has(track.id)) {
        seenTrackIds.add(track.id);

        return track;
      }

      return null;
    }
    hasUnsupportedTracks = true;

    return null;
  };

  const collectFromBinding = (binding: ObjectBindingTrackRecord) => {
    const matched: Vector3PropertyTrackData[] = [];

    for (const ref of binding.children ?? []) {
      if (claimedBindingIds.has(ref.id)) { continue; }
      const child = allObjects.get(ref.id);

      if (!child) { continue; }
      const track = inspectPropertyTrack(child, false);

      if (track) { matched.push(track); }
    }
    if (matched.length > 0) {
      bindingTracks.push(binding);
      controlPointTracks.push(...matched);
    }
  };

  const boundIds = bindingMap.get(ffd.id);

  if (boundIds && boundIds.length > 0) {
    for (const id of boundIds) {
      const obj = allObjects.get(id);

      if (!obj) { continue; }
      if (obj.dataType === spec.DataType.ObjectBindingTrack) {
        collectFromBinding(obj as unknown as ObjectBindingTrackRecord);
      } else {
        const directTrack = inspectPropertyTrack(obj, true);

        if (directTrack) { controlPointTracks.push(directTrack); }
      }
    }

    return { bindingTracks, directBoundTrackIds, controlPointTracks, hasUnsupportedTracks };
  }

  // 兜底：无 sceneBindings（如精简测试场景）且场景仅有一个 FFDComponent
  if (totalFFDCount === 1) {
    allObjects.forEach(obj => {
      if (obj.dataType === spec.DataType.ObjectBindingTrack && !claimedBindingIds.has(obj.id as string)) {
        collectFromBinding(obj as unknown as ObjectBindingTrackRecord);
      }
    });
    if (controlPointTracks.length === 0 && !hasUnsupportedTracks) {
      allObjects.forEach(obj => {
        if (claimedBindingIds.has(obj.id as string)) { return; }
        const track = inspectPropertyTrack(obj, false);

        if (track) { controlPointTracks.push(track); }
      });
    }
  }

  return { bindingTracks, directBoundTrackIds, controlPointTracks, hasUnsupportedTracks };
}

function reduceDynamicFFDComponent (
  plan: ReductionPlan,
  allObjects: Map<string, Record<string, unknown>>,
  options: ReduceFFDOptions | undefined,
  log: (message: string) => void,
  preferLegacyClipFormat = false,
): ExecutedReduction | null {
  const startTime = performance.now();
  const { ffdComponent, targetRowNum, targetColNum, controlPointTracks } = plan;
  const sourceCount = ffdComponent.rowNum * ffdComponent.colNum;
  const targetCount = targetRowNum * targetColNum;
  const sampleMultiplier = options?.sampleMultiplier ?? 4;
  const maxSubdivisionDepth = options?.maxNonLinearSubdivisionDepth ?? 3;
  const nonLinearTolerance = options?.nonLinearCurveTolerance ?? 1e-3;

  const staticFallback = normalizeControlPoints(ffdComponent.controlPoints ?? [], sourceCount);
  const sourceReducedLayers = (ffdComponent as FFDComponentDataWithLayers).reducedLayers;
  const isLayeredInput = controlPointTracks.some(t => REDUCED_LAYER_PATH_REGEX.test(t.path));
  const oldTrackIds = new Set<string>();
  const oldAssetIds = new Set<string>();
  const clipsByLayer = new Map<number, { allClips: ResolvedClip[], clipsByCP: Map<number, ResolvedClip[]> }>();
  const seenTargetPaths = new Set<string>();
  let maxLayerIndex = isLayeredInput && Array.isArray(sourceReducedLayers) ? sourceReducedLayers.length - 1 : 0;
  let hasLegacySourceClip = false;

  for (const track of controlPointTracks) {
    oldTrackIds.add(track.id);
    const parsed = parseTrackPath(track.path, isLayeredInput);

    if (!parsed || parsed.cpIndex < 0 || parsed.cpIndex >= sourceCount) { continue; }
    const pathKey = `${parsed.layerIdx}:${parsed.cpIndex}`;

    if (seenTargetPaths.has(pathKey)) {
      log(`跳过 FFD 降阶 (${ffdComponent.id}): 存在多条轨道重复绑定同一控制点 ${track.path}`);

      return null;
    }
    seenTargetPaths.add(pathKey);
    if (parsed.layerIdx > maxLayerIndex) { maxLayerIndex = parsed.layerIdx; }

    let bucket = clipsByLayer.get(parsed.layerIdx);

    if (!bucket) {
      bucket = { allClips: [], clipsByCP: new Map() };
      clipsByLayer.set(parsed.layerIdx, bucket);
    }

    for (const clipRef of track.clips ?? []) {
      if ('asset' in clipRef && Boolean(clipRef.asset)) { hasLegacySourceClip = true; }
      const resolved = resolveClip(clipRef, allObjects);

      if (!resolved) { continue; }
      oldAssetIds.add(resolved.assetId);
      if (getClipActiveEnd(resolved) <= resolved.start) { continue; }
      bucket.allClips.push(resolved);
      const list = bucket.clipsByCP.get(parsed.cpIndex);

      if (list) { list.push(resolved); } else { bucket.clipsByCP.set(parsed.cpIndex, [resolved]); }
    }
  }

  const solver = createOrderReductionSolver(ffdComponent.rowNum, ffdComponent.colNum, targetRowNum, targetColNum, sampleMultiplier);
  let timelinePlan: BuiltTimelinePlan;

  if (isLayeredInput) {
    const rebuiltLayers: BuiltLayerPlan[] = [];

    for (let layerIdx = 0; layerIdx <= maxLayerIndex; layerIdx++) {
      const layerInit = normalizeControlPoints(sourceReducedLayers?.[layerIdx] ?? [], sourceCount);
      const bucket = clipsByLayer.get(layerIdx);

      if (!bucket || bucket.allClips.length === 0) {
        rebuiltLayers.push({ initialPoints: solver.reduce(layerInit), clips: [] });
      } else {
        rebuiltLayers.push(...buildTimelinePlan(bucket.allClips, bucket.clipsByCP, sourceCount, layerInit, solver, maxSubdivisionDepth, nonLinearTolerance).layers);
      }
    }
    timelinePlan = { useReducedLayers: true, layers: rebuiltLayers };
  } else {
    const bucket = clipsByLayer.get(0);

    timelinePlan = buildTimelinePlan(bucket?.allClips ?? [], bucket?.clipsByCP ?? new Map(), sourceCount, staticFallback, solver, maxSubdivisionDepth, nonLinearTolerance);
  }

  const { newTracks, newAssets, totalClipCount } = serializeTimelinePlan(
    timelinePlan,
    targetCount,
    preferLegacyClipFormat || hasLegacySourceClip,
  );
  const updatedControlPoints = solver.reduce(staticFallback);
  const reducedLayers = timelinePlan.useReducedLayers
    ? timelinePlan.layers.map(layer => clonePoints(layer.initialPoints))
    : undefined;

  log(`动态 FFD 降阶完成（${timelinePlan.layers.length} 层，${totalClipCount} 个片段），耗时: ${(performance.now() - startTime).toFixed(2)}ms`);

  return { plan, updatedControlPoints, reducedLayers, oldTrackIds, oldAssetIds, newTracks, newAssets };
}

function parseTrackPath (path: string, isLayered: boolean): { layerIdx: number, cpIndex: number } | null {
  if (isLayered) {
    const match = REDUCED_LAYER_PATH_REGEX.exec(path);

    return match ? { layerIdx: Number.parseInt(match[1], 10), cpIndex: Number.parseInt(match[2], 10) } : null;
  }
  const match = CONTROL_POINT_PATH_REGEX.exec(path);

  return match ? { layerIdx: 0, cpIndex: Number.parseInt(match[1], 10) } : null;
}

function serializeTimelinePlan (
  timelinePlan: BuiltTimelinePlan,
  targetCount: number,
  useLegacyClipFormat: boolean,
): { newTracks: Vector3PropertyTrackData[], newAssets: Vector3PropertyPlayableAssetData[], totalClipCount: number } {
  const newTracks: Vector3PropertyTrackData[] = [];
  const newAssets: Vector3PropertyPlayableAssetData[] = [];
  let totalClipCount = 0;

  timelinePlan.layers.forEach((layer, layerIndex) => {
    if (layer.clips.length === 0) { return; }
    totalClipCount += layer.clips.length;
    const pathPrefix = timelinePlan.useReducedLayers ? `reducedLayers.${layerIndex}` : 'controlPoints';

    for (let newIdx = 0; newIdx < targetCount; newIdx++) {
      const trackClips: ClipReference[] = [];

      for (const clipSpec of layer.clips) {
        const assetId = generateGUID();
        const xKeys: spec.LineKeyframeValue[] = [];
        const yKeys: spec.LineKeyframeValue[] = [];
        const zKeys: spec.LineKeyframeValue[] = [];

        for (const sample of clipSpec.samples) {
          const cp = sample.points[newIdx];

          xKeys.push([spec.BezierKeyframeType.LINE, [sample.u, cp.x]]);
          yKeys.push([spec.BezierKeyframeType.LINE, [sample.u, cp.y]]);
          zKeys.push([spec.BezierKeyframeType.LINE, [sample.u, cp.z]]);
        }

        newAssets.push({
          id: assetId,
          dataType: 'Vector3PropertyPlayableAsset',
          start: clipSpec.start,
          duration: clipSpec.duration,
          endBehavior: clipSpec.endBehavior,
          curveData: [
            spec.ValueType.VECTOR3_CURVE,
            [
              [spec.ValueType.BEZIER_CURVE, xKeys],
              [spec.ValueType.BEZIER_CURVE, yKeys],
              [spec.ValueType.BEZIER_CURVE, zKeys],
            ] as spec.Vector3CurveData,
          ],
        });
        trackClips.push(
          useLegacyClipFormat
            ? { start: clipSpec.start, duration: clipSpec.duration, endBehavior: clipSpec.endBehavior, asset: { id: assetId } }
            : { id: assetId },
        );
      }

      newTracks.push({
        id: generateGUID(),
        dataType: 'Vector3PropertyTrack',
        path: `${pathPrefix}.${newIdx}`,
        children: [],
        clips: trackClips,
      });
    }
  });

  return { newTracks, newAssets, totalClipCount };
}

function normalizeControlPoints (points: readonly Point3D[], count: number): Point3D[] {
  return Array.from({ length: count }, (_, i) => ({
    x: points[i]?.x ?? 0,
    y: points[i]?.y ?? 0,
    z: points[i]?.z ?? 0,
  }));
}
