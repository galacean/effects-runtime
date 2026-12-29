import type { Composition, Engine, Shader, SpriteComponent, VFXItem } from '@galacean/effects';
import {
  AssetManager, AssetServer, CacheDataManager, createValueGetter, EffectsObjectServer, math, PluginSystem, Scene, spec,
  TimelineAsset, TimelineInstance, TrackAsset, Vector3PropertyMixerPlayable, Vector3ropertyPlayableAsset,
} from '@galacean/effects';
import {
  FFDComponent, MAX_BLOCK_NUM, MIN_BLOCK_NUM, resolveShaderConfig,
} from '@galacean/effects-plugin-ffd';

const { expect } = chai;
const { Vector3 } = math;

function reduceControlPoints (
  points: readonly { x: number, y: number, z: number }[],
  sourceRowNum: number,
  sourceColNum: number,
  targetRowNum: number,
  targetColNum: number,
  sampleMultiplier = 4,
): { x: number, y: number, z: number }[] {
  const ffd = {
    id: 'helper_ffd',
    dataType: spec.DataType.FFDComponent,
    rowNum: sourceRowNum,
    colNum: sourceColNum,
    controlPoints: points.map(p => ({ x: p.x, y: p.y, z: p.z })),
  };

  FFDComponent.reduceSceneOrder({ components: [ffd], miscs: [] }, targetRowNum, targetColNum, { sampleMultiplier });

  return ffd.controlPoints;
}

function evalBezierPoint (
  u: number,
  v: number,
  rows: number,
  cols: number,
  points: readonly { x: number, y: number, z: number }[],
) {
  const basis = (n: number, k: number, t: number) => {
    let c = 1;

    for (let i = 0; i < Math.min(k, n - k); i++) { c = (c * (n - i)) / (i + 1); }

    return c * Math.pow(t, k) * Math.pow(1 - t, n - k);
  };
  let x = 0;
  let y = 0;

  for (let r = 0; r < rows; r++) {
    const bv = basis(rows - 1, r, v);

    for (let c = 0; c < cols; c++) {
      const w = basis(cols - 1, c, u) * bv;

      x += points[r * cols + c].x * w;
      y += points[r * cols + c].y * w;
    }
  }

  return { x, y };
}

const lineCurve = (v0: number, v1: number): spec.Vector3CurveData[0] => [
  spec.ValueType.BEZIER_CURVE,
  [[spec.BezierKeyframeType.LINE, [0, v0]], [spec.BezierKeyframeType.LINE, [1, v1]]],
];

const zeroCurve = lineCurve(0, 0);

function createMockEngine (maxVertexUniforms = 256): Engine {
  return {
    effectsObjectServer: {
      registerObject: () => {},
      unregisterObject: () => {},
      findObject: () => undefined,
    },
    displayServer: {
      renderingDevice: { gpuCapability: { detail: { maxVertexUniforms } } },
    },
  } as unknown as Engine;
}

function makeDynamicGroup (
  suffix: string,
  rows: number,
  cols: number,
  opts: {
    xBias?: number,
    deltaX?: number,
    start?: number,
    duration?: number,
    endBehavior?: spec.EndBehavior,
    siblingTrackId?: string,
  } = {},
) {
  const { xBias = 0, deltaX = 1, start = 0, duration = 2, endBehavior = spec.EndBehavior.freeze, siblingTrackId } = opts;
  const ffdId = `ffd_${suffix}`;
  const bindingId = `binding_${suffix}`;
  const points = Array.from({ length: rows * cols }, (_, i) => ({
    x: xBias + (cols === 1 ? 0 : (i % cols) / (cols - 1)),
    y: rows === 1 ? 0 : Math.floor(i / cols) / (rows - 1),
    z: 0,
  }));
  const ffd = {
    id: ffdId,
    dataType: spec.DataType.FFDComponent,
    item: { id: `item_${suffix}` },
    rowNum: rows,
    colNum: cols,
    boundMin: { x: 0, y: 0, z: 0 },
    boundMax: { x: 1, y: 1, z: 0 },
    controlPoints: points,
  };
  const assets = points.map((pt, i) => ({
    id: `asset_${suffix}_${i}`,
    dataType: spec.DataType.Vector3PropertyPlayableAsset,
    start,
    duration,
    endBehavior,
    curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(pt.x, pt.x + deltaX), lineCurve(pt.y, pt.y), zeroCurve]],
  }));
  const tracks = assets.map((asset, i) => ({
    id: `track_${suffix}_${i}`,
    dataType: spec.DataType.Vector3PropertyTrack,
    path: `controlPoints.${i}`,
    children: [],
    clips: [{ id: asset.id }],
  }));
  const children = siblingTrackId
    ? [{ id: siblingTrackId }, ...tracks.map(t => ({ id: t.id }))]
    : tracks.map(t => ({ id: t.id }));
  const binding = { id: bindingId, dataType: spec.DataType.ObjectBindingTrack, children, clips: [] };

  return { ffd, assets, tracks, binding };
}

function evaluateWithTimeline (
  objectsDataCache: Map<string, spec.EffectsObjectData>,
  bindingId: string,
  ffdId: string,
  times: number[],
): math.Vector3[][] {
  const loadingEngine = {
    displayServer: { renderingDevice: { gpuCapability: { detail: { maxVertexUniforms: 512 } } } },
  } as unknown as Engine;

  Object.assign(loadingEngine, {
    assetServer: new AssetServer(loadingEngine),
    effectsObjectServer: new EffectsObjectServer(loadingEngine),
  });
  const loadedBinding = loadingEngine.assetServer.withSceneData(objectsDataCache, () =>
    loadingEngine.effectsObjectServer.findObject<TrackAsset>({ id: bindingId }),
  );
  const ffdComp = new FFDComponent(loadingEngine);

  ffdComp.fromData(objectsDataCache.get(ffdId) as spec.FFDComponentData);
  const timelineAsset = new TimelineAsset(loadingEngine);

  timelineAsset.tracks = [loadedBinding];
  const timeline = new TimelineInstance(timelineAsset, [{ key: loadedBinding, value: ffdComp }]);
  const out = times.map(t => {
    timeline.evaluate(t, 0);

    return ffdComp.getLattice().points;
  });

  timeline.dispose();

  return out;
}

