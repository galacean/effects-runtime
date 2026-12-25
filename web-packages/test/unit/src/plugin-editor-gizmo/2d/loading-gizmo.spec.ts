import { createCompositionFixture, setItemViewTransform, TEST_VIEW_SIZE } from '../helpers/items';
import { restoreTestState } from '../helpers/spies';
import type { Texture, VFXItem } from '@galacean/effects';
import { Box2 } from '@galacean/effects-math/es/extension/index';
import type { Control } from '@galacean/effects-plugin-gui';
import { ConfigManager, LoadingGizmo, LoadingManager, LoadingTextTipType, type GizmoOwner } from '../../../../../../plugin-packages/editor-gizmo/src/2d';
import { getBoxTransformFromBox, Vector2 } from '../../../../../../plugin-packages/editor-gizmo/src/math';

const { expect } = chai;

describe('plugin-editor-gizmo/loading-gizmo', () => {
  afterEach(restoreTestState);

  it('在同一元素上按顺序绘制纹理和文字提示', () => {
    const item = { getInstanceId: () => 'item-a' } as VFXItem;
    const itemBox = new Box2(new Vector2(10, 20), new Vector2(110, 60));

    setItemViewTransform(item, getBoxTransformFromBox(itemBox));
    const engine = {
      sceneServer: { compositions: [createCompositionFixture([item])] },
      canvas: { parentElement: { offsetWidth: TEST_VIEW_SIZE.x, offsetHeight: TEST_VIEW_SIZE.y } },
    };
    const gizmo = new LoadingGizmo({
      getEngine: () => engine,
      getConfigManager: () => new ConfigManager(),
      getLoadingManager: () => new LoadingManager(),
    } as unknown as GizmoOwner);
    const texture = { width: 16, height: 16 } as Texture;
    const calls: unknown[][] = [];
    const control = {
      drawTexture: (x: number, y: number, width: number, height: number, image: Texture) => calls.push([x, y, width, height, image]),
      drawText: (x: number, y: number, text: string) => calls.push([x, y, text]),
      measureText: () => ({ width: 48, inkHeight: 16, inkTop: 0 }),
    } as unknown as Control;

    gizmo.idMap.set(item.getInstanceId(), {
      loadingBox: new Box2(new Vector2(), new Vector2(1, 1)),
      loadingVFXItem: {} as VFXItem,
      options: {
        tips: [
          { type: LoadingTextTipType.TEXTURE, texture, size: new Vector2(16, 16), position: new Vector2(0, 0) },
          { type: LoadingTextTipType.TEXT, text: 'Loading', position: new Vector2(20, 0) },
        ],
      },
    });
    gizmo.draw(control);

    expect(calls).to.deep.equal([
      [10, 20, 16, 16, texture],
      [30, 20, 'Loading'],
    ]);
  });
});
