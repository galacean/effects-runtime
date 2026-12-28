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
  componentCount: number,
  maxRow: number,
  maxCol: number,
  totalControlPoints: number,
  gridsLabel: string,
}

interface CachedSceneData {
  jsonScene: spec.JSONScene,
  meta: FFDGridMeta,
}

// ── 场景资源 ──
const SCENE_LIST: SceneEntry[] = [
  { name: '静态 FFD', url: 'https://mdn.alipayobjects.com/mars/afts/file/A*SLOrTZiph74AAAAAQJAAAAgAelB4AQ' },
  { name: '动态 FFD', url: 'https://mdn.alipayobjects.com/mars/afts/file/A*TolnQb9yQ50AAAAAReAAAAgAelB4AQ' },
];

const GPU_TIER_UNIFORMS = [512, 256, 128, 64] as const;

// ── DOM 元素 ──
const containerOriginal = document.getElementById('J-container-original')!;
const containerReduced = document.getElementById('J-container-reduced')!;
const viewportsEl = document.getElementById('J-viewports')!;
const gpuInfoEl = document.getElementById('J-gpu-info')!;
const origGridBadge = document.getElementById('J-orig-grid')!;
const origShaderBadge = document.getElementById('J-orig-shader')!;
const reducedGridBadge = document.getElementById('J-reduced-grid')!;
const reducedSavingBadge = document.getElementById('J-reduced-saving')!;
const reducedShaderBadge = document.getElementById('J-reduced-shader')!;
const sceneMetaEl = document.getElementById('J-scene-meta')!;
const statusTextEl = document.getElementById('J-status-text')!;
const metricPointsEl = document.getElementById('J-metric-points')!;
const metricTimeEl = document.getElementById('J-metric-time')!;
const metricShaderEl = document.getElementById('J-metric-shader')!;
const metricRatioEl = document.getElementById('J-metric-ratio')!;
const logBoxEl = document.getElementById('J-log-box')!;

const btnModeSplit = document.getElementById('btn-mode-split') as HTMLButtonElement;
const btnModeSingle = document.getElementById('btn-mode-single') as HTMLButtonElement;
const btnTogglePlay = document.getElementById('btn-toggle-play') as HTMLButtonElement;
const btnReplay = document.getElementById('btn-replay') as HTMLButtonElement;
const timelineSlider = document.getElementById('J-timeline') as HTMLInputElement;
const timelineTimeEl = document.getElementById('J-timeline-time')!;
const speedButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.speed-btn'));

const btnStatic = document.getElementById('btn-static') as HTMLButtonElement;
const btnDynamic = document.getElementById('btn-dynamic') as HTMLButtonElement;
const sceneButtons = [btnStatic, btnDynamic];
const tierButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tier-btn'));
const presetButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#J-presets .chip'));

const chkSyncAxes = document.getElementById('chk-sync-axes') as HTMLInputElement;
const sliderRow = document.getElementById('slider-row') as HTMLInputElement;
const inputRow = document.getElementById('input-row') as HTMLInputElement;
const sliderCol = document.getElementById('slider-col') as HTMLInputElement;
const inputCol = document.getElementById('input-col') as HTMLInputElement;
const btnApply = document.getElementById('btn-apply') as HTMLButtonElement;

// ── 运行时状态 ──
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

function clearLogs () {
  logBoxEl.textContent = '';
}

function appendLog (message: string, isError = false) {
  const line = document.createElement('div');
  const now = new Date();
  const timeStr = now.toTimeString().slice(0, 8);

  line.className = isError ? 'log-line log-line--error' : 'log-line';
  line.textContent = `[${timeStr}] ${message}`;
  logBoxEl.appendChild(line);
  logBoxEl.scrollTop = logBoxEl.scrollHeight;
}

function setStatus (message: string) {
  statusTextEl.textContent = message;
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
    componentCount: ffdComponents.length,
    maxRow,
    maxCol,
    totalControlPoints,
    gridsLabel: uniqueGrids.length > 0 ? uniqueGrids.join(', ') : '无 FFD',
  };
}

