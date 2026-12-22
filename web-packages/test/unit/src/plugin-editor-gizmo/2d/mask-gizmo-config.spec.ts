import { restoreTestState } from '../helpers/spies';
import { ConfigManager } from '../../../../../../plugin-packages/editor-gizmo/src/configs/config-manager';
import { maskConfig } from '../../../../../../plugin-packages/editor-gizmo/src/2d/configs/builtin-configs';
import { MaskGizmo } from '../../../../../../plugin-packages/editor-gizmo/src/2d/gizmos/mask-gizmo';
import type { GizmoOwner } from '../../../../../../plugin-packages/editor-gizmo/src/2d/gizmo-owner';
import { Vector2 } from '../../../../../../plugin-packages/editor-gizmo/src/math';

const { expect } = chai;

describe('plugin-editor-gizmo/mask-gizmo-config', () => {
  afterEach(restoreTestState);

  class FakeImage {
    static instances: FakeImage[] = [];

    crossOrigin: string | null = null;
    onload: (() => void) | null = null;
    onerror: ((error: unknown) => void) | null = null;
    private _src = '';

    constructor () {
      FakeImage.instances.push(this);
    }

    get src (): string {
      return this._src;
    }

    set src (value: string) {
      this._src = value;
    }

    resolve (): void {
      this.onload?.();
    }
  }

  function createOwner (configs: ConfigManager): GizmoOwner {
    return {
      getConfigManager: () => configs,
      getEngine: () => ({ sceneServer: { compositions: [] } }),
    } as unknown as GizmoOwner;
  }

  function getLoadedMaskImage (gizmo: MaskGizmo): HTMLImageElement | undefined {
    return (gizmo as unknown as { maskImage?: HTMLImageElement }).maskImage;
  }

  describe('MaskGizmo maskImage config', () => {
    const originalImage = globalThis.Image;

    beforeEach(() => {
      FakeImage.instances = [];
      globalThis.Image = FakeImage as unknown as typeof globalThis.Image;
    });

    afterEach(() => {
      globalThis.Image = originalImage;
    });

    it('创建时按已有 config.maskImage URL 加载图片', async () => {
      const configs = new ConfigManager();

      configs.set(maskConfig, { maskImage: 'https://example.com/initial.png' });

      const gizmo = new MaskGizmo(createOwner(configs));
      const image = FakeImage.instances[0];

      expect(image?.src).to.equal('https://example.com/initial.png');
      expect(image?.crossOrigin).to.equal('anonymous');
      image?.resolve();
      await Promise.resolve();
      expect(getLoadedMaskImage(gizmo)).to.equal(image);
    });

    it('URL 连续变化时只接受最新加载结果，空 URL 会清空图片', async () => {
      const configs = new ConfigManager();
      const gizmo = new MaskGizmo(createOwner(configs));

      configs.set(maskConfig, { maskImage: 'https://example.com/old.png' });
      const oldImage = FakeImage.instances[0];

      configs.set(maskConfig, { maskImage: 'https://example.com/new.png' });
      const newImage = FakeImage.instances[1];

      oldImage?.resolve();
      await Promise.resolve();
      expect(getLoadedMaskImage(gizmo)).to.equal(undefined);

      newImage?.resolve();
      await Promise.resolve();
      expect(getLoadedMaskImage(gizmo)).to.equal(newImage);

      configs.set(maskConfig, { maskImage: '' });
      expect(getLoadedMaskImage(gizmo)).to.equal(undefined);
    });

    it('销毁后退订配置并丢弃尚未完成的加载结果', async () => {
      const configs = new ConfigManager();
      const gizmo = new MaskGizmo(createOwner(configs));

      configs.set(maskConfig, { maskImage: 'https://example.com/pending.png' });
      const pendingImage = FakeImage.instances[0];

      gizmo.dispose();
      pendingImage?.resolve();
      await Promise.resolve();
      configs.set(maskConfig, { maskImage: 'https://example.com/ignored.png' });

      expect(getLoadedMaskImage(gizmo)).to.equal(undefined);
      expect(FakeImage.instances).to.have.lengthOf(1);
    });
  });

  it('半透明笔刷与矩形重叠时使用统一的 brushColor', () => {
    const configs = new ConfigManager();

    configs.set(maskConfig, { brushColor: 0xFF000080 });
    const gizmo = new MaskGizmo(createOwner(configs));

    gizmo.result.lines.push(
      { type: 'paint', shape: 'rect', brushSize: 0, points: [new Vector2(0.25, 0.25), new Vector2(0.75, 0.75)] },
      { type: 'paint', brushSize: 8, points: [new Vector2(0.125, 0.5), new Vector2(0.875, 0.5)] },
    );

    const size = 32;
    const readPreviewColors = () => {
      const preview = (gizmo as unknown as {
        renderPreviewToCanvas (width: number, height: number): HTMLCanvasElement | null,
      }).renderPreviewToCanvas(size, size);
      const pixels = preview?.getContext('2d')?.getImageData(0, 0, size, size).data;
      const colorAt = (x: number, y: number) => {
        const offset = (y * size + x) * 4;

        return pixels && Array.from(pixels.subarray(offset, offset + 4));
      };

      return [colorAt(12, 10), colorAt(4, 16), colorAt(16, 16), colorAt(4, 4)];
    };

    const rectFirst = readPreviewColors();

    gizmo.result.lines.reverse();
    const strokeFirst = readPreviewColors();
    const brushColor = [255, 0, 0, 128];
    const expected = [brushColor, brushColor, brushColor, [0, 0, 0, 0]];

    gizmo.dispose();
    expect(rectFirst).to.deep.equal(expected);
    expect(strokeFirst).to.deep.equal(expected);
  });

  it('预览中的笔刷和矩形擦除都能一次清空半透明覆盖层', () => {
    const configs = new ConfigManager();

    configs.set(maskConfig, { brushColor: 0xFF000080 });
    const gizmo = new MaskGizmo(createOwner(configs));

    gizmo.result.lines.push(
      { type: 'paint', shape: 'rect', brushSize: 0, points: [new Vector2(0, 0), new Vector2(1, 1)] },
      { type: 'erase', shape: 'rect', brushSize: 0, points: [new Vector2(0.125, 0.125), new Vector2(0.375, 0.375)] },
      { type: 'erase', brushSize: 8, points: [new Vector2(0.5, 0.75), new Vector2(0.875, 0.75)] },
    );

    const size = 32;
    const preview = (gizmo as unknown as {
      renderPreviewToCanvas (width: number, height: number): HTMLCanvasElement | null,
    }).renderPreviewToCanvas(size, size);
    const pixels = preview?.getContext('2d')?.getImageData(0, 0, size, size).data;
    const alphaAt = (x: number, y: number) => pixels?.[(y * size + x) * 4 + 3];

    gizmo.dispose();
    expect([alphaAt(24, 8), alphaAt(8, 8), alphaAt(24, 24)]).to.deep.equal([128, 0, 0]);
  });
});
