import { InputEventKey, InputEventMouseButton, InputEventMouseMotion, MouseButton, MouseButtonMask, spec, type Engine, type VFXItem } from '@galacean/effects';
import type { Control } from '@galacean/effects-plugin-gui';
import { Box2 } from '@galacean/effects-math/es/extension/index';
import { RulerGizmo, type RulerActionEvent } from '../../../../../../plugin-packages/editor-gizmo/src/2d/gizmos/ruler-gizmo';
import { RulerManager } from '../../../../../../plugin-packages/editor-gizmo/src/2d/gizmos/ruler-manager';
import { Matrix4, Vector2, getBoxTransformFromBox } from '../../../../../../plugin-packages/editor-gizmo/src/math';
import type { GizmoOwner } from '../../../../../../plugin-packages/editor-gizmo/src/2d/gizmo-owner';
import { ConfigManager, rulerConfig, selectionSnapConfig } from '../../../../../../plugin-packages/editor-gizmo/src/2d/configs';
import { SnapManager } from '../../../../../../plugin-packages/editor-gizmo/src/2d/selection/snap-manager';
import { setItemViewTransform } from '../helpers/items';
import { restoreTestState } from '../helpers/spies';

const { expect } = chai;

describe('plugin-editor-gizmo/ruler-gizmo', () => {
  afterEach(restoreTestState);

  function mouseButton (x: number, y: number, pressed: boolean, overrides: Partial<InputEventMouseButton> = {}): InputEventMouseButton {
    const event = new InputEventMouseButton();

    event.position.set(x, y);
    event.globalPosition.set(x, y);
    event.buttonIndex = MouseButton.Left;
    event.buttonMask = pressed ? MouseButtonMask.Left : MouseButtonMask.None;
    event.pressed = pressed;
    Object.assign(event, overrides);

    return event;
  }

  function mouseMotion (x: number, y: number, overrides: Partial<InputEventMouseMotion> = {}): InputEventMouseMotion {
    const event = new InputEventMouseMotion();

    event.position.set(x, y);
    event.globalPosition.set(x, y);
    event.buttonMask = MouseButtonMask.Left;
    event.pressed = true;
    Object.assign(event, overrides);

    return event;
  }

  function createHarness (withScene = false) {
    const config = new ConfigManager();
    const actions = { start: [], update: [], commit: [], doubleClick: [] } as {
      start: unknown[], update: unknown[], commit: RulerActionEvent[], doubleClick: unknown[],
    };
    const viewport = new Matrix4();
    const data = { id: 'scene', previewSize: [300, 200] as [number, number] };
    const container = { offsetWidth: 800, offsetHeight: 600 };
    const composition = {
      items: [] as VFXItem[],
      camera: { clipMode: spec.CameraClipMode.portrait as spec.CameraClipMode, getViewportMatrix: () => viewport },
      sceneRoot: { definition: { id: 'scene' }, sourceScene: withScene ? { jsonScene: {
        compositions: [{ id: 'other', previewSize: [1, 1] }, data],
      } } : undefined },
    };
    const engine = {
      sceneServer: { compositions: [composition] },
      canvas: { parentElement: container },
    } as unknown as Engine;
    const selection = { getSelectedPlayerItems: () => composition.items };
    const rulerManager = new RulerManager();
    const owner = {
      emit: (event: string, data: RulerActionEvent) => {
        if (event === 'actionstart') {
          actions.start.push(data);
        }
        if (event === 'actionupdate') {
          actions.update.push(data);
        }
        if (event === 'actioncommit') {
          actions.commit.push(data);
        }
        if (event === 'rulerdoubleclick') {
          actions.doubleClick.push(data);
        }
      },
      getConfigManager: () => config,
      getSnapManager: () => snapManager,
      getSelection: () => selection,
      getEngine: () => engine,
      getMousePosition: () => new Vector2(100, 40),
      setCursor: () => {},
      getRulerManager: () => rulerManager,
      getActiveEditMode: () => ({ id: 'default-selection' }),
    } as unknown as GizmoOwner;
    const snapManager = new SnapManager(owner);

    if (withScene) {
      viewport.elements[0] = viewport.elements[5] = 0.75;
    }

    return { gizmo: new RulerGizmo(owner), snapManager, actions, config, viewport, data, container, composition, owner, rulerManager };
  }

  it('creates and moves a guide through the complete action lifecycle', () => {
    const context = createHarness();

    context.gizmo.onMouseDown(mouseButton(100, 10, true));
    context.gizmo.onMouseDrag(mouseMotion(100, 40));
    context.gizmo.onMouseUp(mouseButton(100, 40, false));

    expect(context.gizmo.guides).to.deep.equal({ horizontal: [40], vertical: [] });
    expect(context.actions.start).to.have.lengthOf(1);
    expect(context.actions.update).to.have.lengthOf(1);
    expect(context.actions.commit).to.have.lengthOf(1);

    context.gizmo.onMouseDown(mouseButton(100, 40, true));
    context.gizmo.onMouseDrag(mouseMotion(100, 60));
    context.gizmo.onMouseUp(mouseButton(100, 60, false));

    expect(context.gizmo.guides).to.deep.equal({ horizontal: [60], vertical: [] });
    expect(context.actions.start).to.have.lengthOf(2);
    expect(context.actions.update).to.have.lengthOf(2);
    expect(context.actions.commit).to.have.lengthOf(2);
  });

  it('cancels an in-progress guide interaction with Escape', () => {
    const context = createHarness();

    context.gizmo.onMouseDown(mouseButton(100, 10, true));
    context.gizmo.onMouseDrag(mouseMotion(100, 40));
    const escape = new InputEventKey();

    escape.pressed = true;
    escape.keycode = 'Escape';
    escape.physicalKeycode = 'Escape';
    context.gizmo.onKeyDown(escape);

    expect(escape.isAccepted()).to.equal(true);
    expect(context.gizmo.guides).to.deep.equal({ horizontal: [], vertical: [] });
    expect(context.actions.commit).to.have.lengthOf(1);
  });

  it('snaps a dragged guide to a nearby cached target when Shift is held', () => {
    const context = createHarness();

    context.gizmo.onMouseDown(mouseButton(100, 10, true));
    context.snapManager.cacheSnapTargetBoxes([
      new Box2(new Vector2(0, 44), new Vector2(20, 54)),
    ]);
    context.gizmo.onMouseDrag(mouseMotion(100, 40, { shiftPressed: true }));
    context.gizmo.onMouseUp(mouseButton(100, 40, false, { shiftPressed: true }));

    expect(context.gizmo.guides).to.deep.equal({ horizontal: [44], vertical: [] });
  });

  it('未按 Shift 时保持原始拖拽坐标', () => {
    const context = createHarness();

    context.gizmo.onMouseDown(mouseButton(100, 10, true));
    context.snapManager.cacheSnapTargetBoxes([
      new Box2(new Vector2(0, 44), new Vector2(20, 54)),
    ]);
    context.gizmo.onMouseDrag(mouseMotion(100, 40));
    context.gizmo.onMouseUp(mouseButton(100, 40, false));

    expect(context.gizmo.guides).to.deep.equal({ horizontal: [40], vertical: [] });
  });

  it('释放到画布四边界外会删除当前参考线', () => {
    const horizontal = createHarness();

    horizontal.gizmo.setRuler({ horizontal: [40], vertical: [] });
    horizontal.gizmo.onMouseDown(mouseButton(100, 40, true));
    horizontal.gizmo.onMouseUp(mouseButton(-1, 40, false));
    expect(horizontal.gizmo.guides).to.deep.equal({ horizontal: [], vertical: [] });

    const vertical = createHarness();

    vertical.gizmo.setRuler({ horizontal: [], vertical: [40] });
    vertical.gizmo.onMouseDown(mouseButton(40, 100, true));
    vertical.gizmo.onMouseUp(mouseButton(40, -1, false));
    expect(vertical.gizmo.guides).to.deep.equal({ horizontal: [], vertical: [] });
  });

  it('deletes the selected guide and emits its final actioncommit', () => {
    const context = createHarness();

    context.gizmo.onMouseDown(mouseButton(100, 10, true));
    context.gizmo.onMouseUp(mouseButton(100, 40, false));
    const remove = new InputEventKey();

    remove.pressed = true;
    remove.keycode = 'Delete';
    remove.physicalKeycode = 'Delete';
    context.gizmo.onKeyDown(remove);

    expect(remove.isAccepted()).to.equal(true);
    expect(context.gizmo.guides).to.deep.equal({ horizontal: [], vertical: [] });
    expect(context.actions.commit).to.have.lengthOf(2);
  });

  it('blocks input and edit commands in read-only mode while keeping guide snapping available', () => {
    const { gizmo, config, actions, snapManager } = createHarness();
    const guides = { horizontal: [40], vertical: [] };
    const hover = mouseMotion(100, 40);
    const remove = new InputEventKey();

    expect(gizmo.config.editable).to.equal(true);
    config.set(rulerConfig, { editable: false });
    gizmo.setRuler(guides);
    gizmo.onMouseMove(hover);
    expect(hover.isAccepted()).to.equal(false);
    for (const down of [mouseButton(100, 10, true), mouseButton(100, 40, true), mouseButton(100, 40, true, { doubleClick: true })]) {
      gizmo.onMouseDown(down);
      expect(down.isAccepted()).to.equal(false);
    }
    remove.pressed = true;
    remove.keycode = remove.physicalKeycode = 'Delete';
    gizmo.onKeyDown(remove);
    expect(remove.isAccepted()).to.equal(false);
    expect(gizmo.hasSelectedGuide()).to.equal(false);
    expect(gizmo.changeReference(60)).to.equal(false);
    expect(gizmo.deleteRuler()).to.equal(false);
    expect(gizmo.clearReferences()).to.equal(false);
    expect(gizmo.guides).to.deep.equal(guides);
    expect(actions).to.deep.equal({ start: [], update: [], commit: [], doubleClick: [] });
    snapManager.preparePoint(new Vector2(), new Vector2(100, 42));
    expect(snapManager.result.y).to.equal(2);
  });

  it('silently discards a drag when editing is disabled and accepts a new drag after re-enabling', () => {
    const { gizmo, actions } = createHarness();

    gizmo.setRuler({ horizontal: [40], vertical: [] });
    gizmo.onMouseDown(mouseButton(100, 40, true));
    gizmo.onMouseDrag(mouseMotion(100, 60));
    expect(gizmo.selectedGuide?.value).to.equal(60);

    gizmo.setEditable(false);
    const drag = mouseMotion(100, 70);
    const up = mouseButton(100, 70, false);

    gizmo.onMouseDrag(drag);
    gizmo.onMouseUp(up);
    expect(gizmo.config.editable).to.equal(false);
    expect(drag.isAccepted()).to.equal(false);
    expect(up.isAccepted()).to.equal(false);
    expect(gizmo.selectedGuide).to.equal(undefined);
    expect(gizmo.guides.horizontal).to.deep.equal([40]);
    expect(actions.start).to.have.lengthOf(1);
    expect(actions.update).to.have.lengthOf(1);
    expect(actions.commit).to.have.lengthOf(0);

    gizmo.setEditable(true);
    gizmo.onMouseDown(mouseButton(100, 40, true));
    gizmo.onMouseUp(mouseButton(100, 70, false));
    expect(actions.commit).to.have.lengthOf(1);
    expect(actions.commit[0].guides.horizontal).to.deep.equal([70]);
    expect(gizmo.guides.horizontal).to.deep.equal([70]);
  });

  it('keeps guide data when an actionstart listener disables a menu edit', () => {
    const { gizmo, actions, owner } = createHarness();
    const emit = owner.emit;

    owner.emit = (event, ...args) => {
      emit(event, ...args);
      if (event === 'actionstart') {
        gizmo.setEditable(false);
      }
    };
    gizmo.setRuler({ horizontal: [40], vertical: [] });
    expect(gizmo.clearReferences()).to.equal(false);
    expect(gizmo.guides.horizontal).to.deep.equal([40]);
    expect(actions.start).to.have.lengthOf(1);
    expect(actions.commit).to.have.lengthOf(0);
  });

  it('creates document guides, commits precision edits and restores history across tool rebuilding', () => {
    const { gizmo, rulerManager, actions, viewport, container, owner, snapManager } = createHarness(true);

    // Scene 300×200 在画布中以 2 倍显示，左上角为 (100, 100)。
    gizmo.onMouseDown(mouseButton(200, 10, true));
    gizmo.onMouseDrag(mouseMotion(200, 160));
    expect(rulerManager.guides.horizontal).to.deep.equal([]);
    gizmo.onMouseUp(mouseButton(200, 160, false));
    expect(actions.commit).to.have.lengthOf(1);
    expect(actions.commit[0].guides.horizontal).to.deep.equal([30]);
    expect(rulerManager.guides.horizontal).to.deep.equal([30]);
    actions.commit[0].guides.horizontal[0] = 999;
    expect(gizmo.guides.horizontal).to.deep.equal([30]);

    gizmo.onMouseDown(mouseButton(200, 160, true, { doubleClick: true }));
    gizmo.onMouseUp(mouseButton(200, 160, false));
    expect(actions.doubleClick).to.deep.equal([{ source: gizmo, direction: 'horizontal', index: 0, value: 30 }]);
    expect(actions.start).to.have.lengthOf(1);
    expect(gizmo.changeReference(40)).to.equal(true);
    expect(gizmo.changeReference(40)).to.equal(false);
    expect(gizmo.selectedGuide?.value).to.equal(40);
    const edited = gizmo.guides;

    gizmo.setRuler({ horizontal: [30], vertical: [] });
    expect(gizmo.selectedGuide).to.equal(undefined);
    gizmo.setRuler(edited);
    expect(actions.commit).to.have.lengthOf(2);
    gizmo.dispose();
    const rebuilt = new RulerGizmo(owner);

    rebuilt.setOrigin({ x: 150, y: 100 });
    viewport.elements[0] = viewport.elements[5] = 1.125;
    viewport.elements[12] = 0.625;
    viewport.elements[13] = -0.5;
    snapManager.preparePoint(new Vector2(), new Vector2(400, 572));
    expect(snapManager.result.y).to.equal(2);
    snapManager.reset();
    container.offsetWidth = 1000; container.offsetHeight = 800;
    snapManager.preparePoint(new Vector2(), new Vector2(400, 752));
    expect(snapManager.result.y).to.equal(2);
    expect(rebuilt.guides).to.deep.equal(edited);
    rebuilt.onMouseDown(mouseButton(400, 750, true, { doubleClick: true }));
    expect(actions.doubleClick[1]).to.deep.equal({ source: rebuilt, direction: 'horizontal', index: 0, value: 40 });
    expect(rebuilt.deleteRuler()).to.equal(true);
    expect(rebuilt.guides.horizontal).to.deep.equal([]);
    rebuilt.dispose();
  });

  it('cancels document interactions through configuration, data replacement and disposal', () => {
    const { gizmo, actions, config, snapManager } = createHarness(true);

    gizmo.setRuler({ horizontal: [50], vertical: [] });
    gizmo.onMouseDown(mouseButton(200, 10, true));
    gizmo.onMouseDrag(mouseMotion(200, 160));
    config.set(rulerConfig, { enabled: false });
    gizmo.onMouseUp(mouseButton(200, 180, false));
    expect(gizmo.hasSelectedGuide()).to.equal(false);
    expect(gizmo.clearReferences()).to.equal(false);
    expect(gizmo.guides.horizontal).to.deep.equal([50]);
    const disabled = mouseButton(200, 10, true);

    gizmo.onMouseDown(disabled);
    expect(disabled.isAccepted()).to.equal(false);
    snapManager.preparePoint(new Vector2(), new Vector2(200, 202));
    expect(snapManager.result).to.deep.equal({});
    config.set(rulerConfig, { enabled: true });
    gizmo.onMouseDown(mouseButton(200, 200, true));
    gizmo.setRuler({ horizontal: [60], vertical: [] });
    gizmo.onMouseUp(mouseButton(200, 220, false));
    gizmo.onMouseDown(mouseButton(200, 220, true));
    gizmo.setOrigin({ x: 150, y: 100 });
    gizmo.onMouseUp(mouseButton(200, 240, false));
    // 点击未移动只闭合手势，不再次执行宿主命令。
    gizmo.onMouseDown(mouseButton(200, 420, true));
    gizmo.onMouseUp(mouseButton(200, 420, false));
    gizmo.onMouseDown(mouseButton(200, 10, true));
    gizmo.dispose();
    expect(actions.commit).to.have.lengthOf(5);
    expect(actions.commit.every(event => event.canceled)).to.equal(true);
    expect(gizmo.guides.horizontal).to.deep.equal([60]);
  });

  it('uses Scene dimensions and ruler configuration for snapping, hiding and drag-back deletion', () => {
    const { gizmo, data, viewport, composition, config, snapManager } = createHarness(true);
    const rectangles: number[][] = [], lines: number[][] = [];
    const control = {
      engine: { renderingServer: { graphics: { pushTransform: () => {}, popTransform: () => {} } } },
      fillRect: (...args: number[]) => { rectangles.push(args.slice(0, 4)); },
      drawLine: (...args: number[]) => { lines.push(args.slice(0, 4)); }, drawText: () => {},
      measureText: (text: string) => ({ width: text.length * 6, lineHeight: 10 }),
    } as unknown as Control;
    const item = {} as VFXItem;

    data.previewSize = [1000, 500];
    viewport.elements[0] = viewport.elements[5] = 0.5;
    setItemViewTransform(item, getBoxTransformFromBox(new Box2(new Vector2(200, 240), new Vector2(240, 280))), new Vector2(800, 600));
    composition.items.push(item);
    config.set(rulerConfig, { rulerSize: 30, snapMode: 'always', snapTargets: 'selection' });
    gizmo.onMouseDown(mouseButton(300, 20, true));
    gizmo.onMouseDrag(mouseMotion(300, 237));
    gizmo.onMouseUp(mouseButton(300, 237, false));
    expect(gizmo.guides.horizontal[0]).to.be.closeTo(100, 0.0001);
    gizmo.draw(control);
    expect(lines).to.deep.include([30, 0, 30, 600]);
    expect(lines).to.deep.include([0, 30, 800, 30]);
    expect(rectangles.some(([x, y, width, height]) => Math.abs(x - 200) < 0.001 && y === 0 && Math.abs(width - 40) < 0.001 && height === 30)).to.equal(true);
    expect(lines).to.deep.include([0, 240, 800, 240]);
    gizmo.setEditable(false);
    lines.length = 0;
    gizmo.draw(control);
    expect(lines).to.deep.include([0, 30, 800, 30]);
    expect(lines).to.deep.include([0, 240, 800, 240]);
    gizmo.setEditable(true);
    config.set(rulerConfig, { linesVisible: false });
    lines.length = 0;
    gizmo.draw(control);
    expect(lines).not.to.deep.include([0, 240, 800, 240]);
    const hidden = mouseButton(300, 240, true);

    gizmo.onMouseDown(hidden);
    expect(hidden.isAccepted()).to.equal(false);
    snapManager.preparePoint(new Vector2(), new Vector2(300, 242));
    expect(snapManager.result).to.deep.equal({});
    gizmo.onMouseDown(mouseButton(300, 20, true));
    expect(gizmo.config.linesVisible).to.equal(true);
    gizmo.cancelInteraction();
    gizmo.onMouseDown(mouseButton(300, 240, true));
    gizmo.onMouseUp(mouseButton(300, 29, false));
    expect(gizmo.guides.horizontal).to.deep.equal([]);

    // Scene 尺寸变化直接生效；横屏相机按高度换算。
    data.previewSize = [2000, 1000];
    composition.camera.clipMode = spec.CameraClipMode.landscape;
    viewport.elements[0] = viewport.elements[5] = 2 / 3;
    config.set(selectionSnapConfig, { enabled: false });
    gizmo.onMouseDown(mouseButton(300, 20, true));
    gizmo.onMouseUp(mouseButton(300, 140, false));
    expect(gizmo.guides.horizontal[0]).to.be.closeTo(100, 0.0001);
    expect(gizmo.clearReferences('horizontal')).to.equal(true);
    expect(gizmo.guides.horizontal).to.deep.equal([]);
    gizmo.dispose();
  });
});
