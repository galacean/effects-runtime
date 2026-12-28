import { Player, AssetManager } from '@galacean/effects';
import '@galacean/effects-plugin-multimedia';
import '@galacean/effects-plugin-ffd';
import { FFDComponent } from '@galacean/effects-plugin-ffd';

// ── JSON 资源 ──
const JSON_LIST = [
  { name: '静态 FFD', url: 'https://mdn.alipayobjects.com/mars/afts/file/A*SLOrTZiph74AAAAAQJAAAAgAelB4AQ' },
  { name: '动态 FFD', url: 'https://mdn.alipayobjects.com/mars/afts/file/A*TolnQb9yQ50AAAAAReAAAAgAelB4AQ' },
];

// ── DOM 元素 ──
const container = document.getElementById('J-container')!;
const statusElement = document.getElementById('J-status')!;
const btnStatic = document.getElementById('btn-static') as HTMLButtonElement;
const btnDynamic = document.getElementById('btn-dynamic') as HTMLButtonElement;
const btnApply = document.getElementById('btn-apply') as HTMLButtonElement;
const inputResolution = document.getElementById('input-resolution') as HTMLInputElement;

const jsonButtons = [btnStatic, btnDynamic];

let currentJsonIndex = 0;
let player: Player;

function setStatus (message: string) {
  statusElement.textContent = message;
  // eslint-disable-next-line no-console
  console.log(message);
}

function updateButtonStates () {
  jsonButtons.forEach((btn, index) => {
    btn.classList.toggle('active', index === currentJsonIndex);
  });
}

const MIN_RESOLUTION = 2;
const MAX_RESOLUTION = 20;

function readResolution (): number {
  const raw = parseInt(inputResolution.value, 10);
  const clamped = Number.isFinite(raw)
    ? Math.min(MAX_RESOLUTION, Math.max(MIN_RESOLUTION, raw))
    : MIN_RESOLUTION;

  if (clamped !== raw) {
    inputResolution.value = String(clamped);
  }

  return clamped;
}

async function loadAndPlay (applyReduce: boolean) {
  const { name, url } = JSON_LIST[currentJsonIndex];
  const resolution = readResolution();

  btnApply.disabled = true;
  setStatus(`加载 ${name} ...`);

  try {
    const assetManager = new AssetManager();
    const scene = await assetManager.loadScene(url);
    let reduced = false;

    if (applyReduce) {
      const jsonScene = scene.jsonScene as unknown as Record<string, unknown>;

      if (jsonScene) {
        reduced = FFDComponent.reduceSceneOrder(
          jsonScene,
          resolution,
          resolution,
          { logger: setStatus },
        );

        if (reduced) {
          // Prepared scenes must register newly generated tracks before instantiation.
          scene.prepareDefinitions();
        }
      }
    }

    player.destroyCurrentCompositions();
    const composition = await player.loadScene(scene);

    if (!composition) {
      throw new Error('播放器未能加载场景，请查看控制台错误');
    }
    setStatus(reduced ? `${name} — 降阶至 ${resolution}x${resolution}` : `${name} — 原始阶数${applyReduce ? '（无需降阶）' : ''}`);
  } catch (error) {
    setStatus(`加载失败: ${(error as Error).message}`);
  } finally {
    btnApply.disabled = false;
  }
}

// ── 初始化 ──
(async () => {
  player = new Player({
    container,
    pixelRatio: window.devicePixelRatio,
    onError: err => {
      console.error('biz', err.message);
    },
  });

  // JSON 切换按钮
  jsonButtons.forEach((btn, index) => {
    btn.addEventListener('click', () => {
      currentJsonIndex = index;
      updateButtonStates();
      void loadAndPlay(false);
    });
  });

  // 输入框失焦时立即 clamp，避免显示与实际不一致
  inputResolution.addEventListener('blur', () => { readResolution(); });

  // 应用降阶按钮
  btnApply.addEventListener('click', () => {
    void loadAndPlay(true);
  });

  // 首次加载
  await loadAndPlay(false);
})();