describe('plugin-ffd/ffd-component', () => {
  const engine = createMockEngine(256);

  function lattice (rows = 2, columns = 3) {
    const component = new FFDComponent(engine);
    const data: spec.FFDComponentData = {
      id: component.getInstanceId(),
      dataType: spec.DataType.FFDComponent,
      item: { id: 'sprite' },
      rowNum: rows,
      colNum: columns,
      boundMin: new Vector3(-1, -1, 0),
      boundMax: new Vector3(1, 1, 0),
      controlPoints: Array.from({ length: rows * columns }, (_, i) => new Vector3(i, i + 1, i + 2)),
    };
    const uniforms = new Map<string, math.Vector3[]>();

    component.fromData(data);
    component['currentSpriteComponent'] = {
      material: {
        setInt: () => {},
        setVector3: () => {},
        setVector3Array: (name: string, points: math.Vector3[]) => uniforms.set(name, points.map(point => point.clone())),
      },
    } as unknown as SpriteComponent;

    return { component, data, uniforms };
  }

  it('continues animation sampling and uniform uploads after editing and canceling control points', () => {
    const { component, data, uniforms } = lattice();
    const asset = new Vector3ropertyPlayableAsset(engine);

    asset.fromData({
      id: asset.getInstanceId(),
      dataType: spec.DataType.Vector3PropertyPlayableAsset,
      start: 0,
      duration: 1,
      endBehavior: spec.EndBehavior.destroy,
      curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 10), lineCurve(1, 11), lineCurve(2, 12)]],
    });
    const mixer = new Vector3PropertyMixerPlayable();
    const track = new TrackAsset(engine);
    const cache = new CacheDataManager({ trackData: new Map(), clipData: new Map(), sharedData: new Map() });

    cache.setTrackKey(0);
    track.createTrackMixer = () => mixer;
    track.compileClips([asset]);
    mixer.propertyPath = 'controlPoints.0';
    mixer.setClipWeight(0, 1);

    const sample = (time: number) => {
      const context = { time, deltaTime: 0 };

      mixer.getClipPlayable(0).evaluate(component, context, cache);
      mixer.evaluate(0, component, context, cache);
      component.onUpdate(0);
      const expected = [time * 10, time * 10 + 1, time * 10 + 2];

      expect(component.getLattice().points[0].toArray()).deep.equals(expected);
      expect(uniforms.get('_ControlPoints')?.[0].toArray()).deep.equals(expected);
    };

    sample(0.25);
    const snapshot = component.getLattice().points;
    const edited = snapshot.map(point => point.clone().add(new Vector3(10, 20, 30)));

    component.setControlPoints(edited);
    expect(component.getLattice().points).deep.equals(edited);
    expect(data.controlPoints).deep.equals(edited);
    sample(0.5);
    component.setControlPoints(snapshot);
    expect(component.getLattice().points).deep.equals(snapshot);
    expect(data.controlPoints).deep.equals(snapshot);
    sample(0.75);
  });

  it('rejects a sparse update without changing runtime or serialized points', () => {
    const { component, data } = lattice();
    const snapshot = component.getLattice().points;
    const edited = component.getLattice().points;

    edited[0].set(100, 200, 300);
    delete edited[edited.length - 1];
    expect(() => component.setControlPoints(edited)).throws('Invalid FFD control points.');
    expect(component.getLattice().points).deep.equals(snapshot);
    expect(data.controlPoints).deep.equals(snapshot);
  });

  it('keeps a reduced lattice editable and synchronizes its dimensions, data and uniforms', () => {
    const { component, data, uniforms } = lattice(3, 4);

    expect(FFDComponent.reduceSceneOrder({ components: [data], miscs: [] }, 2, 3)).equals(true);
    component.fromData(data);

    const reduced = component.getLattice();
    const expectedX = [0, 1.5, 3, 8, 9.5, 11];

    expect(reduced.enabled).equals(true);
    expect([reduced.rows, reduced.columns]).deep.equals([2, 3]);
    expect([data.rowNum, data.colNum]).deep.equals([2, 3]);
    expect(reduced.points.length).equals(6);
    reduced.points.forEach((point, i) => {
      expect(point.x).closeTo(expectedX[i], 1e-8);
      expect(point.y).closeTo(expectedX[i] + 1, 1e-8);
      expect(point.z).closeTo(expectedX[i] + 2, 1e-8);
    });
    expect(data.controlPoints).deep.equals(reduced.points);
    expect(uniforms.get('_ControlPoints')).deep.equals(reduced.points);

    const edited = reduced.points.map(point => point.clone().add(new Vector3(1, 2, 3)));

    component.setControlPoints(edited);
    component.onUpdate(0);
    expect(component.getLattice().points).deep.equals(edited);
    expect(data.controlPoints).deep.equals(edited);
    expect(uniforms.get('_ControlPoints')).deep.equals(edited);
  });

  it('disables editing for fractional dimensions and non-finite coordinates', () => {
    const fractional = lattice(2.5, 2).component;
    const { component, data } = lattice();

    expect(component.getLattice().enabled).equals(true);
    expect(fractional.getLattice().enabled).equals(false);
    expect(() => fractional.setControlPoints(fractional.getLattice().points)).throws('Invalid FFD control points.');
    data.controlPoints[0].x = Infinity;
    component.fromData(data);
    expect(component.getLattice().enabled).equals(false);
    expect(() => component.setControlPoints(component.getLattice().points)).throws('Invalid FFD control points.');
  });

  it('loads rebuilt dynamic FFD tracks from a prepared scene and preserves playable timing', async () => {
    const { data } = lattice(3, 4);
    const assets = data.controlPoints.map((point, i) => ({
      id: `source_asset_${i}`,
      dataType: spec.DataType.Vector3PropertyPlayableAsset,
      start: 2,
      duration: 3,
      endBehavior: spec.EndBehavior.destroy,
      curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(point.x, point.x + 10), lineCurve(point.y, point.y + 10), lineCurve(point.z, point.z + 10)]],
    }));
    const tracks = assets.map((asset, i) => ({
      id: `source_track_${i}`,
      dataType: spec.DataType.Vector3PropertyTrack,
      path: `controlPoints.${i}`,
      children: [],
      clips: [{ id: asset.id }],
    }));
    const binding = { id: 'binding', dataType: spec.DataType.ObjectBindingTrack, children: tracks.map(t => ({ id: t.id })), clips: [] };
    const scene: Record<string, unknown> = {
      compositions: [], items: [], images: [], components: [data], miscs: [...assets, ...tracks, binding],
    };
    const preparedScene = new Scene(scene as unknown as spec.JSONScene);

    preparedScene.prepareDefinitions();
    expect(FFDComponent.reduceSceneOrder(scene, 2, 3)).equals(true);
    preparedScene.prepareDefinitions();

    const loadedScene = await new AssetManager().loadScene(preparedScene);
    const loadingEngine = {} as Engine;

    Object.assign(loadingEngine, {
      assetServer: new AssetServer(loadingEngine),
      effectsObjectServer: new EffectsObjectServer(loadingEngine),
    });
    const loadedBinding = loadingEngine.assetServer.withSceneData(loadedScene.objectsDataCache, () =>
      loadingEngine.effectsObjectServer.findObject<TrackAsset>({ id: binding.id }),
    );
    const expectedX = [0, 1.5, 3, 8, 9.5, 11];

    expect(loadedBinding.getChildTracks().length).equals(6);
    loadedBinding.getChildTracks().forEach((track, i) => {
      const playableAsset = track.getClips()[0] as Vector3ropertyPlayableAsset;

      expect(track.parent).equals(loadedBinding);
      expect([playableAsset.start, playableAsset.duration, playableAsset.endBehavior]).deep.equals([2, 3, spec.EndBehavior.destroy]);
      playableAsset.createPlayable();
      const value = playableAsset.curve.getValue(0.5);

      expect(value.x).closeTo(expectedX[i] + 5, 1e-8);
      expect(value.y).closeTo(expectedX[i] + 6, 1e-8);
      expect(value.z).closeTo(expectedX[i] + 7, 1e-8);
    });
  });

  it('selects shader tiers, buckets variants, preserves rectangular capacity, and gracefully disables invalid dimensions', () => {
    expect([MIN_BLOCK_NUM, MAX_BLOCK_NUM]).deep.equals([2, 20]);
    expect(resolveShaderConfig(20, 20, 512)?.maxBlockNum).equals(20);
    expect(resolveShaderConfig(20, 20, 256)?.maxBlockNum).equals(13);
    expect(resolveShaderConfig(20, 20, 128)?.maxBlockNum).equals(9);
    expect(resolveShaderConfig(20, 20, 64)?.maxBlockNum).equals(5);
    expect(resolveShaderConfig(20, 20, 63)).equals(null);
    expect(resolveShaderConfig(1, 5, 512)).equals(null);

    // 变体归档：4×4 与 5×5 共用 (5, 25)，6×6 与 9×9 共用 (9, 81)
    expect(resolveShaderConfig(4, 4, 256)).deep.equals({ targetRowNum: 4, targetColNum: 4, maxBlockNum: 5, maxControlPoints: 25 });
    expect(resolveShaderConfig(5, 5, 256)).deep.equals({ targetRowNum: 5, targetColNum: 5, maxBlockNum: 5, maxControlPoints: 25 });
    expect(resolveShaderConfig(6, 6, 256)).deep.equals({ targetRowNum: 6, targetColNum: 6, maxBlockNum: 9, maxControlPoints: 81 });

    // 非方形容量利用率：4×20(80 点) 在 256 与 128 设备上均无需降阶；在 64 设备上(25 点上限)按比例缩至 2×12
    expect(resolveShaderConfig(4, 20, 256)).deep.equals({ targetRowNum: 4, targetColNum: 20, maxBlockNum: 20, maxControlPoints: 81 });
    expect(resolveShaderConfig(4, 20, 128)).deep.equals({ targetRowNum: 4, targetColNum: 20, maxBlockNum: 20, maxControlPoints: 81 });
    expect(resolveShaderConfig(4, 20, 64)).deep.equals({ targetRowNum: 2, targetColNum: 12, maxBlockNum: 13, maxControlPoints: 25 });
    expect(resolveShaderConfig(10, 20, 256)).deep.equals({ targetRowNum: 9, targetColNum: 18, maxBlockNum: 20, maxControlPoints: 169 });

    // 非法尺寸统一温和禁用，不在 fromData 抛错中断场景加载
    const tooSmall = lattice(1, 3).component;
    const tooLarge = lattice(21, 20).component;

    expect(tooSmall.getLattice().enabled).equals(false);
    expect(tooLarge.getLattice().enabled).equals(false);
    expect(() => tooSmall.setControlPoints(tooSmall.getLattice().points)).throws('Invalid FFD control points.');
    expect(() => tooLarge.setControlPoints(tooLarge.getLattice().points)).throws('Invalid FFD control points.');
  });

  it('adapts high-resolution and rectangular lattices in onStart, skips redundant uniform syncs, and cleans up in onDestroy', () => {
    function createRig (maxVertexUniforms: number, rows: number, cols: number) {
      const rigEngine = createMockEngine(maxVertexUniforms);
      const originalShader = { id: 'original_sprite_shader' } as unknown as Shader;
      const macros = new Map<string, boolean | number>();
      const uniforms = new Map<string, unknown>();
      let uploadCount = 0;
      const material = {
        shader: originalShader,
        enableMacro: (key: string, value: boolean | number = true) => macros.set(key, value),
        disableMacro: (key: string) => macros.delete(key),
        setInt: (name: string, value: number) => uniforms.set(name, value),
        setVector3: (name: string, value: math.Vector3) => uniforms.set(name, value.clone()),
        setVector3Array: (name: string, points: math.Vector3[]) => {
          uploadCount++;
          uniforms.set(name, points.map(p => p.clone()));
        },
      };
      const component = new FFDComponent(rigEngine);
      const controlPoints = Array.from({ length: Math.max(0, Math.floor(rows * cols)) }, (_, i) => {
        const u = cols > 1 ? (i % cols) / (cols - 1) : 0;
        const v = rows > 1 ? Math.floor(i / cols) / (rows - 1) : 0;

        return new Vector3(u - 0.5, v - 0.5, Math.sin(u * Math.PI) * 0.2);
      });

      component.fromData({
        id: component.getInstanceId(),
        dataType: spec.DataType.FFDComponent,
        item: { id: 'sprite' },
        rowNum: rows,
        colNum: cols,
        boundMin: new Vector3(-0.5, -0.5, 0),
        boundMax: new Vector3(0.5, 0.5, 0),
        controlPoints,
      });
      component.item = { components: [component], getComponent: () => ({ material } as unknown as SpriteComponent) } as unknown as VFXItem;

      return { component, material, originalShader, macros, uniforms, getUploadCount: () => uploadCount };
    }

    const highEnd = createRig(512, 20, 20);

    highEnd.component.onStart();
    expect([highEnd.component.getLattice().rows, highEnd.component.getLattice().columns]).deep.equals([20, 20]);
    expect(highEnd.macros.get('MAX_BLOCK_NUM')).equals(20);
    expect(highEnd.macros.get('MAX_CONTROL_POINTS')).equals(400);
    expect(highEnd.component.getMaxControlPoints()).equals(400);
    expect((highEnd.uniforms.get('_ControlPoints') as math.Vector3[]).length).equals(400);

    // 脏标记优化：静态帧 onUpdate 不重复同步；收到动画回调后才重新同步一次
    expect(highEnd.getUploadCount()).equals(1);
    highEnd.component.onUpdate(16);
    highEnd.component.onUpdate(16);
    expect(highEnd.getUploadCount()).equals(1);
    highEnd.component.onApplyAnimationProperties();
    highEnd.component.onUpdate(16);
    expect(highEnd.getUploadCount()).equals(2);
    highEnd.component.onUpdate(16);
    expect(highEnd.getUploadCount()).equals(2);

    const midRange = createRig(256, 20, 20);

    midRange.component.onStart();
    expect([midRange.component.getLattice().rows, midRange.component.getLattice().columns]).deep.equals([13, 13]);
    expect(midRange.macros.get('MAX_BLOCK_NUM')).equals(13);
    expect(midRange.macros.get('MAX_CONTROL_POINTS')).equals(169);
    midRange.component.onDestroy();
    expect(midRange.material.shader).equals(midRange.originalShader);
    expect(midRange.macros.has('MAX_BLOCK_NUM')).equals(false);
    expect(midRange.macros.has('MAX_CONTROL_POINTS')).equals(false);

    // 非方形 4×20 在 256 设备上直接保留原分辨率，在 64 设备上按总点数容限降阶为 2×12
    const rectMid = createRig(256, 4, 20);

    rectMid.component.onStart();
    expect([rectMid.component.getLattice().rows, rectMid.component.getLattice().columns]).deep.equals([4, 20]);
    expect(rectMid.macros.get('MAX_BLOCK_NUM')).equals(20);
    expect(rectMid.macros.get('MAX_CONTROL_POINTS')).equals(81);

    const rectLow = createRig(64, 4, 20);

    rectLow.component.onStart();
    expect([rectLow.component.getLattice().rows, rectLow.component.getLattice().columns]).deep.equals([2, 12]);
    expect(rectLow.macros.get('MAX_BLOCK_NUM')).equals(13);
    expect(rectLow.macros.get('MAX_CONTROL_POINTS')).equals(25);

    const lowTier = createRig(64, 20, 20);

    lowTier.component.onStart();
    expect([lowTier.component.getLattice().rows, lowTier.component.getLattice().columns]).deep.equals([5, 5]);
    expect(lowTier.macros.get('MAX_BLOCK_NUM')).equals(5);
    expect(lowTier.macros.get('MAX_CONTROL_POINTS')).equals(25);

    const disabled = createRig(48, 20, 20);

    expect(disabled.component.getLattice().enabled).equals(false);
    disabled.component.onStart();
    expect(disabled.material.shader).equals(disabled.originalShader);
    expect(disabled.uniforms.size).equals(0);

    const invalidBounds = createRig(256, 21, 20);

    expect(invalidBounds.component.getLattice().enabled).equals(false);
    invalidBounds.component.onStart();
    expect(invalidBounds.material.shader).equals(invalidBounds.originalShader);
    expect(invalidBounds.uniforms.size).equals(0);
  });

  it('reduces multiple FFD components independently without deleting shared assets and fits smooth 20×20 surfaces', () => {
    const first = makeDynamicGroup('a', 5, 5, { xBias: 10, deltaX: 2, siblingTrackId: 'sibling_track' });
    const second = makeDynamicGroup('b', 3, 3, { xBias: 100, deltaX: 2 });
    const sharedAssetId = first.assets[0].id;
    const exclusiveAssetId = first.assets[1].id;

    second.tracks[0].clips = [{ id: sharedAssetId }];
    const siblingTrack = { id: 'sibling_track', dataType: spec.DataType.TrackAsset, children: [], clips: [] };
    const scene: Record<string, unknown> = {
      compositions: [], items: [], images: [],
      components: [
        {
          id: 'comp_multi',
          dataType: spec.DataType.CompositionComponent,
          sceneBindings: [
            { key: { id: first.binding.id }, value: { id: first.ffd.id } },
            { key: { id: second.binding.id }, value: { id: second.ffd.id } },
          ],
        },
        first.ffd, second.ffd,
      ],
      miscs: [siblingTrack, ...first.assets, ...first.tracks, first.binding, ...second.assets, ...second.tracks, second.binding],
    };

    expect(FFDComponent.reduceSceneOrder(scene, 3, 3)).equals(true);
    expect([first.ffd.rowNum, second.ffd.rowNum]).deep.equals([3, 3]);
    expect(first.binding.children[0].id).equals('sibling_track');
    const miscIds = new Set((scene.miscs as Array<{ id: string }>).map(m => m.id));

    expect(miscIds.has(exclusiveAssetId)).equals(false);
    expect(miscIds.has(sharedAssetId)).equals(true);

    const prepared = new Scene(scene as unknown as spec.JSONScene);

    prepared.prepareDefinitions();
    expect(evaluateWithTimeline(prepared.objectsDataCache, first.binding.id, first.ffd.id, [1])[0][0].x).closeTo(11, 1e-6);

    // 20×20 -> 13×13 surface accuracy check via reduceControlPoints
    const source20 = Array.from({ length: 400 }, (_, i) => {
      const u = (i % 20) / 19;
      const v = Math.floor(i / 20) / 19;

      return { x: u + 0.1 * Math.sin(Math.PI * v), y: v + 0.1 * Math.sin(Math.PI * u), z: 0 };
    });
    const reduced13 = reduceControlPoints(source20, 20, 20, 13, 13, 4);
    const origMid = evalBezierPoint(0.37, 0.61, 20, 20, source20);
    const reducedMid = evalBezierPoint(0.37, 0.61, 13, 13, reduced13);

    expect(Math.hypot(reducedMid.x - origMid.x, reducedMid.y - origMid.y)).lessThan(1e-3);

    // 20×20 -> 19×19 high-order Householder QR numerical stability check (bounded control points & tiny surface error)
    const reduced19 = reduceControlPoints(source20, 20, 20, 19, 19, 4);
    const reduced19Mid = evalBezierPoint(0.37, 0.61, 19, 19, reduced19);

    expect(Math.hypot(reduced19Mid.x - origMid.x, reduced19Mid.y - origMid.y)).lessThan(1e-5);
    for (const pt of reduced19) {
      expect(Math.abs(pt.x)).lessThan(2);
      expect(Math.abs(pt.y)).lessThan(2);
    }
  });

  it('preserves static fallback, nonlinear easing, overlapping clip mixing, late starts, and inter-clip gaps', () => {
    // 1. Partial track + ease-in-out Bezier subdivision
    const staticGrid = Array.from({ length: 9 }, (_, i) => ({ x: (i % 3) * 0.5, y: Math.floor(i / 3) * 0.5, z: 0 }));
    const easeInOutX: spec.Vector3CurveData[0] = [
      spec.ValueType.BEZIER_CURVE,
      [[spec.BezierKeyframeType.EASE_OUT, [0, 0, 0.42, 0]], [spec.BezierKeyframeType.EASE_IN, [0.58, 1, 1, 1]]],
    ];
    const partialAsset = {
      id: 'partial_a0', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.freeze,
      curveData: [spec.ValueType.VECTOR3_CURVE, [easeInOutX, zeroCurve, zeroCurve]] as [spec.ValueType.VECTOR3_CURVE, spec.Vector3CurveData],
    };
    const partialTrack = { id: 'partial_t0', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: partialAsset.id }] };
    const partialBinding = { id: 'partial_b', dataType: spec.DataType.ObjectBindingTrack, children: [{ id: partialTrack.id }], clips: [] };
    const partialFFD = { id: 'partial_ffd', dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 3, colNum: 3, boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 }, controlPoints: staticGrid.map(p => ({ ...p })) };
    const partialScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [partialFFD], miscs: [partialAsset, partialTrack, partialBinding] };

    expect(FFDComponent.reduceSceneOrder(partialScene, 2, 2)).equals(true);
    expect(partialFFD.controlPoints[3].x).closeTo(1, 1e-6);
    const partialPrepared = new Scene(partialScene as unknown as spec.JSONScene);

    partialPrepared.prepareDefinitions();
    const expectedQuarter = createValueGetter(partialAsset.curveData).getValue(0.25).x;
    const expectedCorner0 = reduceControlPoints(staticGrid.map((p, i) => (i === 0 ? { x: expectedQuarter, y: 0, z: 0 } : p)), 3, 3, 2, 2, 4)[0].x;

    expect(evaluateWithTimeline(partialPrepared.objectsDataCache, partialBinding.id, partialFFD.id, [0.5])[0][0].x).closeTo(expectedCorner0, 5e-3);

    // 2. Overlapping clips additive mixing (1 + 3 = 4 on [1, 3))
    const overlapA = { id: 'ov_a', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 4, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(1, 1), zeroCurve, zeroCurve]] };
    const overlapB = { id: 'ov_b', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 1, duration: 2, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(3, 3), zeroCurve, zeroCurve]] };
    const overlapTracks = Array.from({ length: 9 }, (_, i) => ({ id: `ov_t_${i}`, dataType: spec.DataType.Vector3PropertyTrack, path: `controlPoints.${i}`, children: [], clips: [{ id: overlapA.id }, { id: overlapB.id }] }));
    const overlapBinding = { id: 'ov_b_track', dataType: spec.DataType.ObjectBindingTrack, children: overlapTracks.map(t => ({ id: t.id })), clips: [] };
    const overlapFFD = { id: 'ov_ffd', dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 3, colNum: 3, boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 }, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
    const overlapScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [overlapFFD], miscs: [overlapA, overlapB, ...overlapTracks, overlapBinding] };

    expect(FFDComponent.reduceSceneOrder(overlapScene, 2, 2)).equals(true);
    const overlapPrepared = new Scene(overlapScene as unknown as spec.JSONScene);

    overlapPrepared.prepareDefinitions();
    const overlapOut = evaluateWithTimeline(overlapPrepared.objectsDataCache, overlapBinding.id, overlapFFD.id, [0.5, 2.0, 3.5]);

    expect(overlapOut[0][0].x).closeTo(1, 1e-12);
    expect(overlapOut[1][0].x).closeTo(4, 1e-12);
    expect(overlapOut[2][0].x).closeTo(1, 1e-12);

    // 3. Late-starting clip (CP8 starts at t=2) & inter-clip gap [1, 2)
    const gap1 = { id: 'g1', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 1, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 5), zeroCurve, zeroCurve]] };
    const gap2 = { id: 'g2', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 2, duration: 1, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(9, 9), zeroCurve, zeroCurve]] };
    const gapTracks = Array.from({ length: 9 }, (_, i) => ({ id: `gt_${i}`, dataType: spec.DataType.Vector3PropertyTrack, path: `controlPoints.${i}`, children: [], clips: i === 8 ? [{ id: gap2.id }] : [{ id: gap1.id }, { id: gap2.id }] }));
    const gapBinding = { id: 'gb', dataType: spec.DataType.ObjectBindingTrack, children: gapTracks.map(t => ({ id: t.id })), clips: [] };
    const gapFFD = { id: 'gffd', dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 3, colNum: 3, boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 }, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
    const gapScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [gapFFD], miscs: [gap1, gap2, ...gapTracks, gapBinding] };

    expect(FFDComponent.reduceSceneOrder(gapScene, 2, 2)).equals(true);
    const gapPrepared = new Scene(gapScene as unknown as spec.JSONScene);

    gapPrepared.prepareDefinitions();
    const gapOut = evaluateWithTimeline(gapPrepared.objectsDataCache, gapBinding.id, gapFFD.id, [0.5, 0.9999, 1.5, 2.5]);

    // Gap [1, 2) holds t=1- state rather than interpolating toward 9; t=2.5 reaches 9
    expect(gapOut[2][0].x).closeTo(gapOut[1][0].x, 1e-4);
    expect(gapOut[3][0].x).closeTo(9, 1e-5);
  });

  it('preserves exact periods, boundaries, and high-frequency cycles for mixed restart, freeze, and destroy clips', () => {
    function buildUniformScene (
      prefix: string,
      clips: Array<{ id: string, start: number, duration: number, endBehavior: spec.EndBehavior, curveData: [spec.ValueType.VECTOR3_CURVE, spec.Vector3CurveData] }>,
    ) {
      const assets = clips.map(c => ({ ...c, dataType: spec.DataType.Vector3PropertyPlayableAsset }));
      const tracks = Array.from({ length: 9 }, (_, i) => ({
        id: `${prefix}_t_${i}`,
        dataType: spec.DataType.Vector3PropertyTrack,
        path: `controlPoints.${i}`,
        children: [],
        clips: assets.map(a => ({ id: a.id })),
      }));
      const binding = { id: `${prefix}_b`, dataType: spec.DataType.ObjectBindingTrack, children: tracks.map(t => ({ id: t.id })), clips: [] };
      const ffd = { id: `${prefix}_ffd`, dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 3, colNum: 3, boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 }, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
      const scene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [ffd], miscs: [...assets, ...tracks, binding] };

      return { scene, bindingId: binding.id, ffdId: ffd.id };
    }

    function compareSourceAndReduced (
      prefix: string,
      clips: Array<{ id: string, start: number, duration: number, endBehavior: spec.EndBehavior, curveData: [spec.ValueType.VECTOR3_CURVE, spec.Vector3CurveData] }>,
      times: number[],
      tolerance = 1e-6,
    ) {
      const source = buildUniformScene(`${prefix}_src`, clips);
      const sourcePrepared = new Scene(source.scene as unknown as spec.JSONScene);

      sourcePrepared.prepareDefinitions();
      const sourceOut = evaluateWithTimeline(sourcePrepared.objectsDataCache, source.bindingId, source.ffdId, times);

      const reduced = buildUniformScene(`${prefix}_red`, clips);

      expect(FFDComponent.reduceSceneOrder(reduced.scene, 2, 2)).equals(true);
      const reducedPrepared = new Scene(reduced.scene as unknown as spec.JSONScene);

      reducedPrepared.prepareDefinitions();
      const reducedOut = evaluateWithTimeline(reducedPrepared.objectsDataCache, reduced.bindingId, reduced.ffdId, times);

      times.forEach((t, idx) => {
        expect(reducedOut[idx][0].x, `${prefix} at t=${t}`).closeTo(sourceOut[idx][0].x, tolerance);
      });

      return { sourceOut, reducedOut };
    }

    // 1. 精确边界对照：1s restart (0->1) + 4s destroy (const 10)，包含精确边界 t=0, 1, 2, 4, 5
    const boundary = compareSourceAndReduced(
      'boundary',
      [
        { id: 'b_rst', start: 0, duration: 1, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 1), zeroCurve, zeroCurve]] },
        { id: 'b_dst', start: 0, duration: 4, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(10, 10), zeroCurve, zeroCurve]] },
      ],
      [0, 0.5, 1, 1.5, 2, 3.5, 4, 4.5, 5, 5.5, 10.5],
    );

    expect(boundary.reducedOut[2][0].x).closeTo(11, 1e-6); // t = 1: time <= duration => 1 + 10 = 11
    expect(boundary.reducedOut[6][0].x).closeTo(0, 1e-6);  // t = 4: destroy 结束且 4 % 1 = 0 => 0
    expect(boundary.reducedOut[8][0].x).closeTo(0, 1e-6);  // t = 5: 5 % 1 = 0 => 0

    // 2. 非整倍大 LCM 周期：1s restart + 1.99s restart，3.99s 与原时间轴完全一致
    const incommensurate = compareSourceAndReduced(
      'lcm199',
      [
        { id: 'r_1', start: 0, duration: 1, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 1), zeroCurve, zeroCurve]] },
        { id: 'r_199', start: 0, duration: 1.99, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 10), zeroCurve, zeroCurve]] },
      ],
      [0, 1, 1.99, 2, 3.99, 10.5, 199, 200.5],
    );

    expect(incommensurate.reducedOut[4][0].x).closeTo(incommensurate.sourceOut[4][0].x, 1e-6);

    // 3. 无限循环小数周期（1/30s restart + freeze）在长时播放（10.51s）下零漂移
    compareSourceAndReduced(
      'fps30',
      [
        { id: 'r_30', start: 0, duration: 1 / 30, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 1), zeroCurve, zeroCurve]] },
        { id: 'f_10', start: 0, duration: 1, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(10, 10), zeroCurve, zeroCurve]] },
      ],
      [0, 1 / 30, 0.5, 1, 10.51, 60.125],
    );

    // 4. 高频 1200 次循环（0.01s restart + 12s destroy）：无截断，10.505s 仍精确为 10.5
    const highFreq = compareSourceAndReduced(
      'highfreq',
      [
        { id: 'r_001', start: 0, duration: 0.01, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 1), zeroCurve, zeroCurve]] },
        { id: 'd_12', start: 0, duration: 12, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(10, 10), zeroCurve, zeroCurve]] },
      ],
      [0, 0.005, 0.01, 10.505, 11.995, 12.005],
    );

    expect(highFreq.reducedOut[3][0].x).closeTo(10.5, 1e-6);

    // 5. freeze(0..1, const 2) + destroy(0..4, const 10): after t=4, destroy contribution disappears
    const fd = compareSourceAndReduced(
      'frzdst',
      [
        { id: 'fd_frz', start: 0, duration: 1, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(2, 2), zeroCurve, zeroCurve]] },
        { id: 'fd_dst', start: 0, duration: 4, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(10, 10), zeroCurve, zeroCurve]] },
      ],
      [0, 1, 2, 4, 5],
    );

    expect(fd.reducedOut[2][0].x).closeTo(12, 1e-6);
    expect(fd.reducedOut[3][0].x).closeTo(2, 1e-6);
    expect(fd.reducedOut[4][0].x).closeTo(2, 1e-6);

    // 6. 跨控制点异周期 + 局部 destroy 结束后保留运行时实际采样状态（粗采样、60fps 与直接跳转对照）
    const cp0Asset = { id: 'xcp_0', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 1, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 1), zeroCurve, zeroCurve]] };
    const cp4Asset = { id: 'xcp_4', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 4), zeroCurve, zeroCurve]] };
    const cp8Asset = { id: 'xcp_8', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 1.99, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 10), zeroCurve, zeroCurve]] };
    const buildCrossScene = (prefix: string, includeCP8 = true, staticCP2 = 3) => {
      const tracks = [
        { id: `${prefix}_t0`, dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: cp0Asset.id }] },
        { id: `${prefix}_t4`, dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.4', children: [], clips: [{ id: cp4Asset.id }] },
      ];

      if (includeCP8) {
        tracks.push({ id: `${prefix}_t8`, dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.8', children: [], clips: [{ id: cp8Asset.id }] });
      }
      const binding = { id: `${prefix}_b`, dataType: spec.DataType.ObjectBindingTrack, children: tracks.map(t => ({ id: t.id })), clips: [] };
      const ffd = {
        id: `${prefix}_ffd`, dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 3, colNum: 3,
        boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 },
        controlPoints: Array.from({ length: 9 }, (_, i) => ({ x: i === 2 ? staticCP2 : 0, y: 0, z: 0 })),
      };
      const assets = includeCP8 ? [cp0Asset, cp4Asset, cp8Asset] : [cp0Asset, cp4Asset];

      return { scene: { compositions: [], items: [], images: [], components: [ffd], miscs: [...assets, ...tracks, binding] } as Record<string, unknown>, bindingId: binding.id, ffdId: ffd.id };
    };
    const reduce3to2 = (pts: readonly { x: number, y: number, z: number }[]) => reduceControlPoints(pts, 3, 3, 2, 2, 4);

    // 6a. 精确复现：CP0 循环 + CP4 两秒 0->4 后 destroy，粗采样 [0, 1, 2, 3] 与直接跳转 [2]、[3]
    const simpleSrc = buildCrossScene('s_src', false, 0);
    const simpleSrcPrepared = new Scene(simpleSrc.scene as unknown as spec.JSONScene);

    simpleSrcPrepared.prepareDefinitions();
    const simpleRed = buildCrossScene('s_red', false, 0);

    expect(FFDComponent.reduceSceneOrder(simpleRed.scene, 2, 2)).equals(true);
    const simpleRedPrepared = new Scene(simpleRed.scene as unknown as spec.JSONScene);

    simpleRedPrepared.prepareDefinitions();

    const coarseTimes = [0, 1, 2, 3];
    const coarseSrc = evaluateWithTimeline(simpleSrcPrepared.objectsDataCache, simpleSrc.bindingId, simpleSrc.ffdId, coarseTimes);
    const coarseRed = evaluateWithTimeline(simpleRedPrepared.objectsDataCache, simpleRed.bindingId, simpleRed.ffdId, coarseTimes);

    coarseTimes.forEach((t, idx) => {
      const expected = reduce3to2(coarseSrc[idx]);

      for (let pi = 0; pi < expected.length; pi++) {
        expect(coarseRed[idx][pi].x, `coarse pt ${pi} at t=${t}`).closeTo(expected[pi].x, 1e-6);
      }
    });
    expect(coarseRed[2][0].x).closeTo(0.163265, 1e-5);
    expect(coarseRed[3][0].x).closeTo(0.163265, 1e-5);

    // 直接跳转至 t=2 / t=3（未经过 t<2），CP4 保持初始静态值 0 而非曲线终点 4
    for (const jumpTime of [2, 3]) {
      const jumpSrc = evaluateWithTimeline(simpleSrcPrepared.objectsDataCache, simpleSrc.bindingId, simpleSrc.ffdId, [jumpTime]);
      const jumpRed = evaluateWithTimeline(simpleRedPrepared.objectsDataCache, simpleRed.bindingId, simpleRed.ffdId, [jumpTime]);
      const expected = reduce3to2(jumpSrc[0]);

      for (let pi = 0; pi < expected.length; pi++) {
        expect(jumpRed[0][pi].x, `direct jump pt ${pi} at t=${jumpTime}`).closeTo(expected[pi].x, 1e-6);
      }
      expect(jumpRed[0][0].x).closeTo(0, 1e-6);
    }

    // 60fps 序列采样（最后一次命中 CP4 为 119/60s 而非 2s）
    const fps60Times = Array.from({ length: 125 }, (_, frame) => frame / 60);
    const fps60Src = evaluateWithTimeline(simpleSrcPrepared.objectsDataCache, simpleSrc.bindingId, simpleSrc.ffdId, fps60Times);
    const fps60Red = evaluateWithTimeline(simpleRedPrepared.objectsDataCache, simpleRed.bindingId, simpleRed.ffdId, fps60Times);

    for (const checkFrame of [119, 120, 124]) {
      const expected = reduce3to2(fps60Src[checkFrame]);

      for (let pi = 0; pi < expected.length; pi++) {
        expect(fps60Red[checkFrame][pi].x, `60fps frame ${checkFrame} pt ${pi}`).closeTo(expected[pi].x, 1e-6);
      }
    }

    // 6b. 跨控制点异周期（1s + 1.99s）+ 局部 destroy + 静态点，不贴近终点采样 [0, 1, 1.99, 2, 3.99, 5]
    const crossSrc = buildCrossScene('xsrc', true, 3);
    const crossSrcPrepared = new Scene(crossSrc.scene as unknown as spec.JSONScene);

    crossSrcPrepared.prepareDefinitions();
    const crossTimes = [0, 1, 1.99, 2, 3.99, 5];
    const crossSrcOut = evaluateWithTimeline(crossSrcPrepared.objectsDataCache, crossSrc.bindingId, crossSrc.ffdId, crossTimes);

    const crossRed = buildCrossScene('xred', true, 3);

    expect(FFDComponent.reduceSceneOrder(crossRed.scene, 2, 2)).equals(true);
    const crossRedPrepared = new Scene(crossRed.scene as unknown as spec.JSONScene);

    crossRedPrepared.prepareDefinitions();
    const crossRedOut = evaluateWithTimeline(crossRedPrepared.objectsDataCache, crossRed.bindingId, crossRed.ffdId, crossTimes);

    crossTimes.forEach((t, idx) => {
      const expectedReduced = reduce3to2(crossSrcOut[idx]);

      for (let pi = 0; pi < expectedReduced.length; pi++) {
        expect(crossRedOut[idx][pi].x, `cross-cp pt ${pi} at t=${t}`).closeTo(expectedReduced[pi].x, 1e-6);
      }
    });
  });

  it('supports repeated reduction on layered FFD, persists layered edits, keeps static initial values, and preserves late-start backward seek', () => {
    // 1. 分层结果二次降阶（20×20 -> 13×13 -> 5×5）播放不报错且数值一致
    const rst20 = { id: 'rr_rst', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 1, endBehavior: spec.EndBehavior.restart, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 1), zeroCurve, zeroCurve]] };
    const dst20 = { id: 'rr_dst', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 4), zeroCurve, zeroCurve]] };
    const tracks20 = [
      { id: 'rr_t0', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: rst20.id }] },
      { id: 'rr_t200', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.200', children: [], clips: [{ id: dst20.id }] },
    ];
    const binding20 = { id: 'rr_b', dataType: spec.DataType.ObjectBindingTrack, children: tracks20.map(t => ({ id: t.id })), clips: [] };
    const ffd20 = {
      id: 'rr_ffd', dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 20, colNum: 20,
      boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 },
      controlPoints: Array.from({ length: 400 }, () => ({ x: 0, y: 0, z: 0 })),
    };
    const scene20: Record<string, unknown> = {
      compositions: [], items: [], images: [],
      components: [
        { id: 'rr_comp', dataType: spec.DataType.CompositionComponent, sceneBindings: [{ key: { id: binding20.id }, value: { id: ffd20.id } }] },
        ffd20,
      ],
      miscs: [rst20, dst20, ...tracks20, binding20],
    };

    expect(FFDComponent.reduceSceneOrder(scene20, 13, 13)).equals(true);
    expect([ffd20.rowNum, ffd20.colNum]).deep.equals([13, 13]);

    const prepared13 = new Scene(scene20 as unknown as spec.JSONScene);

    prepared13.prepareDefinitions();
    const eval13 = evaluateWithTimeline(prepared13.objectsDataCache, binding20.id, ffd20.id, [0, 1, 2, 3]);

    expect(FFDComponent.reduceSceneOrder(scene20, 5, 5)).equals(true);
    expect([ffd20.rowNum, ffd20.colNum]).deep.equals([5, 5]);
    const prepared5 = new Scene(scene20 as unknown as spec.JSONScene);

    prepared5.prepareDefinitions();
    const eval5 = evaluateWithTimeline(prepared5.objectsDataCache, binding20.id, ffd20.id, [0, 1, 2, 3]);

    [0, 1, 2, 3].forEach((t, idx) => {
      const expected5 = reduceControlPoints(eval13[idx], 13, 13, 5, 5, 4);

      expect(eval5[idx][0].x, `re-reduced 5x5 at t=${t}`).closeTo(expected5[0].x, 1e-6);
    });

    // 2. 编辑分层控制点后，重新 fromData(data) 加载不会丢失修改
    const editComp = new FFDComponent(engine);
    const layeredData = prepared5.objectsDataCache.get(ffd20.id) as spec.FFDComponentData;

    editComp.fromData(layeredData);
    const editedPoints = editComp.getLattice().points.map((pt, i) => (i === 0 ? new Vector3(10, pt.y, pt.z) : pt));

    editComp.setControlPoints(editedPoints);
    expect(editComp.getLattice().points[0].x).equals(10);

    const reloadedComp = new FFDComponent(engine);

    reloadedComp.fromData(layeredData);
    expect(reloadedComp.getLattice().points[0].x).equals(10);

    // 3. 单层初值不被 t=0 动画首样本覆盖：静态全零 + [0, 2) destroy(10)，直接跳到 t=3 应保持 0 而非 10
    const dstOnly = { id: 'init_dst', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.destroy, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(10, 10), zeroCurve, zeroCurve]] };
    const initTracks = Array.from({ length: 9 }, (_, i) => ({ id: `init_t_${i}`, dataType: spec.DataType.Vector3PropertyTrack, path: `controlPoints.${i}`, children: [], clips: [{ id: dstOnly.id }] }));
    const initBinding = { id: 'init_b', dataType: spec.DataType.ObjectBindingTrack, children: initTracks.map(t => ({ id: t.id })), clips: [] };
    const initFFD = { id: 'init_ffd', dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 3, colNum: 3, boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 }, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
    const initScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [initFFD], miscs: [dstOnly, ...initTracks, initBinding] };

    expect(FFDComponent.reduceSceneOrder(initScene, 2, 2)).equals(true);
    expect(initFFD.controlPoints[0].x).equals(0);
    const initPrepared = new Scene(initScene as unknown as spec.JSONScene);

    initPrepared.prepareDefinitions();
    expect(evaluateWithTimeline(initPrepared.objectsDataCache, initBinding.id, initFFD.id, [3])[0][0].x).equals(0);

    // 4. 晚启动片段倒退到开始前 [0, 3, 1]：t=1 保留 t=3 采样状态，与原时间线一致
    const earlyClip = { id: 'ls_early', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 5, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(1, 1), zeroCurve, zeroCurve]] };
    const lateClip = { id: 'ls_late', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 2, duration: 3, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(9, 9), zeroCurve, zeroCurve]] };
    const buildLateScene = (prefix: string) => {
      const tracks = [
        { id: `${prefix}_t0`, dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: earlyClip.id }] },
        { id: `${prefix}_t8`, dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.8', children: [], clips: [{ id: lateClip.id }] },
      ];
      const binding = { id: `${prefix}_b`, dataType: spec.DataType.ObjectBindingTrack, children: tracks.map(t => ({ id: t.id })), clips: [] };
      const ffd = { id: `${prefix}_ffd`, dataType: spec.DataType.FFDComponent, item: { id: 's' }, rowNum: 3, colNum: 3, boundMin: { x: 0, y: 0, z: 0 }, boundMax: { x: 1, y: 1, z: 0 }, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };

      return { scene: { compositions: [], items: [], images: [], components: [ffd], miscs: [earlyClip, lateClip, ...tracks, binding] } as Record<string, unknown>, bindingId: binding.id, ffdId: ffd.id };
    };
    const lateSrc = buildLateScene('ls_src');
    const lateSrcPrepared = new Scene(lateSrc.scene as unknown as spec.JSONScene);

    lateSrcPrepared.prepareDefinitions();
    const lateRed = buildLateScene('ls_red');

    expect(FFDComponent.reduceSceneOrder(lateRed.scene, 2, 2)).equals(true);
    const lateRedPrepared = new Scene(lateRed.scene as unknown as spec.JSONScene);

    lateRedPrepared.prepareDefinitions();
    const backwardTimes = [0, 3, 1];
    const lateSrcOut = evaluateWithTimeline(lateSrcPrepared.objectsDataCache, lateSrc.bindingId, lateSrc.ffdId, backwardTimes);
    const lateRedOut = evaluateWithTimeline(lateRedPrepared.objectsDataCache, lateRed.bindingId, lateRed.ffdId, backwardTimes);

    backwardTimes.forEach((t, idx) => {
      const expected = reduceControlPoints(lateSrcOut[idx], 3, 3, 2, 2, 4);

      for (let pi = 0; pi < expected.length; pi++) {
        expect(lateRedOut[idx][pi].x, `late-start backward pt ${pi} at t=${t}`).closeTo(expected[pi].x, 1e-6);
      }
    });
    // t=1 倒退后仍保留 t=3 时写入的状态，而非归回 t=0 的状态
    expect(lateRedOut[2][3].x).closeTo(lateRedOut[1][3].x, 1e-6);
    expect(lateRedOut[2][3].x).greaterThan(lateRedOut[0][3].x + 1);
  });

  it('preserves legacy clip format on pre-3.9 raw JSON (3.5/3.7/3.8) so AssetManager migration succeeds', async () => {
    const expectedX = [0, 1.5, 3, 8, 9.5, 11];

    for (const version of ['3.5', '3.7', '3.8']) {
      const { data } = lattice(3, 4);
      const legacyAssets = data.controlPoints.map((point, i) => ({
        id: `legacy_${version}_asset_${i}`,
        dataType: spec.DataType.Vector3PropertyPlayableAsset,
        curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(point.x, point.x + 10), lineCurve(point.y, point.y + 10), lineCurve(point.z, point.z + 10)]],
      }));
      const legacyTracks = legacyAssets.map((asset, i) => ({
        id: `legacy_${version}_track_${i}`,
        dataType: spec.DataType.Vector3PropertyTrack,
        path: `controlPoints.${i}`,
        children: [],
        clips: [{ start: 1, duration: 4, endBehavior: spec.EndBehavior.freeze, asset: { id: asset.id } }],
      }));
      const binding = {
        id: `legacy_${version}_binding`,
        dataType: spec.DataType.ObjectBindingTrack,
        children: legacyTracks.map(t => ({ id: t.id })),
        clips: [],
      };
      const rawLegacyScene: Record<string, unknown> = {
        version,
        type: 'ge',
        plugins: [],
        images: [],
        fonts: [],
        bins: [],
        textures: [],
        materials: [],
        shaders: [],
        geometries: [],
        animations: [],
        compositions: [{ id: `comp_${version}`, name: 'legacy', duration: 5, endBehavior: spec.EndBehavior.freeze, components: [{ id: `comp_comp_${version}` }] }],
        items: [],
        components: [
          {
            id: `comp_comp_${version}`,
            item: { id: `comp_${version}` },
            dataType: spec.DataType.CompositionComponent,
            items: [],
            sceneBindings: [{ key: { id: binding.id }, value: { id: data.id } }],
          },
          data,
        ],
        miscs: [...legacyAssets, ...legacyTracks, binding],
        compositionId: `comp_${version}`,
      };

      expect(FFDComponent.reduceSceneOrder(rawLegacyScene, 2, 3)).equals(true);
      const rebuiltTracks = (rawLegacyScene.miscs as Array<{ dataType: spec.DataType, clips?: Array<Record<string, unknown>> }>)
        .filter(m => m.dataType === spec.DataType.Vector3PropertyTrack);

      expect(rebuiltTracks.length).equals(6);
      expect(rebuiltTracks[0].clips?.[0]).to.have.property('asset');

      const loadedScene = await new AssetManager().loadScene(rawLegacyScene as unknown as spec.JSONScene);
      const evaluated = evaluateWithTimeline(loadedScene.objectsDataCache, binding.id, data.id, [3]);

      evaluated[0].forEach((point, i) => {
        expect(point.x).closeTo(expectedX[i] + 5, 1e-6);
        expect(point.y).closeTo(expectedX[i] + 6, 1e-6);
        expect(point.z).closeTo(expectedX[i] + 7, 1e-6);
      });
    }
  });

  it('handles LINE channels, unsupported/direct/duplicate tracks, non-finite sampleMultiplier, layered edit cancel, and fromData macro updates', () => {
    const zeroLine = [spec.ValueType.LINE, [[0, 0], [1, 0]]];

    // 1. ValueType.LINE 通道应保留中间折点（u=0.25）而非把时间当关键帧类型解析错乱
    const lineAsset = {
      id: 'line_ch_asset',
      dataType: spec.DataType.Vector3PropertyPlayableAsset,
      start: 0,
      duration: 4,
      endBehavior: spec.EndBehavior.freeze,
      curveData: [spec.ValueType.VECTOR3_CURVE, [
        [spec.ValueType.LINE, [[0, 0], [0.25, 10], [1, 10]]],
        zeroLine,
        zeroLine,
      ]],
    };
    const lineTracks = Array.from({ length: 9 }, (_, i) => ({
      id: `line_t_${i}`,
      dataType: spec.DataType.Vector3PropertyTrack,
      path: `controlPoints.${i}`,
      children: [],
      clips: [{ id: lineAsset.id }],
    }));
    const lineBinding = { id: 'line_b', dataType: spec.DataType.ObjectBindingTrack, children: lineTracks.map(t => ({ id: t.id })), clips: [] };
    const lineFFD = {
      id: 'line_ffd',
      dataType: spec.DataType.FFDComponent,
      item: { id: 's' },
      rowNum: 3,
      colNum: 3,
      boundMin: { x: 0, y: 0, z: 0 },
      boundMax: { x: 1, y: 1, z: 0 },
      controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })),
    };
    const lineScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [lineFFD], miscs: [lineAsset, ...lineTracks, lineBinding] };

    expect(FFDComponent.reduceSceneOrder(lineScene, 2, 2)).equals(true);
    const linePrepared = new Scene(lineScene as unknown as spec.JSONScene);

    linePrepared.prepareDefinitions();
    const lineOut = evaluateWithTimeline(linePrepared.objectsDataCache, lineBinding.id, lineFFD.id, [0, 1, 4]);

    expect(lineOut[0][0].x).closeTo(0, 1e-6);
    expect(lineOut[1][0].x).closeTo(10, 1e-6);
    expect(lineOut[2][0].x).closeTo(10, 1e-6);

    // 2. FloatPropertyTrack（如 controlPoints.8.x）安全跳过降阶，不破坏晶格尺寸
    const floatTrack = { id: 'flt_t', dataType: spec.DataType.FloatPropertyTrack, path: 'controlPoints.8.x', children: [], clips: [] };
    const floatBinding = { id: 'flt_b', dataType: spec.DataType.ObjectBindingTrack, children: [{ id: floatTrack.id }], clips: [] };
    const floatFFD = { ...lineFFD, id: 'flt_ffd', rowNum: 3, colNum: 3, controlPoints: Array.from({ length: 9 }, () => ({ x: 1, y: 2, z: 0 })) };
    const floatScene: Record<string, unknown> = {
      compositions: [],
      items: [],
      images: [],
      components: [
        { id: 'flt_comp', dataType: spec.DataType.CompositionComponent, sceneBindings: [{ key: { id: floatBinding.id }, value: { id: floatFFD.id } }] },
        floatFFD,
      ],
      miscs: [floatTrack, floatBinding],
    };

    expect(FFDComponent.reduceSceneOrder(floatScene, 2, 2)).equals(false);
    expect(floatFFD.rowNum).equals(3);
    expect(floatFFD.controlPoints.length).equals(9);

    // 3. sceneBindings 直接绑定 Vector3PropertyTrack（无 ObjectBindingTrack 包装）也能识别并重建
    const directAsset = {
      id: 'dir_asset',
      dataType: spec.DataType.Vector3PropertyPlayableAsset,
      start: 0,
      duration: 2,
      endBehavior: spec.EndBehavior.freeze,
      curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 6), zeroCurve, zeroCurve]],
    };
    const directTracks = Array.from({ length: 9 }, (_, i) => ({
      id: `dir_t_${i}`,
      dataType: spec.DataType.Vector3PropertyTrack,
      path: `controlPoints.${i}`,
      children: [],
      clips: [{ id: directAsset.id }],
    }));
    const directTimeline = { id: 'dir_tl', dataType: spec.DataType.TimelineAsset, tracks: directTracks.map(t => ({ id: t.id })) };
    const directFFD = { ...lineFFD, id: 'dir_ffd', rowNum: 3, colNum: 3, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
    const directCompComp = {
      id: 'dir_comp',
      dataType: spec.DataType.CompositionComponent,
      sceneBindings: directTracks.map(t => ({ key: { id: t.id }, value: { id: directFFD.id } })),
    };
    const directScene: Record<string, unknown> = {
      compositions: [],
      items: [],
      images: [],
      components: [directCompComp, directFFD],
      miscs: [directAsset, ...directTracks, directTimeline],
    };

    expect(FFDComponent.reduceSceneOrder(directScene, 2, 2)).equals(true);
    expect(directFFD.rowNum).equals(2);
    expect(directTimeline.tracks.length).equals(4);
    expect(directCompComp.sceneBindings.length).equals(4);

    // 4. 多条轨道重复绑定同一控制点路径时跳过降阶，避免覆盖语义变成叠加求和
    const dupA = { id: 'dup_a', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(1, 1), zeroCurve, zeroCurve]] };
    const dupB = { id: 'dup_b', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(3, 3), zeroCurve, zeroCurve]] };
    const dupTracks = [
      { id: 'dup_t1', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: dupA.id }] },
      { id: 'dup_t2', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: dupB.id }] },
    ];
    const dupBinding = { id: 'dup_bind', dataType: spec.DataType.ObjectBindingTrack, children: dupTracks.map(t => ({ id: t.id })), clips: [] };
    const dupFFD = { ...lineFFD, id: 'dup_ffd', rowNum: 3, colNum: 3, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
    const dupScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [dupFFD], miscs: [dupA, dupB, ...dupTracks, dupBinding] };

    expect(FFDComponent.reduceSceneOrder(dupScene, 2, 2)).equals(false);
    expect(dupFFD.rowNum).equals(3);

    // 5. 非有限 sampleMultiplier（NaN / Infinity）回退默认值而非产生全零或抛错
    for (const badMultiplier of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const constFFD = {
        ...lineFFD,
        id: `nan_ffd_${String(badMultiplier)}`,
        rowNum: 3,
        colNum: 3,
        controlPoints: Array.from({ length: 9 }, () => ({ x: 5, y: 7, z: 2 })),
      };
      const constScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [constFFD], miscs: [] };

      expect(FFDComponent.reduceSceneOrder(constScene, 2, 2, { sampleMultiplier: badMultiplier })).equals(true);
      constFFD.controlPoints.forEach(pt => {
        expect(pt.x).closeTo(5, 1e-6);
        expect(pt.y).closeTo(7, 1e-6);
        expect(pt.z).closeTo(2, 1e-6);
      });
    }

    // 6. 多层降阶态编辑后取消（通过 setControlPoints 恢复原总值）应保留其余层状态
    const layerCancelData = {
      ...lattice(2, 2).data,
      reducedLayers: [
        Array.from({ length: 4 }, () => new Vector3(1, 0, 0)),
        Array.from({ length: 4 }, () => new Vector3(2, 0, 0)),
      ],
    } as spec.FFDComponentData;
    const cancelComp = new FFDComponent(engine);

    cancelComp.fromData(layerCancelData);
    expect(cancelComp.getLattice().points[0].x).closeTo(3, 1e-6);
    const beforePts = cancelComp.getLattice().points;
    const editedPts = beforePts.map((p, i) => (i === 0 ? new Vector3(8, p.y, p.z) : p.clone()));

    cancelComp.setControlPoints(editedPts);
    expect(cancelComp.getLattice().points[0].x).closeTo(8, 1e-6);
    cancelComp.setControlPoints(beforePts);
    // 模拟下一帧首层被动画再次写回 1，第二层应仍保持 2，合成结果为 3
    const internalLayers = (cancelComp as unknown as { reducedLayers: math.Vector3[][] }).reducedLayers;

    expect(internalLayers[1][0].x).closeTo(2, 1e-6);
    internalLayers[0][0].set(1, 0, 0);
    cancelComp.onApplyAnimationProperties();
    expect(cancelComp.getLattice().points[0].x).closeTo(3, 1e-6);

    // 7. 已启动组件再次 fromData 改变维度时应重新计算 Shader 宏容量
    const highEngine = createMockEngine(512);
    const macros = new Map<string, number>();
    const originalShader = {} as Shader;
    const mockMaterial = {
      shader: originalShader,
      enableMacro: (name: string, val: number) => macros.set(name, val),
      disableMacro: (name: string) => macros.delete(name),
      setInt: () => {},
      setVector3: () => {},
      setVector3Array: () => {},
    };
    const mockSprite = { material: mockMaterial } as unknown as SpriteComponent;
    const mockItem = { components: [], getComponent: () => mockSprite } as unknown as VFXItem;

    (highEngine.effectsObjectServer as unknown as { findObject: () => unknown }).findObject = () => mockItem;
    const resizeFFD = new FFDComponent(highEngine);

    resizeFFD.fromData(lattice(5, 5).data);
    resizeFFD.onStart();
    expect(resizeFFD.getMaxBlockNum()).equals(5);
    expect(resizeFFD.getMaxControlPoints()).equals(25);
    expect(macros.get('MAX_BLOCK_NUM')).equals(5);
    expect(macros.get('MAX_CONTROL_POINTS')).equals(25);

    resizeFFD.fromData(lattice(13, 13).data);
    expect(resizeFFD.getMaxBlockNum()).equals(13);
    expect(resizeFFD.getMaxControlPoints()).equals(169);
    expect(macros.get('MAX_BLOCK_NUM')).equals(13);
    expect(macros.get('MAX_CONTROL_POINTS')).equals(169);

    resizeFFD.onDestroy();

    // 8. Loader 因不支持轨道跳过降阶时，低配设备 onStart 应禁用 FFD 并保留完整 controlPoints 而非截短
    const lowEngine = createMockEngine(128);
    const lowMacros = new Map<string, number>();
    const lowShader = {} as Shader;
    const lowMaterial = {
      shader: lowShader,
      enableMacro: (name: string, val: number) => lowMacros.set(name, val),
      disableMacro: (name: string) => lowMacros.delete(name),
      setInt: () => {},
      setVector3: () => {},
      setVector3Array: () => {},
    };
    const lowSprite = { material: lowMaterial } as unknown as SpriteComponent;
    const lowItem = { components: [], getComponent: () => lowSprite } as unknown as VFXItem;

    (lowEngine.effectsObjectServer as unknown as { findObject: () => unknown }).findObject = () => lowItem;
    const skipFFDData = {
      id: 'skip_13_ffd',
      dataType: spec.DataType.FFDComponent,
      item: { id: 's' },
      rowNum: 13,
      colNum: 13,
      boundMin: { x: 0, y: 0, z: 0 },
      boundMax: { x: 1, y: 1, z: 0 },
      controlPoints: Array.from({ length: 169 }, (_, i) => ({ x: i, y: 0, z: 0 })),
    };
    const skipFloatTrack = { id: 'skip_flt', dataType: spec.DataType.FloatPropertyTrack, path: 'controlPoints.168.x', children: [], clips: [] };
    const skipBinding = { id: 'skip_b', dataType: spec.DataType.ObjectBindingTrack, children: [{ id: skipFloatTrack.id }], clips: [] };
    const skipScene = new Scene({
      compositions: [],
      items: [],
      images: [],
      components: [
        { id: 'skip_comp', dataType: spec.DataType.CompositionComponent, sceneBindings: [{ key: { id: skipBinding.id }, value: { id: skipFFDData.id } }] },
        skipFFDData,
      ],
      miscs: [skipFloatTrack, skipBinding],
    } as unknown as spec.JSONScene);

    skipScene.prepareDefinitions();
    PluginSystem.getPlugins().find(plugin => plugin.name === 'ffd')!.onCompositionCreating(
      { engine: lowEngine } as unknown as Composition,
      skipScene,
    );
    const cachedSkipData = skipScene.objectsDataCache.get(skipFFDData.id) as spec.FFDComponentData;
    const skipComp = new FFDComponent(lowEngine);

    skipComp.fromData(cachedSkipData);
    skipComp.onStart();
    expect(skipComp.getLattice().enabled).equals(false);
    expect(skipComp.getLattice().rows).equals(13);
    expect(skipComp.getLattice().columns).equals(13);
    expect(skipComp.getLattice().points.length).equals(169);
    expect(lowMaterial.shader).equals(lowShader);

    // 9. 子轨道同时在父 ObjectBindingTrack 和 sceneBindings 直绑指向同一 FFD 时，降阶后应清理悬空直绑
    const bothAsset = { id: 'both_a', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(0, 4), zeroCurve, zeroCurve]] };
    const bothTrack0 = { id: 'both_t0', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: bothAsset.id }] };
    const bothTrack1 = { id: 'both_t1', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.1', children: [], clips: [{ id: bothAsset.id }] };
    const bothBinding = { id: 'both_b', dataType: spec.DataType.ObjectBindingTrack, children: [{ id: bothTrack0.id }, { id: bothTrack1.id }], clips: [] };
    const bothFFD = { ...lineFFD, id: 'both_ffd', rowNum: 3, colNum: 3, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
    const bothComp = {
      id: 'both_comp',
      dataType: spec.DataType.CompositionComponent,
      sceneBindings: [
        { key: { id: bothBinding.id }, value: { id: bothFFD.id } },
        { key: { id: bothTrack0.id }, value: { id: bothFFD.id } },
      ],
    };
    const bothScene: Record<string, unknown> = { compositions: [], items: [], images: [], components: [bothComp, bothFFD], miscs: [bothAsset, bothTrack0, bothTrack1, bothBinding] };

    expect(FFDComponent.reduceSceneOrder(bothScene, 2, 2)).equals(true);
    expect(bothComp.sceneBindings.some(b => b.key.id === bothTrack0.id)).equals(false);
    expect(bothComp.sceneBindings.some(b => b.key.id === bothBinding.id)).equals(true);
    expect(bothBinding.children.length).equals(4);

    // 10. 父 ObjectBindingTrack 下的子轨道若被 sceneBindings 显式绑定到另一个 FFD，不得被第一个 FFD 收集或删除
    const claimAssetA = { id: 'clm_a', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(1, 1), zeroCurve, zeroCurve]] };
    const claimAssetB = { id: 'clm_b', dataType: spec.DataType.Vector3PropertyPlayableAsset, start: 0, duration: 2, endBehavior: spec.EndBehavior.freeze, curveData: [spec.ValueType.VECTOR3_CURVE, [lineCurve(9, 9), zeroCurve, zeroCurve]] };
    const claimTrackA = { id: 'clm_ta', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: claimAssetA.id }] };
    const claimTrackOverrideB = { id: 'clm_tb', dataType: spec.DataType.Vector3PropertyTrack, path: 'controlPoints.0', children: [], clips: [{ id: claimAssetB.id }] };
    const claimBindingA = { id: 'clm_bind_a', dataType: spec.DataType.ObjectBindingTrack, children: [{ id: claimTrackA.id }, { id: claimTrackOverrideB.id }], clips: [] };
    const claimFFDA = { ...lineFFD, id: 'clm_ffd_a', rowNum: 3, colNum: 3, controlPoints: Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0 })) };
    const claimFFDB = { ...lineFFD, id: 'clm_ffd_b', rowNum: 2, colNum: 2, controlPoints: Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0 })) };
    const claimComp = {
      id: 'clm_comp',
      dataType: spec.DataType.CompositionComponent,
      sceneBindings: [
        { key: { id: claimBindingA.id }, value: { id: claimFFDA.id } },
        { key: { id: claimTrackOverrideB.id }, value: { id: claimFFDB.id } },
      ],
    };
    const claimScene: Record<string, unknown> = {
      compositions: [],
      items: [],
      images: [],
      components: [claimComp, claimFFDA, claimFFDB],
      miscs: [claimAssetA, claimAssetB, claimTrackA, claimTrackOverrideB, claimBindingA],
    };

    expect(FFDComponent.reduceSceneOrder(claimScene, 2, 2)).equals(true);
    expect(claimFFDA.rowNum).equals(2);
    expect((claimScene.miscs as Array<{ id: string }>).some(m => m.id === claimTrackOverrideB.id)).equals(true);
    expect(claimBindingA.children.some(c => c.id === claimTrackOverrideB.id)).equals(true);
    expect(claimComp.sceneBindings.some(b => b.key.id === claimTrackOverrideB.id && b.value.id === claimFFDB.id)).equals(true);
  });
});
