import { Composition, CompositionComponent, ParticleSystem, Player, Scene, SceneLoader, Texture, TimelineAsset, math, spec } from '@galacean/effects';
import { createSceneItemData, DefaultVFXItems } from '@galacean/effects-plugin-editor-gizmo';
import { ModelMeshComponent, ModelSkyboxComponent } from '@galacean/effects-plugin-model';
import type { RenderingDeviceWebGL } from '@galacean/effects-webgl';
import { loadDefaultSkyboxResources } from '../../../../../dev-tools/src/features/scene/factories/default-skybox';

const { expect } = chai;

describe('plugin-editor-gizmo/default-vfx-items', () => {
  let player: Player;
  let container: HTMLDivElement;
  let composition: Composition;

  before(() => {
    container = document.createElement('div');
    Object.assign(container.style, { width: '320px', height: '240px' });
    document.body.appendChild(container);
    player = new Player({ container, manualRender: true, env: 'editor' });
  });
  beforeEach(() => {
    composition = new Composition(player.engine);
    composition.play();
  });
  afterEach(() => {
    player.destroyCurrentCompositions();
  });
  after(() => {
    player.dispose();
    container.remove();
  });

  it('creates a precomposition with a mesh under the requested parent', () => {
    const parent = DefaultVFXItems.createByType(composition, spec.ItemType.composition);
    const mesh = DefaultVFXItems.createByType(composition, spec.ItemType.mesh, parent, 'Cube');

    expect(parent.parent).to.equal(composition.sceneRoot);
    expect(parent.getComponent(CompositionComponent).timelineAsset).to.be.instanceOf(TimelineAsset);
    expect(mesh.parent).to.equal(parent);
    expect(mesh.name).to.equal('Cube');
    player.tick(16);
    expect(mesh.getComponent(ModelMeshComponent).getBoundingBox().isEmpty()).to.be.false;
    expect(Array.from(player.engine.renderErrors)).to.be.empty;
  });

  it('emits particles with the default settings after creation', () => {
    const item = DefaultVFXItems.createParticle(composition);

    player.tick(150);
    expect(item.getComponent(ParticleSystem).particleCount).to.be.greaterThan(0);
  });

  it('creates a skybox using the bundled environment texture', async () => {
    const [source] = await loadDefaultSkyboxResources();
    const texture = Texture.create(player.engine, source);

    try {
      const item = DefaultVFXItems.createByType(composition, spec.ItemType.skybox, null, undefined, texture);
      const skybox = item.getComponent(ModelSkyboxComponent);

      expect(skybox.content.environmentTexture).to.equal(texture);
      item.dispose();
    } finally {
      texture.dispose();
    }
  });

  it('renders a white default Effect from scene item data', () => {
    composition.camera.position = new math.Vector3(0, 0, 8);
    const { item, objects } = createSceneItemData({
      type: spec.ItemType.effect, label: 'Effect', includeBuiltinShaders: false,
    }, 1);
    const scene = new Scene({} as spec.JSONScene);

    for (const object of objects) {
      scene.objectsDataCache.set(object.id, object);
    }
    composition.addItem(SceneLoader.instantiateItem(item, player.engine, undefined, scene));
    player.tick(16);
    const gl = (player.engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
    const pixel = new Uint8Array(4);

    gl.readPixels(player.canvas.width >> 1, player.canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    expect(Array.from(pixel)).to.deep.equal([255, 255, 255, 255]);
    expect(Array.from(player.engine.renderErrors)).to.be.empty;
  });
});
