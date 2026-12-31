import {
  ClearFlag, Engine, RenderingDevice, ContextContainer, ContextItem, Composition, Player, PostProcessVolume, RenderPass, RendererComponent,
  DrawPass, FilterMode, Material, RendererFeature, RenderPassEvent, RenderTextureFormat, SortingCriteria, VFXItem, math,
  Camera, FEATHER_GROUP, SceneRendering, ShapeComponent, spec,
} from '@galacean/effects';
import type { Geometry, Renderer, RenderingData } from '@galacean/effects';
import type { RenderingDeviceWebGL } from '@galacean/effects-webgl';
import { RenderingDeviceThree } from '../../../../../packages/effects-threejs/src/rendering-device-three';
import { ThreeComposition } from '../../../../../packages/effects-threejs/src/three-composition';
import { ThreeMaterial } from '../../../../../packages/effects-threejs/src/material/three-material';
import { VectorFeatherRenderer } from '../../../../../packages/effects-core/src/math/shape/vector-feather-renderer';

const { expect } = chai;

describe('render-pipeline/ContextContainer', () => {
  class EffectData extends ContextItem {
    value?: object;

    override reset (): void {
      this.value = undefined;
    }
  }

  it('enforces typed creation and resets entries before reuse', () => {
    const frameData = new ContextContainer();

    expect(frameData.contains(EffectData)).equals(false);
    expect(() => frameData.get(EffectData)).to.throw('has not been created');
    const effect = frameData.create(EffectData);

    effect.value = {};
    expect(frameData.get(EffectData)).equals(effect);
    expect(frameData.getOrCreate(EffectData)).equals(effect);
    expect(() => frameData.create(EffectData)).to.throw('has already been created');
    frameData.dispose();
    expect(frameData.contains(EffectData)).equals(false);
    expect(effect.value).equals(undefined);
    expect(frameData.getOrCreate(EffectData)).equals(effect);
  });

  it('keeps extension data isolated between render invocations', () => {
    const outer = new ContextContainer();
    const inner = new ContextContainer();
    const value = {};

    outer.create(EffectData).value = value;
    inner.create(EffectData).value = {};
    inner.dispose();
    expect(outer.get(EffectData).value).equals(value);
    outer.dispose();
  });
});

