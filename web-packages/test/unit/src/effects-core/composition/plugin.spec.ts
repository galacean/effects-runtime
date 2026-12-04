import type { SceneLoadOptions, Scene, Composition } from '@galacean/effects';
import { CompositionComponent, Player, Plugin, registerPlugin, unregisterPlugin } from '@galacean/effects';

const { expect } = chai;

describe('core/composition/plugin', () => {
  let player: Player;

  before(() => {
    player = new Player({ canvas: document.createElement('canvas') });
  });

  after(() => {
    player.dispose();
    // @ts-expect-error
    player = null;
  });

  it('lifetime check', async () => {
    let i = 0;
    const lifecycle: string[] = [];
    const creatingSpy = chai.spy();
    const constructSpy = chai.spy();
    const pluginData = { xx: 1 };

    function ipp () {
      return i++;
    }

    class TestPlugin extends Plugin {
      override onAssetsLoadFinish (scene: Scene, options: SceneLoadOptions) {
        lifecycle.push('assetsLoaded');
        expect(scene.options).equals(options);
        expect(options.pluginData).equals(pluginData);
        // @ts-expect-error
        expect(options.player).not.exist;
      }

      override onCompositionCreating (composition: Composition, scene?: Scene) {
        const sourceContent = scene?.jsonScene.compositions.find(data =>
          data.id === scene.jsonScene.compositionId,
        ) ?? scene?.jsonScene.compositions[0];

        lifecycle.push('creating');
        expect(scene?.options.pluginData).equals(pluginData);
        expect(composition.root.parent).equals(undefined);
        expect(composition.pluginRoot.parent).equals(composition.root);
        expect(composition.sceneRoot.parent).equals(composition.root);
        expect(composition.sceneRoot.definition.id).equals(sourceContent?.id);
        expect(composition.items.filter(item => item.sourceScene === scene)).deep.equals([]);
        expect(composition.sceneRoot.getComponent(CompositionComponent)).not.exist;
        creatingSpy();
      }

      override onCompositionCreated (composition: Composition, scene: Scene) {
        lifecycle.push('created');
        expect(scene.options.pluginData).equals(pluginData);
        expect(composition.items.filter(item => item.sourceScene === scene)).to.have.length(1);
        expect(composition.sceneRoot.getComponent(CompositionComponent)).instanceOf(CompositionComponent);
        // @ts-expect-error
        constructSpy(ipp());
      }
    }

    registerPlugin('test-plugin', TestPlugin);
    await player.loadScene(generateScene(), { pluginData });

    player.gotoAndStop(0.1);

    expect(creatingSpy).to.have.been.called.once;
    expect(constructSpy).to.have.been.called.with(0);
    expect(lifecycle).deep.equals(['assetsLoaded', 'creating', 'created']);

    unregisterPlugin('test-plugin');
  });

  // TODO 与老版JsonScene加载逻辑判断不同，没有考虑重复加载的情况。
  // it('loaded scene will be used twice', async () => {
  //   const spy = chai.spy();

  //   registerPlugin('test-plugin-res-rewrite', class T2 extends AbstractPlugin {
  //     static override prepareResource (json: Scene) {
  //       const tex = json.jsonScene.compositions[0].items[0];

  //       expect(json.jsonScene.compositions[0].items[0].content.renderer.renderMode).to.eql(1);
  //       expect(json.jsonScene.compositions[0].items[0].content.renderer.texture).to.eql(tex);
  //       json.jsonScene.compositions[0].items[0].content.renderer.renderMode = 2;
  //       spy();

  //       return Promise.resolve();
  //     }
  //   }, VFXItem, true);

  //   const scn = generateScene();

  //   scn.compositions[0].items[0].sprite.renderer.texture = { abc: 1 };

  //   await player.loadScene(scn);
  //   await player.loadScene(scn);
  //   expect(spy).to.has.been.called.twice;
  // });

  afterEach(() => {
    unregisterPlugin('test-plugin');
    // unregisterPlugin('test-plugin-1');
    // unregisterPlugin('test-plugin-2');
    // unregisterPlugin('test-plugin-3');
    // unregisterPlugin('test-plugin-4');
    // unregisterPlugin('test-plugin-multiple');
    // unregisterPlugin('test-plugin-6');
    unregisterPlugin('test-plugin-res-rewrite');
  });
});

function generateScene (opt: Record<string, any> = {}) {
  return {
    'compositionId': 1,
    'requires': [],
    'compositions': [{
      'name': opt.name || 'composition_1',
      'id': 1,
      'duration': 5,
      'camera': { 'fov': 30, 'far': 20, 'near': 0.1, 'position': [0, 0, 8], 'clipMode': 1 },
      'items': opt.items || [
        {
          'name': 'item_1',
          'delay': 0,
          'id': 1,
          'ro': 0.1,
          'sprite': {
            'options': {
              'startLifetime': 2,
              'startSize': 1.2,
              'sizeAspect': 1,
              'startColor': [8, [255, 255, 255]],
              'duration': 2,
              'gravityModifier': 1,
              'renderLevel': 'B+',
            }, 'renderer': { 'renderMode': 1 },
          },
        },
      ],
      'meta': { 'previewSize': [750, 1624] },
    }],
    'gltf': [],
    'images': [],
    'version': '0.8.10-beta.4',
    'shapes': [],
    'plugins': opt.plugins || [],
    'type': 'mars',
    '_imgs': { '1': [] },
  };
}
