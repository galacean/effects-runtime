import type { Composition } from '@galacean/effects';
import { AssetManager, Player, spec } from '@galacean/effects';
import '@galacean/effects-plugin-multimedia';
import '@galacean/effects-plugin-ffd';
import {
  FFDComponent,
  MAX_BLOCK_NUM,
  MIN_BLOCK_NUM,
  resolveShaderConfig,
} from '@galacean/effects-plugin-ffd';

interface SceneEntry {
  name: string,
  url: string,
}

interface FFDGridMeta {
  maxRow: number,
  maxCol: number,
  totalControlPoints: number,
  gridsLabel: string,
}

interface CachedSceneData {
  jsonScene: spec.JSONScene,
  meta: FFDGridMeta,
}

const SCENE_LIST: SceneEntry[] = [
  { name: '动态 FFD', url: 'https://mdn.alipayobjects.com/mars/afts/file/A*TolnQb9yQ50AAAAAReAAAAgAelB4AQ' },
  { name: '静态 FFD', url: 'https://mdn.alipayobjects.com/mars/afts/file/A*SLOrTZiph74AAAAAQJAAAAgAelB4AQ' },
];

const GPU_TIER_UNIFORMS = [512, 256, 128, 64] as const;

const containerOriginal = document.getElementById('J-container-original')!;
const containerReduced = document.getElementById('J-container-reduced')!;
const viewportsEl = document.getElementById('J-viewports')!;
const gpuInfoEl = document.getElementById('J-gpu-info')!;
const origGridBadge = document.getElementById('J-orig-grid')!;
const reducedGridBadge = document.getElementById('J-reduced-grid')!;
const reducedSavingBadge = document.getElementById('J-reduced-saving')!;
const metricPointsEl = document.getElementById('J-metric-points')!;
const metricTimeEl = document.getElementById('J-metric-time')!;
const errorMsgEl = document.getElementById('J-error-msg')!;

const btnModeSplit = document.getElementById('btn-mode-split') as HTMLButtonElement;
const btnModeSingle = document.getElementById('btn-mode-single') as HTMLButtonElement;
const btnTogglePlay = document.getElementById('btn-toggle-play') as HTMLButtonElement;
const btnReplay = document.getElementById('btn-replay') as HTMLButtonElement;
const timelineSlider = document.getElementById('J-timeline') as HTMLInputElement;
const timelineTimeEl = document.getElementById('J-timeline-time')!;
const speedButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.speed-btn'));

const btnDynamic = document.getElementById('btn-dynamic') as HTMLButtonElement;
const btnStatic = document.getElementById('btn-static') as HTMLButtonElement;
const sceneButtons = [btnDynamic, btnStatic];
const tierButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tier-btn'));
const presetButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#J-presets .chip'));

const chkSyncAxes = document.getElementById('chk-sync-axes') as HTMLInputElement;
const sliderRow = document.getElementById('slider-row') as HTMLInputElement;
const inputRow = document.getElementById('input-row') as HTMLInputElement;
const sliderCol = document.getElementById('slider-col') as HTMLInputElement;
const inputCol = document.getElementById('input-col') as HTMLInputElement;
const btnApply = document.getElementById('btn-apply') as HTMLButtonElement;

const sceneCache = new Map<string, CachedSceneData>();

let playerOriginal: Player;
let playerReduced: Player;
let compOriginal: Composition | null = null;
let compReduced: Composition | null = null;
let currentSceneIndex = 0;
let activeTierUniforms: number | null = null;
let isPlaying = true;
let isLoading = false;
let isScrubbing = false;
let playbackSpeed = 1;
let duration = 0;
let lastFrameTime = 0;
let loadToken = 0;

function clampDimension (value: number): number {
  if (!Number.isFinite(value)) {
    return MIN_BLOCK_NUM;
  }

  return Math.min(MAX_BLOCK_NUM, Math.max(MIN_BLOCK_NUM, Math.round(value)));
}

