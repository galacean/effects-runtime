import { Composition, Player, ShapeComponent, VFXItem, math, spec } from '@galacean/effects';

const { expect } = chai;

function createSceneHarness (player: Player) {
  const composition = new Composition(player.engine);

  composition.camera.fov = 60;
  composition.camera.aspect = 1;
  composition.camera.position = new math.Vector3(0, 0, 8);
  composition.camera.updateMatrix();
  player.engine.sceneServer.addComposition(composition);

  const parent = new VFXItem(player.engine);
  const child = new VFXItem(player.engine);

  parent.composition = composition;
  child.composition = composition;
  parent.setParent(composition.sceneRoot);
  child.setParent(parent);

  return { composition, parent, child };
}

function getGeometryDrawCount (shape: ShapeComponent): number {
  return (shape as unknown as { geometry: { getDrawCount (): number } }).geometry.getDrawCount();
}

describe('core/plugins/shape/shape-screen-scale', () => {
  let player: Player;

  beforeEach(() => {
    const canvas = document.createElement('canvas');

    canvas.width = 512;
    canvas.height = 512;
    player = new Player({
      canvas,
      manualRender: true,
      pixelRatio: 1,
    });
  });

  afterEach(() => {
    player?.dispose();
  });

  it('re-tessellates an ellipse when its parent scales up from zero', () => {
    const { parent, child } = createSceneHarness(player);

    parent.transform.setScale(0, 0, 1);
    const shape = child.addComponent(ShapeComponent);

    const data: spec.EllipseData = {
      id: shape.getInstanceId(),
      item: { id: child.getInstanceId() },
      dataType: spec.DataType.ShapeComponent,
      type: spec.ShapePrimitiveType.Ellipse,
      xRadius: 3,
      yRadius: 3,
      fills: [{ type: spec.FillType.Solid, color: { r: 1, g: 1, b: 1, a: 1 } }],
      strokes: [],
      strokeWidth: 0,
    };

    shape.fromData(data);

    // Initial tick at zero parent scale clamps ppu to 1 (coarse 12-gon: 12 triangles = 36 indices).
    player.tick(0);
    const coarseDrawCount = getGeometryDrawCount(shape);

    expect(coarseDrawCount).to.equal(36);

    // Scaling parent up and drawing (even without onUpdate) must trigger high-res re-tessellation.
    parent.transform.setScale(1, 1, 1);
    player.engine.onDraw();
    const refinedDrawCount = getGeometryDrawCount(shape);

    expect(refinedDrawCount).to.be.greaterThan(150);
  });

  it('re-tessellates custom cubic bezier curves when scaled up from zero', () => {
    const { parent, child } = createSceneHarness(player);

    parent.transform.setScale(0, 0, 1);
    const shape = child.addComponent(ShapeComponent);
    const k = 3 * 0.5522847498;

    const data: spec.CustomShapeData = {
      id: shape.getInstanceId(),
      item: { id: child.getInstanceId() },
      dataType: spec.DataType.ShapeComponent,
      type: spec.ShapePrimitiveType.Custom,
      points: [
        { x: 0, y: 3 },
        { x: 3, y: 0 },
        { x: 0, y: -3 },
        { x: -3, y: 0 },
      ],
      easingIns: [
        { x: -k, y: 0 },
        { x: 0, y: k },
        { x: k, y: 0 },
        { x: 0, y: -k },
      ],
      easingOuts: [
        { x: k, y: 0 },
        { x: 0, y: -k },
        { x: -k, y: 0 },
        { x: 0, y: k },
      ],
      shapes: [{
        close: true,
        indexes: [0, 1, 2, 3].map(index => ({ point: index, easingIn: index, easingOut: index })),
      }],
      fills: [{ type: spec.FillType.Solid, color: { r: 1, g: 1, b: 1, a: 1 } }],
      strokes: [],
      strokeWidth: 0,
    };

    shape.fromData(data);

    player.tick(0);
    const coarseDrawCount = getGeometryDrawCount(shape);

    parent.transform.setScale(1, 1, 1);
    player.engine.onDraw();
    const refinedDrawCount = getGeometryDrawCount(shape);

    expect(refinedDrawCount).to.be.greaterThan(coarseDrawCount * 2);
  });

  it('keeps peak tessellation without rebuilding when scaling back down or oscillating', () => {
    const { parent, child } = createSceneHarness(player);

    parent.transform.setScale(1, 1, 1);
    const shape = child.addComponent(ShapeComponent);

    const data: spec.EllipseData = {
      id: shape.getInstanceId(),
      item: { id: child.getInstanceId() },
      dataType: spec.DataType.ShapeComponent,
      type: spec.ShapePrimitiveType.Ellipse,
      xRadius: 3,
      yRadius: 3,
      fills: [{ type: spec.FillType.Solid, color: { r: 1, g: 1, b: 1, a: 1 } }],
      strokes: [],
      strokeWidth: 0,
    };

    shape.fromData(data);

    player.tick(0);
    const peakDrawCount = getGeometryDrawCount(shape);
    const internal = shape as unknown as { buildGeometryFromPath: (...args: unknown[]) => void };
    const originalBuild = internal.buildGeometryFromPath;
    let rebuildCount = 0;

    internal.buildGeometryFromPath = (...args: unknown[]) => {
      rebuildCount++;

      return originalBuild.apply(shape, args);
    };

    for (const scale of [0.5, 0, 0.25, 0.9, 1, 0.8, 1]) {
      parent.transform.setScale(scale, scale, 1);
      player.tick(16);
    }

    expect(rebuildCount).to.equal(0);
    expect(getGeometryDrawCount(shape)).to.equal(peakDrawCount);
  });
});