function collectFFDComponents (composition: Composition | null): FFDComponent[] {
  if (!composition) {
    return [];
  }
  const components: FFDComponent[] = [];

  for (const item of composition.items) {
    const ffd = item.getComponent(FFDComponent);

    if (ffd) {
      components.push(ffd);
    }
  }

  return components;
}

function summarizeLiveShaderMacros (components: FFDComponent[]): string {
  if (components.length === 0) {
    return '无 FFD';
  }
  let maxBlock = 0;
  let maxCP = 0;

  for (const ffd of components) {
    maxBlock = Math.max(maxBlock, ffd.getMaxBlockNum());
    maxCP = Math.max(maxCP, ffd.getMaxControlPoints());
  }

  return `B=${maxBlock} · CP=${maxCP}`;
}

function updateTierPreviews (meta: FFDGridMeta) {
  for (const uniforms of GPU_TIER_UNIFORMS) {
    const previewEl = document.querySelector<HTMLElement>(`[data-tier-preview="${uniforms}"]`);

    if (!previewEl) { continue; }
    if (meta.maxRow < MIN_BLOCK_NUM || meta.maxCol < MIN_BLOCK_NUM) {
      previewEl.textContent = '无 FFD 组件';
      continue;
    }

    const config = resolveShaderConfig(meta.maxRow, meta.maxCol, uniforms);

    if (!config) {
      previewEl.textContent = '不支持';
      continue;
    }

    const needReduce = config.targetRowNum < meta.maxRow || config.targetColNum < meta.maxCol;

    previewEl.textContent = needReduce
      ? `→ ${config.targetRowNum}×${config.targetColNum} (B${config.maxBlockNum}/CP${config.maxControlPoints})`
      : `保持 ${config.targetRowNum}×${config.targetColNum} (B${config.maxBlockNum})`;
  }
}

function updateTierHighlight () {
  tierButtons.forEach(btn => {
    const uniforms = Number(btn.dataset.uniforms);

    btn.classList.toggle('active', activeTierUniforms === uniforms);
  });
}