function readTargetDimensions (): { row: number, col: number } {
  const row = clampDimension(parseInt(inputRow.value, 10));
  const col = clampDimension(parseInt(inputCol.value, 10));

  setTargetInputs(row, col);

  return { row, col };
}

function setTargetInputs (row: number, col: number) {
  const r = clampDimension(row);
  const c = clampDimension(col);

  inputRow.value = String(r);
  sliderRow.value = String(r);
  inputCol.value = String(c);
  sliderCol.value = String(c);
  updatePresetHighlight(r, c);
}

function showError (message: string | null) {
  errorMsgEl.textContent = message ?? '';
  errorMsgEl.classList.toggle('visible', Boolean(message));
}

function setControlsDisabled (disabled: boolean) {
  btnApply.disabled = disabled;
  sceneButtons.forEach(btn => { btn.disabled = disabled; });
  tierButtons.forEach(btn => { btn.disabled = disabled; });
  presetButtons.forEach(btn => { btn.disabled = disabled; });
}

function inspectSceneFFD (jsonScene: spec.JSONScene): FFDGridMeta {
  const components = (jsonScene.components ?? []) as unknown as Array<Record<string, unknown>>;
  const ffdComponents = components.filter(c => c.dataType === spec.DataType.FFDComponent);

  let maxRow = 0;
  let maxCol = 0;
  let totalControlPoints = 0;
  const gridLabels: string[] = [];

  for (const comp of ffdComponents) {
    const row = typeof comp.rowNum === 'number' ? comp.rowNum : 0;
    const col = typeof comp.colNum === 'number' ? comp.colNum : 0;

    if (row > maxRow) { maxRow = row; }
    if (col > maxCol) { maxCol = col; }
    totalControlPoints += row * col;
    gridLabels.push(`${row}×${col}`);
  }

  const uniqueGrids = Array.from(new Set(gridLabels));

  return {
    maxRow,
    maxCol,
    totalControlPoints,
    gridsLabel: uniqueGrids.length > 0 ? uniqueGrids.join(', ') : '-',
  };
}

function updateTierPreviews (meta: FFDGridMeta) {
  for (const uniforms of GPU_TIER_UNIFORMS) {
    const previewEl = document.querySelector<HTMLElement>(`[data-tier-preview="${uniforms}"]`);

    if (!previewEl) { continue; }
    if (meta.maxRow < MIN_BLOCK_NUM || meta.maxCol < MIN_BLOCK_NUM) {
      previewEl.textContent = '-';
      continue;
    }

    const config = resolveShaderConfig(meta.maxRow, meta.maxCol, uniforms);

    previewEl.textContent = config ? `${config.targetRowNum}×${config.targetColNum}` : '-';
  }
}

function updateTierHighlight () {
  tierButtons.forEach(btn => {
    btn.classList.toggle('active', activeTierUniforms === Number(btn.dataset.uniforms));
  });
}

function updatePresetHighlight (row: number, col: number) {
  const cached = sceneCache.get(SCENE_LIST[currentSceneIndex].url);

  presetButtons.forEach(btn => {
    if (btn.dataset.preset === 'original') {
      btn.classList.toggle('active', Boolean(cached && cached.meta.maxRow === row && cached.meta.maxCol === col));

      return;
    }
    btn.classList.toggle('active', Number(btn.dataset.row) === row && Number(btn.dataset.col) === col);
  });
}

function updateSceneButtons () {
  sceneButtons.forEach((btn, idx) => {
    btn.classList.toggle('active', idx === currentSceneIndex);
  });
}

function updatePlayButton () {
  btnTogglePlay.textContent = isPlaying ? '暂停' : '继续';
}

function formatTimeRange (cur: number, total: number): string {
  return `${Math.max(0, cur).toFixed(2)} / ${Math.max(0, total).toFixed(2)}s`;
}

function syncTimelineUI () {
  if (!compOriginal || duration <= 0 || isScrubbing) {
    return;
  }
  const rawTime = compOriginal.time;
  const displayTime = rawTime > duration ? rawTime % duration : rawTime;

  timelineSlider.value = String(Math.min(duration, Math.max(0, displayTime)));
  timelineTimeEl.textContent = formatTimeRange(displayTime, duration);
}

