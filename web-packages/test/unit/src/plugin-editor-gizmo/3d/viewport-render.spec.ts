import {
  Composition, DrawPass, Player, RenderPass, RenderPassEvent, ResourceData, ViewFlags, ViewMode, math, type Geometry,
} from '@galacean/effects';
import { Editor } from '@galacean/effects-plugin-editor-gizmo';
import { createModelTriangle } from '../../plugin-model/model-triangle';

const { expect } = chai;

describe('plugin-editor-gizmo/3d/viewport-render', () => {
  let player: Player;
  let container: HTMLDivElement;
  let composition: Composition;
  let gizmoEditor: Editor;

  before(() => {
    container = document.createElement('div');
    Object.assign(container.style, { width: '800px', height: '600px' });
    document.body.appendChild(container);
    player = new Player({ container, manualRender: true, env: 'editor' });
  });

  beforeEach(() => {
    composition = new Composition(player.engine);
    composition.camera.position = new math.Vector3(0, 0, 12);
    composition.camera.fov = 45;
    gizmoEditor = new Editor(player.engine);
  });

  afterEach(() => {
    gizmoEditor.dispose();
    player.destroyCurrentCompositions();
  });

  after(() => {
    player.dispose();
    container.remove();
  });

  it('restricts wireframes to the scene draw and rebuilds surface depth even with post-processing', () => {
    const { renderer } = player.engine;
    const { item, component } = createModelTriangle(composition, true);

    composition.addItem(gizmoEditor.rootItem);
    gizmoEditor.setMode('3d');
    composition.postProcessingEnabled = true;
    composition.camera.renderMode = ViewMode.Wireframe;
    const probe = new RenderPass(renderer);

    probe.renderPassEvent = RenderPassEvent.AfterRendering;
    probe.execute = (target, data) => {
      data.drawPass = DrawPass.Forward;
      target.drawRenderers([component]);
    };
    const feature = {
      active: true, create: () => {}, addRenderPasses: () => renderer.enqueuePass(probe), dispose: () => probe.dispose(),
    };
    const execute = renderer.executeRenderPass;
    const draw = renderer.drawGeometry;
    let pass: RenderPass;
    const draws: Geometry[] = [];
    const scenePasses: DrawPass[] = [];
    const surfaces: Geometry[] = [];
    const selections: Geometry[] = [];
    const custom: Geometry[] = [];

    renderer.addRendererFeature(feature);
    renderer.executeRenderPass = current => {
      pass = current;
      execute.call(renderer, current);
      if (current === probe) {
        expect(renderer.renderingData.drawPass).equals(DrawPass.Forward);
      }
    };
    renderer.drawGeometry = (geometry, matrix, material, index, overrides) => {
      const { drawPass } = renderer.renderingData;

      if (pass.name === 'DrawTransparentPass') {
        if (composition.postProcessingEnabled) {
          expect(renderer.renderingData.frameData.get(ResourceData).cameraDepth).to.exist;
        }
        scenePasses.push(drawPass);
        draws.push(geometry);
      }
      if (pass.name === 'ModelMeshEdgesPass') {
        scenePasses.push(drawPass);
      }
      if (pass.name === 'SceneDepthPass') {
        expect(drawPass).equals(DrawPass.Forward);
        surfaces.push(geometry);
      }
      if (pass.name === 'SelectionDepthPass') {
        expect(drawPass).equals(DrawPass.Depth);
        selections.push(geometry);
      }
      if (pass === probe) {
        expect(drawPass).equals(DrawPass.Forward);
        custom.push(geometry);
      }
      draw.call(renderer, geometry, matrix, material, index, overrides);
    };
    try {
      player.tick(16);
      gizmoEditor.editor3D.select([item]);
      player.tick(16);
      const original = component.content.subMeshes[0].getEffectsGeometry();

      expect(draws).length(2);
      expect(draws[0]).not.equals(original);
      expect(draws[1]).equals(draws[0]);
      expect(custom).deep.equals([original, original]);
      // Both frames need gizmo depth. Selection shares the second frame's depth.
      expect(surfaces).deep.equals([original, original]);
      expect(selections).deep.equals([original]);

      composition.camera.renderMode = ViewMode.Lit;
      composition.camera.renderFlags |= ViewFlags.MeshEdges;
      // A second forward draw before the main pass must not duplicate the overlay.
      probe.renderPassEvent = RenderPassEvent.BeforeRenderingTransparents;
      player.tick(16);
      expect(custom).deep.equals([original, original, original]);
      expect(scenePasses).deep.equals([DrawPass.Wireframe, DrawPass.Wireframe, DrawPass.Forward, DrawPass.Wireframe]);
      expect(draws[2]).equals(original);
      expect(surfaces).length(2);
      expect(selections).deep.equals([original, original]);

      component.drawModes = DrawPass.Depth;
      player.tick(16);
      expect(scenePasses).length(4);
      expect(custom).length(3);
      expect(selections).deep.equals([original, original, original]);
      expect(surfaces).length(2);

      feature.active = false;
      composition.camera.renderFlags = ViewFlags.None;
      component.drawModes = DrawPass.Default;
      const other = createModelTriangle(composition, true);
      const both = [original, other.geometry];

      const checkDepth = (modes: DrawPass, forward: Geometry[], redrawSurfaces: boolean) => {
        other.component.drawModes = modes;
        draws.length = 0;
        surfaces.length = 0;
        player.tick(16);
        expect(draws).deep.equals(forward);
        expect(surfaces).deep.equals(redrawSurfaces ? forward : []);
      };

      // The outline needs a replay only when the main target has no readable depth.
      for (const enabled of [false, true]) {
        composition.postProcessingEnabled = enabled;
        checkDepth(DrawPass.Depth, [original], !enabled);
        checkDepth(DrawPass.Forward, both, !enabled);
        checkDepth(DrawPass.Default, both, !enabled);
        checkDepth(DrawPass.Wireframe, [original], !enabled);
      }

      // Without an outline, gizmos can use the bound depth buffer directly.
      gizmoEditor.editor3D.select([]);
      composition.postProcessingEnabled = false;
      checkDepth(DrawPass.Depth, [original], false);
      checkDepth(DrawPass.Forward, both, false);
    } finally {
      feature.active = false;
      renderer.drawGeometry = draw;
      renderer.executeRenderPass = execute;
    }
  });
});