for (const renderFramework of ['webgl', 'webgl2'] as const) {
  describe(`webgl/render-pipeline/${renderFramework}`, () => {
    let player: Player;

    beforeEach(() => {
      player = new Player({ canvas: document.createElement('canvas'), manualRender: true, doNotHandleContextLost: false, renderFramework });
      player.canvas.width = player.canvas.height = 32;
    });
    afterEach(() => player.dispose());

    function addDraw (composition: Composition, render: (renderer: Renderer) => void) {
      const component = new RendererComponent(player.engine);

      component.render = render;
      composition.sceneRendering.addRenderer(component);

      return component;
    }

    function renderCamera (composition: Composition) {
      player.engine.renderingServer.renderCamera(composition.sceneRendering, {
        camera: composition.camera,
        postProcessEnabled: composition.postProcessingEnabled,
      });
    }

    describe('shape feather delegation', () => {
      let indicatorSoS: boolean;

      beforeEach(() => {
        indicatorSoS = VectorFeatherRenderer.indicatorSoS;
      });
      afterEach(() => {
        VectorFeatherRenderer.indicatorSoS = indicatorSoS;
      });

      interface ShapeOverrides {
        width?: number,
        fills?: spec.PaintData[],
        strokes?: spec.PaintData[],
        featherRadius?: number,
        strokeWidth?: number,
        strokeCap?: spec.LineCap,
        strokeTrimPath?: spec.TrimPathData,
        strokeAlignment?: number,
        variableWidthPoints?: spec.VariableWidthPoint[],
      }

      function createShape (overrides: ShapeOverrides = {}) {
        const item = new VFXItem(player.engine);
        const shape = item.addComponent(ShapeComponent);
        const data = {
          id: shape.getInstanceId(), item: { id: item.getInstanceId() },
          dataType: spec.DataType.ShapeComponent,
          type: spec.ShapePrimitiveType.Rectangle, width: 4, height: 4, roundness: 0,
          fills: [{ type: spec.FillType.Solid as const, color: { r: 1, g: 0, b: 0, a: 1 } }], strokes: [],
          featherRadius: 0.25, ...overrides,
        };

        shape.fromData(data);
        item.setActive(true);
        shape.initialize();
        shape.onUpdate(0);

        return shape;
      }

      function renderShape (shape: ShapeComponent, prepareFeather = true) {
        const scene = new SceneRendering();

        scene.addRenderer(shape);
        if (prepareFeather) {
          scene.addRenderer(shape, FEATHER_GROUP);
        }
        player.engine.renderingServer.renderCamera(scene, { camera: new Camera('shape-feather'), clearColor: math.Color.CLEAR });
      }

      function readPixel (x: number, y: number) {
        const gl = (player.engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
        const pixel = new Uint8Array(4);

        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        expect(gl.getError()).equals(gl.NO_ERROR);
        expect(player.engine.renderErrors.size).equals(0);

        return Array.from(pixel);
      }

      it('preserves ordinary geometry for picking and drawing without an atlas', () => {
        const shape = createShape();
        const ordinary = createShape({ featherRadius: 0 });

        expect(shape.getHitTestParams(true)?.triangles).deep.equals(ordinary.getHitTestParams(true)?.triangles);
        renderShape(shape, false);
        expect(readPixel(13, 17)).deep.equals([255, 0, 0, 255]);
      });

      it('retains inside alignment and the source width profile after trimming a feathered stroke', () => {
        const shape = createShape({
          fills: [],
          strokes: [{ type: spec.FillType.Solid, color: { r: 1, g: 0, b: 0, a: 1 } }],
          strokeWidth: 1,
          strokeAlignment: 1,
          strokeTrimPath: { start: 0, end: 0.25, offset: 0, mode: 0 },
          variableWidthPoints: [
            { position: 0, ascent: 1, descent: 1 },
            { position: 0.25, ascent: 0.05, descent: 0.05 },
            { position: 0.5, ascent: 1, descent: 1 },
            { position: 1, ascent: 1, descent: 1 },
          ],
        });

        for (const prepareFeather of [false, true]) {
          renderShape(shape, prepareFeather);
          expect(readPixel(20, 19)[0]).greaterThan(100); // Thick end of the top edge.
          expect(readPixel(11, 19)[3]).equals(0); // Thin end at the same depth.
          expect(readPixel(20, 25)[3]).equals(0); // Outside an inside-aligned stroke.
        }
      });

      for (const mode of [true, false]) {
        it(`renders trimmed round strokes with indicatorSoS=${mode}`, () => {
          VectorFeatherRenderer.indicatorSoS = mode;
          const shape = createShape({
            fills: [],
            strokes: [{ type: spec.FillType.Solid, color: { r: 1, g: 0, b: 0, a: 1 } }],
            strokeWidth: 0.8,
            strokeCap: spec.LineCap.Round,
            strokeTrimPath: { start: 0, end: 0.25, offset: 0, mode: 0 },
          });

          renderShape(shape);
          expect(readPixel(15, 22)[0]).greaterThan(100);
          expect(readPixel(15, 9)[3]).equals(0);
        });

        it(`owns and disposes fill/stroke resources with indicatorSoS=${mode}`, () => {
          VectorFeatherRenderer.indicatorSoS = mode;
          const shape = createShape({
            strokes: [{ type: spec.FillType.Solid, color: { r: 0, g: 0, b: 1, a: 1 } }],
            strokeWidth: 0.6,
          });
          const geometries = new Set<Geometry>();
          const materials = new Set<Material>();
          const renderer = player.renderer;
          const drawGeometry = renderer.drawGeometry.bind(renderer);

          renderer.drawGeometry = (geometry, matrix, material, ...args) => {
            geometries.add(geometry);
            materials.add(material);
            drawGeometry(geometry, matrix, material, ...args);
          };
          renderShape(shape);
          expect(readPixel(13, 17)).deep.equals([255, 0, 0, 255]);
          const stroke = readPixel(23, 17);

          expect(stroke[2]).greaterThan(20);
          expect(stroke[2]).greaterThan(stroke[0]);
          shape.dispose();
          geometries.forEach(geometry => expect(geometry.isDisposed()).equals(true));
          materials.forEach(material => expect(material.isRegistered).equals(false));
        });
      }

      it('registers feather materials for stencil clipping', () => {
        const mask = createShape({ width: 2 });

        mask.transform.setPosition(1, 0, 0);
        mask.maskProcessor.isTrackMatte = true;
        mask.onApplyAnimationProperties();
        mask.onUpdate(0);
        const shape = createShape();

        shape.maskProcessor.addTrackMatteReference(mask);
        renderShape(shape);
        expect(mask.featherRenderer.enabled).equals(false);
        expect(readPixel(12, 17)[3]).equals(0);
        expect(readPixel(19, 17)).deep.equals([255, 0, 0, 255]);
      });
    });

    it('shares pass instances and isolates camera, uniforms and scene lists', () => {
      const first = new Composition(player.engine);
      const second = new Composition(player.engine);
      const seen: RenderPass[] = [];
      const renderer = player.renderer;
      const idle = renderer.renderingData;
      const execute = renderer.executeRenderPass.bind(renderer);

      renderer.executeRenderPass = pass => {
        if (pass.name !== 'DrawScreenSpaceUIPass') {
          seen.push(pass);
        }
        execute(pass);
      };

      first.camera.position = first.camera.position.set(2, 0, 8);
      second.camera.position = second.camera.position.set(-3, 0, 8);
      addDraw(first, renderer => {
        expect(renderer.renderingData.cameraData!.camera).equals(first.camera);
        expect(renderer.renderingData.cullResults!.visibleRenderers).has.length(1);
        expect(renderer.renderingData.globalUniforms.floats.firstOnly).equals(undefined);
        renderer.setGlobalFloat('firstOnly', 42);
      });
      addDraw(second, renderer => {
        expect(renderer.renderingData.cameraData!.camera).equals(second.camera);
        expect(renderer.renderingData.globalUniforms.vector3s.effects_WorldSpaceCameraPos.x).equals(-3);
        expect(renderer.renderingData.globalUniforms.floats.firstOnly).equals(undefined);
        expect(renderer.renderingData.cullResults!.visibleRenderers).has.length(1);
      });
      player.engine.renderingServer.render([first, second]);
      player.engine.renderingServer.render([second, first]);
      expect(new Set(seen).size).equals(2);
      expect(renderer.renderingData).equals(idle);
    });

    it('uploads each scene camera uniforms to the GPU', () => {
      const first = new Composition(player.engine);
      const second = new Composition(player.engine);
      const gl = (player.engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
      const material = new Material(player.engine, {
        shader: {
          vertex: `
            precision highp float;
            uniform mat4 effects_MatrixInvV;
            uniform mat4 effects_MatrixV;
            uniform mat4 effects_MatrixVP;
            uniform mat4 _MatrixP;
            uniform vec3 effects_WorldSpaceCameraPos;
            void main() {
              gl_Position = (effects_MatrixInvV + effects_MatrixV + effects_MatrixVP + _MatrixP)
                * vec4(effects_WorldSpaceCameraPos, 1.0);
            }
          `,
          fragment: 'precision highp float; void main() { gl_FragColor = vec4(1.0); }',
        },
      });

      first.camera.position.set(2, 1, 8);
      second.camera.position.set(-3, 4, 6);
      for (const composition of [first, second]) {
        addDraw(composition, renderer => {
          material.use(renderer);
          const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram;
          const camera = composition.camera;
          const matrices = {
            effects_MatrixInvV: camera.getInverseViewMatrix(),
            effects_MatrixV: camera.getViewMatrix(),
            effects_MatrixVP: camera.getViewProjectionMatrix(),
            _MatrixP: camera.getProjectionMatrix(),
          };

          for (const [name, matrix] of Object.entries(matrices)) {
            const value = gl.getUniform(program, gl.getUniformLocation(program, name)!);

            expect(Array.from(value), name).deep.equals(Array.from(new Float32Array(matrix.elements)));
          }
          const position = gl.getUniform(program, gl.getUniformLocation(program, 'effects_WorldSpaceCameraPos')!);

          expect(Array.from(position)).deep.equals([camera.position.x, camera.position.y, camera.position.z]);
        });
      }
      player.engine.renderingServer.render([first, second]);
      player.engine.renderingServer.render([second, first]);
      material.dispose();
    });

    it('keeps shared post-processing passes alive when one composition is destroyed', () => {
      const first = new Composition(player.engine);
      const second = new Composition(player.engine);
      const renderer = player.renderer;
      const execute = renderer.executeRenderPass.bind(renderer);
      const seen: RenderPass[][] = [[], []];
      let index = 0;

      first.postProcessingEnabled = second.postProcessingEnabled = true;
      renderer.executeRenderPass = pass => { seen[index].push(pass); execute(pass); };
      renderCamera(first);
      first.dispose();
      index = 1;
      renderCamera(second);
      expect(seen[0]).has.length(4);
      expect(seen[1]).deep.equals(seen[0]);
      for (const pass of seen[0]) {
        expect(pass.isDisposed).equals(false);
      }
      player.dispose();
      for (const pass of seen[0]) {
        expect(pass.isDisposed).equals(true);
      }
    });

    it('creates feature passes once and schedules them independently for each camera', () => {
      const first = new Composition(player.engine);
      const second = new Composition(player.engine);
      const renderer = player.renderer;
      const draws: DrawPass[] = [];
      let creations = 0;
      let callbacks = 0;
      let disposals = 0;

      class Extension extends RenderPass {
        override execute (renderer: Renderer, data: RenderingData) {
          data.drawPass = DrawPass.Forward;
          renderer.drawRendererList(renderer.createRendererList({
            cullingResults: data.cullResults!,
            sortingCriteria: SortingCriteria.RendererPriority,
            group: 'extension',
          }));
        }
      }
      class Feature extends RendererFeature {
        pass: RenderPass;

        override create (renderer: Renderer) {
          creations++;
          this.pass = new Extension(renderer);
        }

        override addRenderPasses (renderer: Renderer, data: RenderingData) {
          callbacks++;
          if (data.cameraData!.camera === first.camera) {
            renderer.enqueuePass(this.pass);
          }
        }

        override dispose () {
          disposals++;
          this.pass.dispose();
        }
      }
      const feature = new Feature();

      renderer.addRendererFeature(feature);
      renderer.addRendererFeature(feature);
      const mesh = new RendererComponent(player.engine);

      mesh.render = target => draws.push(target.renderingData.drawPass);
      first.sceneRendering.addRenderer(mesh, 'extension');
      second.sceneRendering.addRenderer(mesh, 'extension');
      renderer.renderingData.reset({ camera: first.camera }, first.sceneRendering);
      const list = renderer.createRendererList({
        cullingResults: renderer.cull(),
        sortingCriteria: SortingCriteria.None,
        group: 'extension',
      });

      renderer.drawRendererList(list);
      renderer.renderingData.drawPass = DrawPass.Wireframe;
      renderer.drawRendererList(list);
      expect(draws).deep.equals([DrawPass.None, DrawPass.Wireframe]);
      draws.length = 0;
      renderer.clearRendererLists();
      renderCamera(first);
      renderCamera(second);
      expect(creations).equals(1);
      expect(callbacks).equals(2);
      expect(draws).deep.equals([DrawPass.Forward]);
      feature.active = false;
      renderCamera(first);
      expect(draws).has.length(1);
      expect(callbacks).equals(2);
      feature.active = true;
      renderCamera(first);
      expect(draws).deep.equals([DrawPass.Forward, DrawPass.Forward]);
      expect(creations).equals(1);
      renderer.enqueuePass(feature.pass);
      renderCamera(second);
      expect(draws).deep.equals([DrawPass.Forward, DrawPass.Forward]);
      renderer.dispose();
      renderer.dispose();
      expect(disposals).equals(1);
      expect(feature.pass.isDisposed).equals(true);
    });

    it('sorts pass events and preserves enqueue order within an event', () => {
      const composition = new Composition(player.engine);
      const renderer = player.renderer;
      const executed: string[] = [];
      const execute = renderer.executeRenderPass.bind(renderer);

      class Feature extends RendererFeature {
        passes: RenderPass[] = [];

        override create (renderer: Renderer) {
          const events: [string, RenderPassEvent][] = [
            ['overlay', RenderPassEvent.AfterRendering],
            ['after-post', RenderPassEvent.AfterRenderingPostProcessing],
            ['after-transparents-first', RenderPassEvent.AfterRenderingTransparents],
            ['skybox', RenderPassEvent.BeforeRenderingSkybox],
            ['background', RenderPassEvent.BeforeRendering],
            ['after-opaques', RenderPassEvent.AfterRenderingOpaques],
            ['after-transparents-second', RenderPassEvent.AfterRenderingTransparents],
          ];

          this.passes = events.map(([name, event]) => {
            const pass = new RenderPass(renderer);

            pass.name = name;
            pass.renderPassEvent = event;

            return pass;
          });
        }

        override addRenderPasses (renderer: Renderer) {
          for (const pass of this.passes) {
            renderer.enqueuePass(pass);
          }
        }

        override dispose () {
          for (const pass of this.passes) {
            pass.dispose();
          }
        }
      }

      renderer.addRendererFeature(new Feature());
      renderer.executeRenderPass = pass => {
        executed.push(pass.name);
        execute(pass);
      };
      composition.postProcessingEnabled = true;
      renderCamera(composition);
      expect(executed).deep.equals([
        'background', 'DrawOpaquePass', 'after-opaques', 'skybox', 'DrawTransparentPass',
        'after-transparents-first', 'after-transparents-second',
        'BloomPass', 'ToneMappingPass', 'after-post', 'overlay',
      ]);
    });

    it('releases RTs and restores context, framebuffer and viewport after rendering', () => {
      const composition = new Composition(player.engine);
      const renderer = player.renderer;
      const idle = renderer.renderingData;
      const acquired = new Set<unknown>();
      const get = renderer.getTemporaryRT.bind(renderer);
      const release = renderer.releaseTemporaryRT.bind(renderer);

      renderer.getTemporaryRT = (...args) => {
        const rt = get(...args);

        acquired.add(rt);

        return rt;
      };
      renderer.releaseTemporaryRT = rt => { acquired.delete(rt); release(rt); };
      composition.postProcessingEnabled = true;
      const component = addDraw(composition, () => {});

      renderer.setFramebuffer(null);
      player.engine.displayServer.renderingDevice.setViewport(1, 2, 8, 12);
      renderCamera(composition);
      expect(acquired.size).equals(0);
      expect(renderer.renderingData).equals(idle);
      expect(renderer.getFramebuffer()).equals(null);
      expect(renderer.getViewport()).deep.equals([1, 2, 8, 12]);
      composition.sceneRendering.removeRenderer(component);
      expect(() => renderCamera(composition)).not.to.throw();
      expect(acquired.size).equals(0);
    });

    it('uses the output target dimensions and returns all Bloom targets', () => {
      const composition = new Composition(player.engine);
      const renderer = player.renderer;
      const target = renderer.getTemporaryRT('output', 8, 16, 16, FilterMode.Bilinear, RenderTextureFormat.RGBA32);
      const acquired = new Set<unknown>();
      const get = renderer.getTemporaryRT.bind(renderer);
      const release = renderer.releaseTemporaryRT.bind(renderer);
      const volume = new PostProcessVolume(player.engine);

      composition.globalVolume = volume;
      volume.bloom.active = true;
      renderer.getTemporaryRT = (...args) => {
        expect(args[1]).at.most(8);
        expect(args[2]).at.most(16);
        const rt = get(...args);

        acquired.add(rt);

        return rt;
      };
      renderer.releaseTemporaryRT = rt => { acquired.delete(rt); release(rt); };
      addDraw(composition, renderer => {
        expect(renderer.getViewport()).deep.equals([0, 0, 8, 16]);
        renderer.clear(ClearFlag.Color, math.Color.GREEN);
      });
      player.engine.renderingServer.renderCamera(composition.sceneRendering, {
        camera: composition.camera, targetTexture: target, postProcessEnabled: true,
      });
      expect(acquired.size).equals(0);
      expect(target.getColorTextures()[0].isDestroyed).equals(false);
      renderer.releaseTemporaryRT(target);
    });

    it('moves enabled components between composition registries and unregisters disabled components', () => {
      const first = new Composition(player.engine);
      const second = new Composition(player.engine);
      const item = new VFXItem(player.engine);
      const component = item.addComponent(RendererComponent);
      const cameras: unknown[] = [];

      component.render = renderer => cameras.push(renderer.renderingData.cameraData!.camera);
      first.addItem(item);
      renderCamera(first);
      renderCamera(second);
      expect(cameras).deep.equals([first.camera]);
      second.addItem(item);
      cameras.length = 0;
      renderCamera(first);
      renderCamera(second);
      expect(cameras).deep.equals([second.camera]);
      component.enabled = false;
      renderCamera(second);
      expect(cameras).has.length(1);
    });

    it('reuses post-processing passes after resize and WebGL context restoration', async function () {
      this.timeout(5000);
      const engine = player.engine.displayServer.renderingDevice as RenderingDeviceWebGL;
      const extension = engine.gl.getExtension('WEBGL_lose_context');

      if (!extension) {
        this.skip();

        return;
      }
      const composition = new Composition(player.engine);
      const renderer = player.renderer;
      const volume = new PostProcessVolume(player.engine);
      const passes = new Set<RenderPass>();
      const execute = renderer.executeRenderPass.bind(renderer);

      composition.postProcessingEnabled = true;
      composition.globalVolume = volume;
      volume.bloom.active = true;
      renderer.executeRenderPass = pass => { passes.add(pass); execute(pass); };
      addDraw(composition, renderer => renderer.clear(ClearFlag.Color, math.Color.GREEN));
      renderCamera(composition);
      player.canvas.width = 17;
      player.canvas.height = 9;
      renderCamera(composition);
      const restored = new Promise<void>(resolve => player.engine.once('contextrestored', () => resolve()));

      player.canvas.addEventListener('webglcontextlost', () => {
        window.setTimeout(() => extension.restoreContext(), 0);
      }, { once: true });
      extension.loseContext();
      await restored;
      renderCamera(composition);
      expect(passes.size).equals(4);
      expect(player.engine.renderErrors.size).equals(0);
      expect(engine.gl.getError()).equals(engine.gl.NO_ERROR);
      const pixel = new Uint8Array(4);

      engine.gl.readPixels(0, 0, 1, 1, engine.gl.RGBA, engine.gl.UNSIGNED_BYTE, pixel);
      expect(Array.from(pixel)).deep.equals([0, 255, 0, 255]);
    });

    it('provides the same isolated inputs to the Three.js backend without native passes', () => {
      const createDevice = RenderingDevice.create;
      const context = (player.engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
      let engine: Engine;

      try {
        RenderingDevice.create = owner => new RenderingDeviceThree(owner);
        engine = new Engine(player.canvas, { manualRender: true, ownsCanvas: false });
      } finally {
        RenderingDevice.create = createDevice;
      }
      const device = engine.displayServer.renderingDevice as RenderingDeviceThree;

      device.setContext(context);
      const composition = new ThreeComposition(engine);
      const material = new ThreeMaterial(engine);
      const renderer = engine.renderer;
      let calls = 0;

      renderer.executeRenderPass = () => { throw new Error('unexpected native pass'); };
      addDraw(composition, render => {
        expect(render).equals(renderer);
        expect(render.renderingData.drawPass).equals(DrawPass.Forward);
        expect(render.renderingData.cameraData!.camera).equals(composition.camera);
        expect(material.use(render)).equals(null);
        expect(material.getMatrix('effects_MatrixVP')).deep.equals(composition.camera.getViewProjectionMatrix());
        calls++;
      });
      const previousData = engine.renderer.renderingData;

      device.drawComposition(composition);
      expect(engine.renderer.renderingData).equals(previousData);
      expect(calls).equals(1);
      const previousComposition = device.composition;

      renderer.drawRendererList = () => {
        throw new Error('render failed');
      };
      expect(() => device.drawComposition(composition)).to.throw('render failed');
      expect(engine.renderer.renderingData).equals(previousData);
      expect(device.composition).equals(previousComposition);
      engine.dispose();
    });
  });
}