async function fetchCachedScene (url: string): Promise<CachedSceneData> {
  const hit = sceneCache.get(url);

  if (hit) {
    return hit;
  }

  const assetManager = new AssetManager();
  const loadedScene = await assetManager.loadScene(url);
  const jsonScene = structuredClone(loadedScene.jsonScene);
  const meta = inspectSceneFFD(jsonScene);
  const cached: CachedSceneData = { jsonScene, meta };

  sceneCache.set(url, cached);

  return cached;
}

function syncBothToTime (targetTime: number, resumeAfter: boolean) {
  const clampedTime = duration > 0 ? Math.min(duration, Math.max(0, targetTime)) : 0;

  playerOriginal.gotoAndStop(clampedTime);
  playerReduced.gotoAndStop(clampedTime);

  if (resumeAfter) {
    compOriginal?.resume();
    compReduced?.resume();
    lastFrameTime = 0;
    isPlaying = true;
  } else {
    isPlaying = false;
  }

  updatePlayButton();
  timelineSlider.value = String(clampedTime);
  timelineTimeEl.textContent = formatTimeRange(clampedTime, duration);
}

async function loadComparison (options: { reloadOriginal: boolean, keepCurrentTime?: boolean }) {
  const token = ++loadToken;
  const { url } = SCENE_LIST[currentSceneIndex];
  const { row: targetRow, col: targetCol } = readTargetDimensions();
  const savedTime = options.keepCurrentTime && compOriginal && duration > 0
    ? (compOriginal.time > duration ? compOriginal.time % duration : compOriginal.time)
    : 0;
  const wasPlaying = isPlaying;

  isLoading = true;
  setControlsDisabled(true);
  showError(null);

  try {
    const cached = await fetchCachedScene(url);

    if (token !== loadToken) { return; }

    const { meta } = cached;

    updateTierPreviews(meta);
    updatePresetHighlight(targetRow, targetCol);

    if (options.reloadOriginal || !compOriginal) {
      compOriginal = null;
      playerOriginal.destroyCurrentCompositions();
      const origJson = structuredClone(cached.jsonScene);
      const loadedOriginal = await playerOriginal.loadScene(origJson, { autoplay: false, reusable: true });

      // SceneServer.loadScene 会调用 engine.ticker?.start()，立即暂停避免双倍驱动。
      playerOriginal.ticker?.pause();
      if (token !== loadToken) {
        loadedOriginal.dispose();

        return;
      }
      compOriginal = loadedOriginal;
      duration = compOriginal.getDuration();
      timelineSlider.max = String(duration > 0 ? duration : 1);
      timelineSlider.step = String(duration > 0 ? Math.max(0.005, duration / 500) : 0.01);
    }

    const reducedJson = structuredClone(cached.jsonScene);
    const startMs = performance.now();
    const didReduce = FFDComponent.reduceSceneOrder(
      reducedJson as unknown as Record<string, unknown>,
      targetRow,
      targetCol,
    );
    const elapsedMs = performance.now() - startMs;
    const reducedMeta = inspectSceneFFD(reducedJson);

    compReduced = null;
    playerReduced.destroyCurrentCompositions();
    const loadedReduced = await playerReduced.loadScene(reducedJson, { autoplay: false, reusable: true });

    if (token !== loadToken) {
      loadedReduced.dispose();

      return;
    }
    compReduced = loadedReduced;

    const seekTime = options.keepCurrentTime && !wasPlaying ? savedTime : 0;

    syncBothToTime(seekTime, wasPlaying || options.reloadOriginal);

    const savedPoints = Math.max(0, meta.totalControlPoints - reducedMeta.totalControlPoints);
    const savedPct = meta.totalControlPoints > 0 ? (savedPoints / meta.totalControlPoints) * 100 : 0;

    origGridBadge.textContent = `${meta.gridsLabel} (${meta.totalControlPoints})`;

    reducedGridBadge.textContent = `${reducedMeta.gridsLabel} (${reducedMeta.totalControlPoints})`;
    reducedSavingBadge.textContent = didReduce && savedPoints > 0 ? `-${savedPct.toFixed(1)}%` : '';

    metricPointsEl.textContent = `${meta.totalControlPoints} → ${reducedMeta.totalControlPoints}`;
    metricTimeEl.textContent = `${elapsedMs.toFixed(2)} ms`;
  } catch (error) {
    showError((error as Error).message);
  } finally {
    if (token === loadToken) {
      isLoading = false;
      setControlsDisabled(false);
    }
  }
}

