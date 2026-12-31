import { Camera, Player, RenderPass, RendererComponent, SceneRendering, SortingCriteria, type RendererList } from '@galacean/effects';

const { expect } = chai;

describe('webgl/gl-render-pass', () => {
  let player: Player;

  beforeEach(() => {
    player = new Player({ canvas: document.createElement('canvas'), manualRender: true });
  });
  afterEach(() => player.dispose());

  function cull (scene: SceneRendering) {
    const { renderer } = player;

    renderer.renderingData.reset({ camera: new Camera('') }, scene);

    return renderer.cull();
  }

  it('uses the currently bound viewport', () => {
    const renderer = player.renderer;
    const pass = new RenderPass(renderer);

    renderer.setViewport(1, 2, 32, 16);
    expect(pass.viewport).deep.equals([1, 2, 32, 16]);
    pass.dispose();
  });

  it('keeps registration order during culling and applies stable priority order on first draw', () => {
    const { renderer } = player;
    const scene = new SceneRendering();
    const meshes: RendererComponent[] = [];
    const draws: RendererComponent[] = [];

    function draw (list: RendererList) {
      draws.length = 0;
      renderer.drawRendererList(list);

      return draws;
    }

    for (const priority of [2, 1, 1, 0]) {
      const mesh = new RendererComponent(player.engine);

      mesh.priority = priority;
      mesh.render = () => {
        draws.push(mesh);
      };
      scene.addRenderer(mesh);
      meshes.push(mesh);
    }

    scene.addRenderer(meshes[0]);
    const cullingResults = cull(scene);
    const params = { cullingResults, sortingCriteria: SortingCriteria.RendererPriority };
    const first = renderer.createRendererList(params);
    const second = renderer.createRendererList(params);
    const priorityOrder = [meshes[3], meshes[1], meshes[2], meshes[0]];

    expect(cullingResults.visibleRenderers).deep.equals(meshes);
    expect(draw(first)).deep.equals(priorityOrder);
    meshes[0].priority = -1;
    expect(draw(second)).deep.equals([meshes[0], meshes[3], meshes[1], meshes[2]]);
    expect(draw(first)).deep.equals(priorityOrder);
    expect(draw(renderer.createRendererList({ cullingResults, sortingCriteria: SortingCriteria.None }))).deep.equals(meshes);
    expect(draw(renderer.createRendererList({ ...params, group: 'gizmo' }))).deep.equals([]);
    expect(cullingResults.visibleRenderers).deep.equals(meshes);
    renderer.clearRendererLists();
    scene.removeRenderer(meshes[0]);
    scene.removeRenderer(meshes[0]);
    expect(cull(scene).visibleRenderers).deep.equals(meshes.slice(1));
    scene.clear();
    expect(cull(scene).visibleRenderers).deep.equals([]);
  });

  it('collects extension groups independently of scene objects', () => {
    const scene = new SceneRendering();
    const mesh = new RendererComponent(player.engine);

    scene.addRenderer(mesh, 'gizmo');
    const results = cull(scene);

    expect(results.visibleRenderers).deep.equals([]);
    expect(results.groups.get('gizmo')).deep.equals([mesh]);
    scene.removeRenderer(mesh, 'gizmo');
    expect(cull(scene).groups.has('gizmo')).equals(false);
  });
});