function updatePresetHighlight (row: number, col: number) {
  const cached = sceneCache.get(SCENE_LIST[currentSceneIndex].url);

  presetButtons.forEach(btn => {
    if (btn.dataset.preset === 'original') {
      const isOrig = Boolean(cached && cached.meta.maxRow === row && cached.meta.maxCol === col);

      btn.classList.toggle('active', isOrig);

      return;
    }
    const pRow = Number(btn.dataset.row);
    const pCol = Number(btn.dataset.col);

    btn.classList.toggle('active', pRow === row && pCol === col);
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

function formatSeconds (sec: number): string {
  return `${Math.max(0, sec).toFixed(2)}s`;
}

function syncTimelineUI () {
  if (!compOriginal || duration <= 0 || isScrubbing) {
    return;
  }
  const rawTime = compOriginal.time;
  const displayTime = rawTime > duration ? rawTime % duration : rawTime;

  timelineSlider.value = String(Math.min(duration, Math.max(0, displayTime)));
  timelineTimeEl.textContent = `${formatSeconds(displayTime)} / ${formatSeconds(duration)}`;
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
    isPlaying = true;
  } else {
    isPlaying = false;
  }

  updatePlayButton();
  timelineSlider.value = String(clampedTime);
  timelineTimeEl.textContent = `${formatSeconds(clampedTime)} / ${formatSeconds(duration)}`;
}

async function loadComparison (options: { reloadOriginal: boolean, keepCurrentTime?: boolean }) {
  const token = ++loadToken;
  const { name, url } = SCENE_LIST[currentSceneIndex];
  const { row: targetRow, col: targetCol } = readTargetDimensions();
  const savedTime = options.keepCurrentTime && compOriginal && duration > 0
    ? (compOriginal.time > duration ? compOriginal.time % duration : compOriginal.time)
    : 0;
  const wasPlaying = isPlaying;

  isLoading = true;
  setControlsDisabled(true);
  setStatus(`加载 ${name}...`);
  clearLogs();

  try {
    const cached = await fetchCachedScene(url);

    if (token !== loadToken) { return; }

    const { meta } = cached;

    sceneMetaEl.textContent = meta.componentCount > 0
      ? `检测到 ${meta.componentCount} 个 FFD · 原始晶格 ${meta.gridsLabel}（共 ${meta.totalControlPoints} 点）`
      : '当前场景未检测到 FFD 组件';
    updateTierPreviews(meta);
    updatePresetHighlight(targetRow, targetCol);

    // 1. 仅在切换场景时重载左侧原始播放器
    if (options.reloadOriginal || !compOriginal) {
      playerOriginal.destroyCurrentCompositions();
      const origJson = structuredClone(cached.jsonScene);

      compOriginal = await playerOriginal.loadScene(origJson, { autoplay: false, reusable: true });
      if (token !== loadToken) { return; }
      duration = compOriginal.getDuration();
      timelineSlider.max = String(duration > 0 ? duration : 1);
      timelineSlider.step = String(duration > 0 ? Math.max(0.005, duration / 500) : 0.01);
    }

    // 2. 克隆场景并执行降阶
    const reducedJson = structuredClone(cached.jsonScene);
    const startMs = performance.now();
    const didReduce = FFDComponent.reduceSceneOrder(
      reducedJson as unknown as Record<string, unknown>,
      targetRow,
      targetCol,
      { logger: msg => appendLog(msg) },
    );
    const elapsedMs = performance.now() - startMs;

    const reducedMeta = inspectSceneFFD(reducedJson);

    playerReduced.destroyCurrentCompositions();
    compReduced = await playerReduced.loadScene(reducedJson, { autoplay: false, reusable: true });
    if (token !== loadToken) { return; }

    // 3. 同步时间并渲染首帧
    const seekTime = options.keepCurrentTime && !wasPlaying ? savedTime : 0;

    syncBothToTime(seekTime, wasPlaying || options.reloadOriginal);

    // 4. 更新画布头部徽章与统计指标
    const origComponents = collectFFDComponents(compOriginal);
    const reducedComponents = collectFFDComponents(compReduced);
    const origShaderLabel = summarizeLiveShaderMacros(origComponents);
    const reducedShaderLabel = summarizeLiveShaderMacros(reducedComponents);

    origGridBadge.textContent = `${meta.gridsLabel} · ${meta.totalControlPoints} 点`;
    origShaderBadge.textContent = origShaderLabel;

    reducedGridBadge.textContent = `${reducedMeta.gridsLabel} · ${reducedMeta.totalControlPoints} 点`;
    reducedShaderBadge.textContent = reducedShaderLabel;

    const savedPoints = Math.max(0, meta.totalControlPoints - reducedMeta.totalControlPoints);
    const savedPct = meta.totalControlPoints > 0 ? (savedPoints / meta.totalControlPoints) * 100 : 0;

    if (didReduce && savedPoints > 0) {
      reducedSavingBadge.style.display = 'inline-flex';
      reducedSavingBadge.textContent = `-${savedPct.toFixed(1)}%`;
      metricRatioEl.textContent = `-${savedPct.toFixed(1)}%`;
      setStatus(`已降阶至 ${reducedMeta.gridsLabel}`);
      appendLog(`降阶完成: ${meta.gridsLabel} → ${reducedMeta.gridsLabel}，耗时 ${elapsedMs.toFixed(2)} ms`);
    } else {
      reducedSavingBadge.style.display = 'none';
      metricRatioEl.textContent = '0%（保持原阶）';
      setStatus('保持原始阶数');
      appendLog(`目标 ${targetRow}×${targetCol} ≥ 原始 ${meta.gridsLabel}，无需降阶（耗时 ${elapsedMs.toFixed(2)} ms）`);
    }

    metricPointsEl.textContent = `${meta.totalControlPoints} → ${reducedMeta.totalControlPoints}`;
    metricTimeEl.textContent = `${elapsedMs.toFixed(2)} ms`;
    metricShaderEl.textContent = reducedShaderLabel;
  } catch (error) {
    const errMsg = (error as Error).message;

    setStatus('加载失败');
    appendLog(`错误: ${errMsg}`, true);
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
  // 视图切换：双屏对比 / 单屏降阶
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

  // 播放 / 暂停
  btnTogglePlay.addEventListener('click', () => {
    if (!compOriginal || !compReduced) { return; }
    if (isPlaying) {
      compOriginal.pause();
      compReduced.pause();
      isPlaying = false;
    } else {
      compOriginal.resume();
      compReduced.resume();
      isPlaying = true;
    }
    updatePlayButton();
  });

  // 同步重播
  btnReplay.addEventListener('click', () => {
    if (!compOriginal || !compReduced) { return; }
    syncBothToTime(0, true);
  });

  // 倍速切换
  speedButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      playbackSpeed = Number(btn.dataset.speed) || 1;
      speedButtons.forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  // 时间轴拖拽
  timelineSlider.addEventListener('input', () => {
    if (!compOriginal || !compReduced) { return; }
    isScrubbing = true;
    const t = Number(timelineSlider.value);

    syncBothToTime(t, false);
  });
  timelineSlider.addEventListener('change', () => {
    isScrubbing = false;
  });

  // 场景切换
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

  // GPU 档位模拟
  tierButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const uniforms = Number(btn.dataset.uniforms);
      const cached = sceneCache.get(SCENE_LIST[currentSceneIndex].url);

      if (!cached || cached.meta.maxRow < MIN_BLOCK_NUM || cached.meta.maxCol < MIN_BLOCK_NUM) {
        return;
      }

      const config = resolveShaderConfig(cached.meta.maxRow, cached.meta.maxCol, uniforms);

      if (!config) {
        appendLog(`maxVertexUniforms=${uniforms} 不支持 FFD`, true);

        return;
      }

      activeTierUniforms = uniforms;
      updateTierHighlight();
      chkSyncAxes.checked = config.targetRowNum === config.targetColNum;
      setTargetInputs(config.targetRowNum, config.targetColNum);
      void loadComparison({ reloadOriginal: false, keepCurrentTime: true });
    });
  });

  // 行列滑块 & 输入框联动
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

  // 快捷预设芯片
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

  // 应用降阶按钮
  btnApply.addEventListener('click', () => {
    activeTierUniforms = null;
    updateTierHighlight();
    void loadComparison({ reloadOriginal: false, keepCurrentTime: true });
  });
}

// ── 初始化 ──
(async () => {
  // 创建左侧播放器后立即暂停其内置 ticker，再创建右侧 manualRender 播放器，
  // 两者由统一的 requestAnimationFrame 循环同步驱动，实现零帧差对比且无双播放器告警。
  playerOriginal = new Player({
    container: containerOriginal,
    pixelRatio: window.devicePixelRatio,
    onError: err => appendLog(`原始播放器错误: ${err.message}`, true),
  });
  playerOriginal.pause();

  playerReduced = new Player({
    container: containerReduced,
    pixelRatio: window.devicePixelRatio,
    manualRender: true,
    onError: err => appendLog(`降阶播放器错误: ${err.message}`, true),
  });

  const maxVertexUniforms = playerOriginal.gpuCapability.detail.maxVertexUniforms;
  const gpuType = playerOriginal.gpuCapability.type.toUpperCase();

  gpuInfoEl.innerHTML = `<span class="gpu-dot"></span><span>${gpuType} · maxVertexUniforms: ${maxVertexUniforms}</span>`;

  bindEvents();
  setupResizeSync();
  startSyncLoop();

  // 默认展示 5x5 降阶对比效果
  setTargetInputs(5, 5);
  await loadComparison({ reloadOriginal: true });
})();