function startSyncLoop () {
  const step = (now: number) => {
    if (lastFrameTime === 0) {
      lastFrameTime = now;
    }
    const rawDt = Math.min(50, Math.max(0, now - lastFrameTime));

    lastFrameTime = now;

    if (isPlaying && !isLoading && compOriginal && compReduced) {
      const scaledDt = rawDt * playbackSpeed;

      playerOriginal.tick(scaledDt);
      playerReduced.tick(scaledDt);
      syncTimelineUI();
    }

    requestAnimationFrame(step);
  };

  requestAnimationFrame(step);
}

function setupResizeSync () {
  const resizeAll = () => {
    playerOriginal?.resize();
    playerReduced?.resize();
    if (!isPlaying && !isLoading && compOriginal && compReduced) {
      playerOriginal.tick(0);
      playerReduced.tick(0);
    }
  };

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => resizeAll());

    observer.observe(containerOriginal);
    observer.observe(containerReduced);
  } else {
    window.addEventListener('resize', resizeAll);
  }
}

function bindEvents () {
  btnModeSplit.addEventListener('click', () => {
    viewportsEl.classList.remove('single-mode');
    btnModeSplit.classList.add('active');
    btnModeSingle.classList.remove('active');
    requestAnimationFrame(() => {
      playerOriginal.resize();
      playerReduced.resize();
      if (!isPlaying) {
        playerOriginal.tick(0);
        playerReduced.tick(0);
      }
    });
  });

  btnModeSingle.addEventListener('click', () => {
    viewportsEl.classList.add('single-mode');
    btnModeSingle.classList.add('active');
    btnModeSplit.classList.remove('active');
    requestAnimationFrame(() => {
      playerReduced.resize();
      if (!isPlaying) {
        playerReduced.tick(0);
      }
    });
  });

  btnTogglePlay.addEventListener('click', () => {
    if (!compOriginal || !compReduced) { return; }
    if (isPlaying) {
      compOriginal.pause();
      compReduced.pause();
      isPlaying = false;
    } else {
      compOriginal.resume();
      compReduced.resume();
      lastFrameTime = 0;
      isPlaying = true;
    }
    updatePlayButton();
  });

  btnReplay.addEventListener('click', () => {
    if (!compOriginal || !compReduced) { return; }
    syncBothToTime(0, true);
  });

  speedButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      playbackSpeed = Number(btn.dataset.speed) || 1;
      speedButtons.forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  timelineSlider.addEventListener('input', () => {
    if (!compOriginal || !compReduced) { return; }
    isScrubbing = true;
    syncBothToTime(Number(timelineSlider.value), false);
  });
  timelineSlider.addEventListener('change', () => {
    isScrubbing = false;
  });

  sceneButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      if (idx === currentSceneIndex) { return; }
      currentSceneIndex = idx;
      activeTierUniforms = null;
      updateSceneButtons();
      updateTierHighlight();
      void loadComparison({ reloadOriginal: true });
    });
  });

  tierButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const uniforms = Number(btn.dataset.uniforms);
      const cached = sceneCache.get(SCENE_LIST[currentSceneIndex].url);

      if (!cached || cached.meta.maxRow < MIN_BLOCK_NUM || cached.meta.maxCol < MIN_BLOCK_NUM) {
        return;
      }

      const config = resolveShaderConfig(cached.meta.maxRow, cached.meta.maxCol, uniforms);

      if (!config) {
        showError(`maxVertexUniforms=${uniforms} 不支持 FFD`);

        return;
      }

      activeTierUniforms = uniforms;
      updateTierHighlight();
      chkSyncAxes.checked = config.targetRowNum === config.targetColNum;
      setTargetInputs(config.targetRowNum, config.targetColNum);
      void loadComparison({ reloadOriginal: false, keepCurrentTime: true });
    });
  });

  const onAxisChange = (axis: 'row' | 'col', rawVal: number, applyNow: boolean) => {
    const val = clampDimension(rawVal);

    activeTierUniforms = null;
    updateTierHighlight();

    if (chkSyncAxes.checked) {
      setTargetInputs(val, val);
    } else if (axis === 'row') {
      setTargetInputs(val, clampDimension(parseInt(inputCol.value, 10)));
    } else {
      setTargetInputs(clampDimension(parseInt(inputRow.value, 10)), val);
    }

    if (applyNow) {
      void loadComparison({ reloadOriginal: false, keepCurrentTime: true });
    }
  };

  sliderRow.addEventListener('input', () => onAxisChange('row', Number(sliderRow.value), false));
  sliderRow.addEventListener('change', () => onAxisChange('row', Number(sliderRow.value), true));
  sliderCol.addEventListener('input', () => onAxisChange('col', Number(sliderCol.value), false));
  sliderCol.addEventListener('change', () => onAxisChange('col', Number(sliderCol.value), true));

  inputRow.addEventListener('blur', () => onAxisChange('row', parseInt(inputRow.value, 10), false));
  inputCol.addEventListener('blur', () => onAxisChange('col', parseInt(inputCol.value, 10), false));

  const onEnterApply = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      readTargetDimensions();
      activeTierUniforms = null;
      updateTierHighlight();
      void loadComparison({ reloadOriginal: false, keepCurrentTime: true });
    }
  };

  inputRow.addEventListener('keydown', onEnterApply);
  inputCol.addEventListener('keydown', onEnterApply);

  presetButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      activeTierUniforms = null;
      updateTierHighlight();

      if (btn.dataset.preset === 'original') {
        const cached = sceneCache.get(SCENE_LIST[currentSceneIndex].url);

        if (cached && cached.meta.maxRow >= MIN_BLOCK_NUM && cached.meta.maxCol >= MIN_BLOCK_NUM) {
          chkSyncAxes.checked = cached.meta.maxRow === cached.meta.maxCol;
          setTargetInputs(cached.meta.maxRow, cached.meta.maxCol);
        }
      } else {
        const pRow = Number(btn.dataset.row);
        const pCol = Number(btn.dataset.col);

        chkSyncAxes.checked = pRow === pCol;
        setTargetInputs(pRow, pCol);
      }

      void loadComparison({ reloadOriginal: false, keepCurrentTime: true });
    });
  });

  btnApply.addEventListener('click', () => {
    activeTierUniforms = null;
    updateTierHighlight();
    void loadComparison({ reloadOriginal: false, keepCurrentTime: true });
  });
}

(async () => {
  // 停止左侧播放器内置 ticker（清空回调避免 loadScene 重启后被双倍 tick），
  // 再创建右侧 manualRender 播放器，两者统一由 requestAnimationFrame 同步驱动。
  playerOriginal = new Player({
    container: containerOriginal,
    pixelRatio: window.devicePixelRatio,
    onError: err => showError(err.message),
  });
  playerOriginal.ticker?.stop();

  playerReduced = new Player({
    container: containerReduced,
    pixelRatio: window.devicePixelRatio,
    manualRender: true,
    onError: err => showError(err.message),
  });

  const maxVertexUniforms = playerOriginal.gpuCapability.detail.maxVertexUniforms;
  const gpuType = playerOriginal.gpuCapability.type.toUpperCase();

  gpuInfoEl.textContent = `${gpuType} · ${maxVertexUniforms} uniforms`;

  bindEvents();
  setupResizeSync();
  startSyncLoop();

  setTargetInputs(5, 5);
  await loadComparison({ reloadOriginal: true });
})();
