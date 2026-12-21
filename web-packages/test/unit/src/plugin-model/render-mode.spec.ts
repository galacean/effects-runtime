import { Composition, DrawPass, Player, SpriteComponent, ViewFlags, ViewMode, type Geometry, type Material, type RenderStateOverrides } from '@galacean/effects';
import type { RenderingDeviceWebGL } from '@galacean/effects-webgl';
import { createModelTriangle } from './model-triangle';

const { expect } = chai;

interface Draw {
  geometry: Geometry,
  material: Material,
  stateOverrides?: RenderStateOverrides,
  wireframe?: boolean,
  debugProgram?: WebGLProgram,
  debugMode?: ViewMode,
}

describe('plugin-model/render-mode', () => {
  let player: Player;
  let composition: Composition;

  before(() => {
    player = new Player({ canvas: document.createElement('canvas'), manualRender: true });
  });

  beforeEach(() => {
    composition = new Composition(player.engine);
  });

  afterEach(() => player.destroyCurrentCompositions());
  after(() => player.dispose());

  function render (camera = composition.camera) {
    const { renderer, renderingServer } = player.engine;
    const gl = (player.engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
    const draw = renderer.drawGeometry;
    const draws: Draw[] = [];

    renderer.drawGeometry = (geometry, matrix, material, index, stateOverrides) => {
      const record: Draw = { geometry, material, stateOverrides };
      const { globalMacros } = renderer.renderingData;

      draw.call(renderer, geometry, matrix, material, index, stateOverrides);
      if (globalMacros.PREVIEW_BORDER) {
        record.wireframe = true;
      }
      if (globalMacros.DEBUG_OUTPUT) {
        const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram;

        record.debugProgram = program;
        record.debugMode = gl.getUniform(program, gl.getUniformLocation(program, '_DebugMaterialMode')!);
      }
      draws.push(record);
    };
    try {
      renderingServer.renderCamera(composition.sceneRendering, { camera });
    } finally {
      renderer.drawGeometry = draw;
    }

    return draws;
  }

  it('isolates modes when two cameras render the same mesh without an editor', () => {
    const { camera } = composition;
    const other = new Composition(player.engine);
    const { component, geometry, material } = createModelTriangle(composition);

    player.tick(16);
    expect(camera.renderMode).equals(ViewMode.Lit);
    expect(camera.renderFlags).equals(ViewFlags.None);
    camera.renderMode = ViewMode.Wireframe;
    const [lines] = render();

    expect(Array.from(lines.geometry.getIndexData())).deep.equals([0, 1, 1, 2, 2, 0]);
    expect(lines.material).equals(material);
    expect(lines.wireframe).equals(true);
    expect(lines.stateOverrides?.depthMask).equals(true);
    expect(material.isMacroEnabled('PREVIEW_BORDER')).equals(false);
    const normal = render(other.camera);

    expect(normal).length(1);
    expect(normal[0]).deep.equals({ geometry, material, stateOverrides: undefined });
    const second = createModelTriangle(composition);

    player.tick(16);
    other.camera.renderFlags |= ViewFlags.MeshEdges;
    const overlay = render(other.camera);

    expect(overlay).length(4);
    expect(overlay[0]).deep.equals(normal[0]);
    expect(overlay[1].geometry).equals(second.geometry);
    expect(overlay[2].geometry).equals(lines.geometry);
    expect(overlay[2].stateOverrides?.depthMask).equals(false);
    expect(overlay[3].wireframe).equals(true);
    second.component.enabled = false;
    const sprite = second.item.addComponent(SpriteComponent);

    sprite.priority = component.priority + 1;
    sprite.onUpdate(0);
    camera.renderFlags |= ViewFlags.MeshEdges;
    expect(render()).deep.equals([lines]);
    camera.renderMode = ViewMode.Lit;
    expect(render()).deep.equals([normal[0], { geometry: sprite.geometry, material: sprite.material, stateOverrides: undefined }, overlay[2]]);
    sprite.enabled = false;
    component.drawModes = DrawPass.Default;
    expect(render()).deep.equals(normal);
    component.drawModes = DrawPass.None;
    expect(render()).length(0);
    component.drawModes = DrawPass.Default | DrawPass.Wireframe;
    expect(render()).deep.equals([normal[0], overlay[2]]);
    camera.renderFlags &= ~ViewFlags.MeshEdges;
    expect(lines.geometry.isDisposed()).equals(false);
    expect(render()).deep.equals(normal);
    expect(other.camera.renderFlags).equals(ViewFlags.MeshEdges);
    other.dispose();
    expect(overlay[2].geometry.isDisposed()).equals(false);
    composition.dispose();
    expect(lines.geometry.isDisposed()).equals(true);
  });

  it('updates the wireframe for a changed index offset and drops cached edges when the mesh leaves', () => {
    const { geometry, component, material } = createModelTriangle(composition);

    geometry.setIndexData(new Uint16Array([0, 1, 2, 2, 1, 0]));
    geometry.subMeshes = [{ offset: 0, vertexCount: 3, indexCount: 3 }];
    player.tick(16);
    composition.camera.renderMode = ViewMode.Wireframe;
    const [lines] = render();

    expect(Array.from(lines.geometry.getIndexData())).deep.equals([0, 1, 1, 2, 2, 0]);
    geometry.subMeshes[0].offset = 3 * Uint16Array.BYTES_PER_ELEMENT;
    expect(Array.from(render()[0].geometry.getIndexData())).deep.equals([2, 1, 1, 0, 0, 2]);
    geometry.setIndexSubData(3, [0, 2, 1]);
    expect(Array.from(render()[0].geometry.getIndexData())).deep.equals([0, 2, 2, 1, 1, 0]);
    component.enabled = false;
    player.tick(16);
    expect(lines.geometry.isDisposed()).equals(true);
    expect(material.isDestroyed).equals(false);
    expect(geometry.isDisposed()).equals(false);
  });

  it('overlays edges on model views and keeps the original material when data is missing', () => {
    const { camera } = composition;
    const { material } = createModelTriangle(composition);

    player.tick(16);
    const macros = { ...material.enabledMacros };
    const programs = new Set<WebGLProgram>();
    const views = [
      ViewMode.Unlit, ViewMode.UV, ViewMode.BaseColor, ViewMode.Opacity, ViewMode.WorldNormal,
      ViewMode.Metallic, ViewMode.Roughness, ViewMode.MaterialAO, ViewMode.Emissive, ViewMode.Clay,
    ];

    camera.renderFlags |= ViewFlags.MeshEdges;
    for (const mode of views) {
      camera.renderMode = mode;
      const [surface, edges] = render();

      expect(surface.material).equals(material);
      expect(edges.wireframe).equals(true);
      expect(edges.debugMode).equals(undefined);
      if (mode === ViewMode.MaterialAO) {
        expect(surface.stateOverrides).equals(undefined);
        expect(surface.debugMode).equals(undefined);
      } else {
        expect(surface.debugMode).equals(mode);
        expect(surface.stateOverrides?.blending).equals(mode === ViewMode.Unlit ? undefined : false);
        programs.add(surface.debugProgram!);
      }
    }
    expect(programs.size).equals(1);
    camera.renderMode = ViewMode.Lit;
    camera.renderFlags = ViewFlags.None;
    const [lit] = render();

    expect(lit).includes({ material, stateOverrides: undefined });
    expect(lit.debugMode).equals(undefined);
    expect(material.enabledMacros).deep.equals(macros);
    expect(player.engine.renderErrors.size).equals(0);
  });
});
