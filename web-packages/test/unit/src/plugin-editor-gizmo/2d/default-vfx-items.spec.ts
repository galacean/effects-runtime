import { Composition, CompositionComponent, ParticleSystem, Player, TimelineAsset, spec } from '@galacean/effects';
import { DefaultVFXItems } from '@galacean/effects-plugin-editor-gizmo';
import { ModelMeshComponent } from '@galacean/effects-plugin-model';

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
});
