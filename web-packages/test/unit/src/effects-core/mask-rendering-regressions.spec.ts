import {
  Camera, ClearFlag, CompositionComponent, DrawPass, FrameComponent, MaskComponent, Engine, SceneRendering, SortingCriteria, SpriteComponent, VFXItem, math, spec,
} from '@galacean/effects';
import type { RendererComponent } from '@galacean/effects';
import type { RenderingDeviceWebGL } from '@galacean/effects-webgl';
import { SpineComponent, TextureAtlas, createSkeletonData } from '@galacean/effects-plugin-spine';
import type { Texture as SpineTexture } from '@galacean/effects-plugin-spine';

const { expect } = chai;

function masks (component: { item: VFXItem }): MaskComponent {
  return component.item.getComponent(MaskComponent) ?? component.item.addComponent(MaskComponent);
}

for (const glType of ['webgl', 'webgl2'] as const) {
  describe(`core/mask-rendering-regressions/${glType}`, () => {
    let engine: Engine;
    const items: VFXItem[] = [];

    beforeEach(() => {
      const canvas = document.createElement('canvas');

      canvas.width = canvas.height = 8;
      engine = new Engine(canvas, { glType });
      engine.renderer.setViewport(0, 0, 8, 8);
    });
    afterEach(() => {
      for (const item of items.splice(0)) { item.dispose(); }
      engine.dispose();
    });

    function item (): VFXItem {
      const result = new VFXItem(engine);

      result.duration = 5;
      result.endBehavior = spec.EndBehavior.freeze;
      items.push(result);

      return result;
    }

    function render (components: RendererComponent[]): boolean[] {
      const scene = new SceneRendering();
      const { renderer } = engine;
      const data = renderer.renderingData;

      for (const component of components) {
        component.onPreRender();
        scene.addRenderer(component);
      }
      data.reset({ camera: new Camera('') }, scene);
      data.cullResults = renderer.cull();
      renderer.setGlobalMatrix('effects_MatrixVP', math.Matrix4.IDENTITY);
      renderer.setGlobalMatrix('effects_MatrixV', math.Matrix4.IDENTITY);
      renderer.clear(ClearFlag.All, math.Color.CLEAR);
      data.drawPass = DrawPass.Forward;
      renderer.drawRendererList(renderer.createRendererList({
        cullingResults: data.cullResults,
        sortingCriteria: SortingCriteria.RendererPriority,
      }));
      renderer.clearRendererLists();
      data.clear();
      const gl = (engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
      const pixels = new Uint8Array(8 * 8 * 4);

      gl.readPixels(0, 0, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      expect(gl.getError()).equals(gl.NO_ERROR);
      expect(engine.renderErrors.size).equals(0);

      return Array.from({ length: 64 }, (_, index) => pixels[index * 4 + 3] > 127);
    }

    function sprite (): SpriteComponent {
      const result = item().addComponent(SpriteComponent);

      result.transform.setSize(2, 2);
      result.onUpdate(0);

      return result;
    }

    function rectangle (id: string, x0: number, y0: number, x1: number, y1: number, operation = spec.MaskOperation.Add): spec.PathMaskData {
      return { id, operation, path: {
        points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
        easingIns: [], easingOuts: [],
        shapes: [{ close: true, indexes: [0, 1, 2, 3].map(point => ({ point, easingIn: 0, easingOut: 0 })) }],
      } };
    }

    function frame (): FrameComponent {
      const result = item().addComponent(FrameComponent);

      result.transform.setSize(2, 2);
      result.initialize();

      return result;
    }

    for (const withPaths of [false, true]) {
      it(`keeps hidden matte depth writes out of the target, paths=${withPaths}`, () => {
        const source = sprite();
        const other = sprite();
        const target = sprite();

        source.fromData({
          id: source.getInstanceId(), item: { id: source.item.getInstanceId() }, dataType: spec.DataType.SpriteComponent,
          renderer: { occlusion: true }, options: {}, trackMatte: { isTrackMatte: true },
        } as spec.SpriteComponentData);
        source.transform.setPosition(0, 0, -0.5);
        source.onUpdate(0);
        other.maskProcessor.isTrackMatte = true;
        other.transform.setPosition(0, 0, -0.25);
        other.material.depthMask = true;
        if (withPaths) {
          masks(source).setMasks([rectangle('left', -1, -1, 0, 1)]);
        }
        target.maskProcessor.addTrackMatteReference(source);
        target.maskProcessor.addTrackMatteReference(other);

        expect(render([source, other, target])).deep.equals(Array.from({ length: 64 }, (_, index) => !withPaths || index % 8 < 4));
        expect(source.material.depthMask).equals(true);
        expect(other.material.depthMask).equals(true);
      });
    }

    it('preserves visible matte depth occlusion', () => {
      const source = sprite();
      const target = sprite();

      source.fromData({
        id: source.getInstanceId(), item: { id: source.item.getInstanceId() }, dataType: spec.DataType.SpriteComponent,
        renderer: { occlusion: true }, options: {},
        trackMatte: { isTrackMatte: true, sourceVisible: true },
      } as spec.SpriteComponentData);
      source.transform.setPosition(0, 0, -0.5);
      source.setColor([1, 0, 0, 1]);
      source.onUpdate(0);
      target.setColor([0, 1, 0, 1]);
      target.maskProcessor.addTrackMatteReference(source);
      expect(render([source, target]).filter(Boolean)).has.length(64);

      const gl = (engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
      const pixel = new Uint8Array(4);

      gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      expect(Array.from(pixel)).deep.equals([255, 0, 0, 255]);
      expect(source.material.depthMask).equals(true);
    });

    it('renders a target in front of a visible occluding matte without self-occlusion', () => {
      const source = sprite();
      const target = sprite();

      source.fromData({
        id: source.getInstanceId(), item: { id: source.item.getInstanceId() }, dataType: spec.DataType.SpriteComponent,
        renderer: { occlusion: true }, options: {},
        trackMatte: { isTrackMatte: true, sourceVisible: true },
      } as spec.SpriteComponentData);
      source.transform.setSize(1, 2);
      source.transform.setPosition(-0.5, 0, 0);
      source.setColor([1, 0, 0, 1]);
      source.priority = 0;
      source.onUpdate(0);

      target.transform.setPosition(0, 0, -0.5);
      target.setColor([0, 1, 0, 1]);
      target.priority = 1;
      target.onUpdate(0);
      target.maskProcessor.addTrackMatteReference(source);

      expect(render([source, target])).deep.equals(Array.from({ length: 64 }, (_, index) => index % 8 < 4));

      const gl = (engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
      const pixel = new Uint8Array(4);

      gl.readPixels(2, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      expect(Array.from(pixel)).deep.equals([0, 255, 0, 255]);
      expect(source.material.depthTest).equals(true);
      expect(source.material.depthMask).equals(true);
    });

    it('clips a foreground target with a hidden matte behind an earlier occluding layer', () => {
      const blocker = sprite();
      const source = sprite();
      const target = sprite();

      blocker.fromData({
        id: blocker.getInstanceId(), item: { id: blocker.item.getInstanceId() }, dataType: spec.DataType.SpriteComponent,
        renderer: { occlusion: true }, options: {},
      } as spec.SpriteComponentData);
      blocker.transform.setPosition(0, 0, -0.25);
      blocker.setColor([1, 0, 0, 1]);
      blocker.priority = 0;
      blocker.onUpdate(0);

      source.maskProcessor.isTrackMatte = true;
      source.transform.setSize(1, 2);
      source.transform.setPosition(-0.5, 0, 0);
      source.priority = 1;
      source.onUpdate(0);

      target.transform.setPosition(0, 0, -0.5);
      target.setColor([0, 1, 0, 1]);
      target.priority = 2;
      target.onUpdate(0);
      target.maskProcessor.addTrackMatteReference(source);

      expect(render([blocker, source, target]).filter(Boolean)).has.length(64);

      const gl = (engine.displayServer.renderingDevice as RenderingDeviceWebGL).gl;
      const leftPixel = new Uint8Array(4);
      const rightPixel = new Uint8Array(4);

      gl.readPixels(2, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, leftPixel);
      gl.readPixels(6, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rightPixel);
      expect(Array.from(leftPixel)).deep.equals([0, 255, 0, 255]);
      expect(Array.from(rightPixel)).deep.equals([255, 0, 0, 255]);
      expect(source.material.depthTest).equals(true);
    });

    it('clips nested Frames without redrawing the outer Frame for the inner Frame', () => {
      const outer = frame();
      const inner = frame();
      const target = sprite();

      outer.transform.setSize(1.5, 2);
      outer.transform.setPosition(-0.25, 0, 0);
      inner.transform.setSize(2, 1);
      inner.transform.setPosition(0, -0.5, 0);
      inner.item.setParent(outer.item);
      target.item.setParent(inner.item);
      outer.onPreRender();
      inner.onPreRender();

      let outerStencilDraws = 0;
      const drawOuter = outer.drawStencilMask.bind(outer);

      outer.drawStencilMask = maskRef => {
        outerStencilDraws++;
        drawOuter(maskRef);
      };

      expect(render([target])).deep.equals(Array.from({ length: 64 }, (_, index) => index < 32 && index % 8 < 6));
      expect(outerStencilDraws).equals(1);
    });

    for (const withPaths of [false, true]) {
      for (const inverted of [false, true]) {
        it(`retains source Frame clipping before matte inversion, paths=${withPaths}, inverted=${inverted}`, () => {
          const parent = frame();
          const source = sprite();
          const target = sprite();

          source.item.setParent(parent.item);
          if (withPaths) {
            masks(parent).setMasks([rectangle('left', -1, -1, 0, 1)]);
          } else {
            parent.transform.setSize(1, 2);
            parent.transform.setPosition(-0.5, 0, 0);
          }
          parent.onPreRender();
          const coverage = Array.from({ length: 64 }, (_, index) => index % 8 < 4);

          expect(render([source])).deep.equals(coverage);
          source.maskProcessor.isTrackMatte = true;
          target.maskProcessor.addTrackMatteReference(source, inverted);
          expect(render([source, target])).deep.equals(coverage.map(value => inverted ? !value : value));
          if (withPaths) {
            masks(parent).enabled = false;
            expect(render([source, target])).deep.equals(coverage.map(() => !inverted));
          }
        });
      }
    }

    for (const inverted of [false, true]) {
      it(`combines nested source Frames with precomposition paths and other mattes, inverted=${inverted}`, () => {
        const composition = item().addComponent(CompositionComponent);
        const outer = frame();
        const inner = frame();
        const source = sprite();
        const other = sprite();
        const target = sprite();

        outer.item.setParent(composition.item);
        inner.item.setParent(outer.item);
        source.item.setParent(inner.item);
        masks(composition).setMasks([rectangle('parent', -1, -1, 1, 0.5)]);
        outer.transform.setSize(1.5, 2);
        outer.transform.setPosition(0.25, 0, 0);
        masks(inner).setMasks([rectangle('left', -2, -2, -0.25, 2)]);
        masks(source).setMasks([rectangle('source', -2, -0.5, 2, 2)]);
        outer.onPreRender();
        inner.onPreRender();

        const coverage = Array.from({ length: 64 }, (_, index) => index % 8 >= 2 && index % 8 < 4 && index >= 16 && index < 48);

        expect(render([source])).deep.equals(coverage);
        source.maskProcessor.isTrackMatte = other.maskProcessor.isTrackMatte = true;
        masks(other).setMasks([rectangle('other', -1, -1, 1, 0)]);
        masks(target).setMasks([rectangle('target', -1, -1, 0.5, 1)]);
        const expected = coverage.map((value, index) => (inverted ? !value : value) && index < 32 && index % 8 < 6);

        for (const references of [[source, other], [other, source]]) {
          target.maskProcessor.clearTrackMatteReferences();
          for (const reference of references) {
            target.maskProcessor.addTrackMatteReference(reference, reference === source && inverted);
          }
          expect(render([source, other, target])).deep.equals(expected);
        }
      });
    }

    it('changes source visibility without changing its matte coverage', () => {
      const source = sprite();
      const target = sprite();

      target.transform.setSize(1, 1);
      target.onUpdate(0);
      target.maskProcessor.addTrackMatteReference(source);
      source.maskProcessor.loadTrackMatte(engine, { trackMatte: { isTrackMatte: true } });
      expect(render([source]).filter(Boolean)).has.length(0);
      expect(render([source, target]).filter(Boolean)).has.length(16);

      source.maskProcessor.loadTrackMatte(engine, { trackMatte: { isTrackMatte: true, sourceVisible: true } });
      expect(render([source, target]).filter(Boolean)).has.length(64);
      expect(render([target]).filter(Boolean)).has.length(16);
    });

    it('uses current Spine size as a matte source without a preceding color draw', () => {
      const source = item().addComponent(SpineComponent);
      const atlas = new TextureAtlas('texture.png\nsize: 1,1\nfilter: Nearest,Nearest\nrepeat: none\nquad\nbounds: 0,0,1,1\n');

      atlas.pages[0].texture = engine.assetServer.whiteTexture as unknown as SpineTexture;
      const skeletonData = createSkeletonData(atlas, {
        bones: [{ name: 'root' }],
        slots: [{ name: 'slot', bone: 'root', attachment: 'quad' }],
        skins: [{ name: 'default', attachments: { slot: { quad: { type: 'region', path: 'quad', width: 1, height: 1 } } } }],
        animations: { idle: {} },
      }, 'json');

      source.fromData({
        id: source.getInstanceId(), item: { id: source.item.getInstanceId() }, dataType: spec.DataType.SpineComponent,
        cache: { atlas, skeletonData },
        options: { activeAnimation: 'idle', activeSkin: 'default', spine: 0, resizeRule: 0, startSize: 1, speed: 1 },
        trackMatte: { isTrackMatte: true },
      } as Parameters<SpineComponent['fromData']>[0]);
      source.initialize();
      source.scaleFactor = 1;
      const target = item().addComponent(SpriteComponent);

      target.transform.setSize(2, 2);
      target.onUpdate(0);
      target.maskProcessor.addTrackMatteReference(source);
      let colorDraws = 0;
      const draw = source.render.bind(source);

      source.render = renderer => { colorDraws++; draw(renderer); };
      expect(render([source, target]).filter(Boolean)).has.length(16);
      source.scaleFactor = 0.5;
      expect(render([source, target]).filter(Boolean)).has.length(4);
      source.startSize = 4;
      expect(render([source, target]).filter(Boolean)).has.length(64);
      masks(source).setMasks([rectangle('left', -1, -1, 0, 1)]);
      expect(render([source, target]).filter(Boolean)).has.length(32);
      expect(colorDraws).equals(0);
    });

    it('clips Spine attachments that create materials after initialization', () => {
      const target = item().addComponent(SpineComponent);
      const atlas = new TextureAtlas('texture.png\nsize: 1,1\nfilter: Nearest,Nearest\nrepeat: none\nquad\nbounds: 0,0,1,1\n');

      atlas.pages[0].texture = engine.assetServer.whiteTexture as unknown as SpineTexture;
      const skeletonData = createSkeletonData(atlas, {
        bones: [{ name: 'root' }],
        slots: [{ name: 'slot', bone: 'root' }],
        skins: [{ name: 'default', attachments: { slot: { quad: { type: 'region', path: 'quad', width: 1, height: 1 } } } }],
        animations: { idle: { slots: { slot: { attachment: [{ time: 0.1, name: 'quad' }] } } } },
      }, 'json');

      target.fromData({
        id: target.getInstanceId(), item: { id: target.item.getInstanceId() }, dataType: spec.DataType.SpineComponent,
        cache: { atlas, skeletonData },
        options: { activeAnimation: 'idle', activeSkin: 'default', spine: 0, resizeRule: 0, startSize: 1, speed: 1 },
      } as Parameters<SpineComponent['fromData']>[0]);
      target.initialize();
      target.scaleFactor = 1;
      const pathMask = masks(target);

      pathMask.setMasks([rectangle('left', -1, -1, 0, 1)]);
      target.onUpdate(200);
      expect(render([target]).filter(Boolean)).has.length(8);
      pathMask.enabled = false;
      expect(render([target]).filter(Boolean)).has.length(16);
    });

    for (const mode of [spec.RenderMode.BILLBOARD, spec.RenderMode.VERTICAL_BILLBOARD, spec.RenderMode.HORIZONTAL_BILLBOARD]) {
      it(`draws rotated and mirrored paths in layer world space for ${spec.RenderMode[mode]}`, () => {
        const target = item().addComponent(SpriteComponent);

        target.fromData({
          id: target.getInstanceId(), item: { id: target.item.getInstanceId() }, dataType: spec.DataType.SpriteComponent,
          renderer: { renderMode: mode }, options: {},
        } as spec.SpriteComponentData);
        target.transform.setSize(2, 2);
        target.transform.setRotation(0, 0, -90);
        target.transform.setScale(-0.5, 0.75, 1);
        target.onUpdate(0);
        const full = render([target]);
        const clipped = full.map((visible, index) => {
          const row = Math.floor(index / 8);

          return visible && row >= 2 && row < 4;
        });

        expect(full.filter(Boolean)).has.length(24);
        masks(target).setMasks([rectangle('left', -1, -1, 0, 1)]);
        expect(render([target])).deep.equals(clipped);
        target.maskProcessor.isTrackMatte = true;
        const consumer = sprite();

        consumer.maskProcessor.addTrackMatteReference(target);
        expect(render([target, consumer])).deep.equals(clipped);
      });
    }

    it('intersects owned paths with Frame clipping and track mattes on a Billboard target', () => {
      const parent = frame();
      const target = item().addComponent(SpriteComponent);
      const source = sprite();

      parent.transform.setSize(1, 2);
      parent.transform.setPosition(-0.5, 0, 0);
      target.item.setParent(parent.item);
      target.fromData({
        id: target.getInstanceId(), item: { id: target.item.getInstanceId() }, dataType: spec.DataType.SpriteComponent,
        renderer: { renderMode: spec.RenderMode.BILLBOARD }, options: {},
      } as spec.SpriteComponentData);
      target.transform.setSize(2, 2);
      target.onUpdate(0);
      masks(target).setMasks([rectangle('left', -0.5, -1, 0, 1)]);
      parent.onPreRender();

      source.transform.setSize(2, 1);
      source.transform.setPosition(0, 0.5, 0);
      source.onUpdate(0);
      source.maskProcessor.isTrackMatte = true;
      target.maskProcessor.addTrackMatteReference(source);

      const expected = Array.from({ length: 64 }, (_, index) => index >= 32 && index % 8 < 2);

      expect(render([source, target])).deep.equals(expected);
    });

    it('keeps enclosing precomposition paths in their own coordinates for a translated billboard', () => {
      const parent = item();
      const composition = parent.addComponent(CompositionComponent);
      const target = item().addComponent(SpriteComponent);

      parent.transform.setPosition(0.5, 0, 0);
      parent.transform.setRotation(0, 0, -90);
      target.item.setParent(parent);
      target.fromData({
        id: target.getInstanceId(), item: { id: target.item.getInstanceId() }, dataType: spec.DataType.SpriteComponent,
        renderer: { renderMode: spec.RenderMode.BILLBOARD }, options: {},
      } as spec.SpriteComponentData);
      target.transform.setSize(2, 2);
      target.transform.setScale(0.5, 0.5, 1);
      target.transform.setRotation(0, 90, 0);
      target.onUpdate(0);
      expect(render([target]).filter(Boolean)).has.length(16);
      masks(composition).setMasks([rectangle('parent-left', -2, -2, 0, 2)]);
      const expected = Array.from({ length: 64 }, (_, index) => {
        const column = index % 8;
        const row = Math.floor(index / 8);

        return column >= 4 && row >= 4 && row < 6;
      });

      expect(render([target])).deep.equals(expected);
      target.maskProcessor.isTrackMatte = true;
      const consumer = sprite();

      consumer.maskProcessor.addTrackMatteReference(target);
      expect(render([target, consumer])).deep.equals(expected);
    });
  });
}
