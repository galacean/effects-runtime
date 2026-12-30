import {
  Composition, DrawPass, Player, RenderPass, RenderPassEvent, ResourceData, SortingCriteria, ViewFlags, ViewMode, math, type Geometry,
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
    composition.play();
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

  it('highlights selected wireframes without drawing surfaces and keeps outlines for mesh overlays', () => {
    const { renderer } = player.engine;
    const { item, component } = createModelTriangle(composition, true);

    composition.addItem(gizmoEditor.rootItem);
    gizmoEditor.setMode('3d');
    composition.postProcessingEnabled = true;
    composition.camera.renderMode = ViewMode.Wireframe;
    const probe = new RenderPass(renderer);

    probe.renderPassEvent = RenderPassEvent.AfterRendering;
    probe.execute = (target, data) => {
      const list = target.createRendererList({
        cullingResults: data.cullResults!,
        sortingCriteria: SortingCriteria.RendererPriority,
      });

      data.drawPass = DrawPass.None;
      target.drawRendererList(list);
      data.drawPass = DrawPass.Forward;
      target.drawRendererList(list);
    };
    const feature = {
      active: true, create: () => {}, addRenderPasses: () => renderer.enqueuePass(probe), dispose: () => probe.dispose(),
    };
    const execute = renderer.executeRenderPass;
    const draw = renderer.drawGeometry;
    let pass: RenderPass | undefined;
    const draws: Geometry[] = [];
    const scenePasses: DrawPass[] = [];
    const wireframeColors: math.Vector3[] = [];
    const selections: Geometry[] = [];
    const custom: Geometry[] = [];

    renderer.addRendererFeature(feature);
    renderer.executeRenderPass = current => {
      expect(current.name).not.equals('SceneDepthPass');
      if (composition.camera.renderMode === ViewMode.Wireframe) {
        expect(current.name).not.oneOf(['SelectionDepthPass', 'SelectionOutlinePass']);
      }
      pass = current;
      execute.call(renderer, current);
      pass = undefined;
      if (current === probe) {
        expect(renderer.renderingData.drawPass).equals(DrawPass.Forward);
      }
    };
    renderer.drawGeometry = (geometry, matrix, material, index, stateOverrides) => {
      const { drawPass, globalMacros } = renderer.renderingData;

      if (pass?.name === 'DrawTransparentPass') {
        const needsCameraDepth = composition.postProcessingEnabled ||
          (composition.camera.renderMode !== ViewMode.Wireframe && gizmoEditor.editor3D.selectedItems.length > 0);

        expect(!!renderer.renderingData.frameData.get(ResourceData).cameraDepth).equals(needsCameraDepth);
        expect(!!globalMacros.OUTPUT_LINEAR_SPACE).equals(composition.postProcessingEnabled);
        expect(material.isMacroEnabled('OUTPUT_LINEAR_SPACE')).equals(false);
        scenePasses.push(drawPass);
        draws.push(geometry);
      }
      if (pass?.name === 'ModelMeshEdgesPass') {
        scenePasses.push(drawPass);
      }
      if (globalMacros.PREVIEW_BORDER) {
        wireframeColors.push(renderer.renderingData.globalUniforms.vector3s._WireframeColor.clone());
      }
      if (pass?.name === 'SelectionDepthPass') {
        expect(drawPass).equals(DrawPass.Depth);
        selections.push(geometry);
      }
      if (pass === probe) {
        expect(drawPass).equals(DrawPass.Forward);
        expect(globalMacros.PREVIEW_BORDER).equals(undefined);
        if (probe.renderPassEvent === RenderPassEvent.AfterRendering) {
          expect(globalMacros.OUTPUT_LINEAR_SPACE).equals(undefined);
        }
        custom.push(geometry);
      }
      draw.call(renderer, geometry, matrix, material, index, stateOverrides);
    };
    try {
      player.tick(16);
      gizmoEditor.editor3D.select([item]);
      player.tick(16);
      const original = component.subMeshes[0].getEffectsGeometry();

      expect(draws).length(2);
      expect(draws[0]).not.equals(original);
      expect(draws[1]).equals(draws[0]);
      expect(custom).deep.equals([original, original]);
      expect(wireframeColors).deep.equals([new math.Vector3(0, 1, 1), new math.Vector3(0.828, 0.364, 0.003)]);
      expect(selections).length(0);

      composition.camera.renderMode = ViewMode.Lit;
      composition.camera.renderFlags |= ViewFlags.MeshEdges;
      // A second forward draw before the main pass must not duplicate the overlay.
      probe.renderPassEvent = RenderPassEvent.BeforeRenderingTransparents;
      player.tick(16);
      expect(custom).deep.equals([original, original, original]);
      expect(scenePasses).deep.equals([DrawPass.Wireframe, DrawPass.Wireframe, DrawPass.Forward, DrawPass.Wireframe]);
      expect(draws[2]).equals(original);
      expect(wireframeColors[2]).deep.equals(wireframeColors[0]);
      expect(selections).deep.equals([original]);

      feature.active = false;
      composition.camera.renderFlags = ViewFlags.None;
      const other = createModelTriangle(composition, true);

      other.item.renderOrder = item.renderOrder - 1;
      const both = [other.geometry, original];

      const checkDepth = (selected: Geometry[]) => {
        draws.length = 0;
        selections.length = 0;
        player.tick(16);
        expect(draws).deep.equals(both);
        expect(selections).deep.equals(selected);
      };

      // The outline uses the main pass depth regardless of post-processing.
      for (const enabled of [false, true]) {
        composition.postProcessingEnabled = enabled;
        checkDepth([original]);
      }
      gizmoEditor.editor3D.select([item, other.item]);
      checkDepth(both);

      // Without an outline, gizmos can use the bound depth buffer directly.
      gizmoEditor.editor3D.select([]);
      composition.postProcessingEnabled = false;
      checkDepth([]);
    } finally {
      feature.active = false;
      renderer.drawGeometry = draw;
      renderer.executeRenderPass = execute;
    }
  });
});
