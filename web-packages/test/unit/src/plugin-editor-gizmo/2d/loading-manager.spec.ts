import type { Texture } from '@galacean/effects';
import { Box2 } from '@galacean/effects-math/es/extension/index';
import { Vector2 } from '../../../../../../plugin-packages/editor-gizmo/src/math';
import { LoadingManager, LoadingTextTipType } from '../../../../../../plugin-packages/editor-gizmo/src/2d/gizmos/loading-manager';

const { expect } = chai;

describe('plugin-editor-gizmo/loading-manager', () => {
  it('adds, replaces and removes loading tips for one item', () => {
    const manager = new LoadingManager();
    const texture = { width: 16, height: 16 } as Texture;
    const loadingBox = new Box2(new Vector2(10, 20), new Vector2(110, 60));

    manager.add('item-a', {
      loadingBox,
      tips: [
        { type: LoadingTextTipType.TEXTURE, texture },
        { type: LoadingTextTipType.TEXT, text: 'Loading' },
      ],
    });
    const tips = manager.get('item-a')!.tips;

    expect(manager.ids).to.deep.equal(['item-a']);
    expect(tips).to.have.lengthOf(2);
    expect(tips[0]).to.have.property('texture', texture);
    expect(tips[1]).to.have.property('text', 'Loading');

    manager.update('item-a', { tips: [{ type: LoadingTextTipType.TEXT, text: 'Almost done' }] });
    const updated = manager.get('item-a')!;

    expect(updated.tips).to.have.lengthOf(1);
    expect(updated.tips[0]).to.have.property('text', 'Almost done');
    expect(updated.loadingBox).to.deep.equal(loadingBox);

    manager.delete('item-a');
    expect(manager.ids).to.be.empty;
  });
});
