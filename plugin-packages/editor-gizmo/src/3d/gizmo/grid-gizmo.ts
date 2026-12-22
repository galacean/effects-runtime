import { Geometry, Material, glContext, math, type Engine, type Renderer } from '@galacean/effects';
import type { Editor3D } from '../editor-3d';
import vertex from '../rendering/grid.vert.glsl';
import fragment from '../rendering/grid.frag.glsl';
import { Gizmo3D } from './gizmo-3d';

/** World-space floor grids drawn with scene depth in the editor overlay. */
export class GridGizmo extends Gizmo3D {
  private readonly geometry: Geometry;
  private readonly material: Material;

  constructor (owner: Editor3D) {
    super(owner);
    this.geometry = Geometry.create(owner.engine, {
      attributes: { a_Position: { size: 2, data: new Float32Array([-1, -1, 3, -1, -1, 3]) } },
      mode: glContext.TRIANGLES, drawCount: 3,
    });
    this.material = Material.create(owner.engine, { shader: { name: 'EditorGrid', vertex, fragment } });
    this.material.setVector4('_GridColor', new math.Vector4(0.5, 0.5, 0.5, 0.5));
    this.material.depthTest = true;
    this.material.depthFunc = glContext.LEQUAL;
    this.material.depthMask = false;
    this.material.stencilTest = false;
    this.material.culling = false;
    this.material.blending = true;
    this.material.blendFunction = [glContext.SRC_ALPHA, glContext.ONE_MINUS_SRC_ALPHA, glContext.ONE, glContext.ONE_MINUS_SRC_ALPHA];
  }

  override draw (renderer: Renderer): void {
    const camera = this.owner.composition?.camera;

    if (!this.visible || !camera) { return; }
    this.material.setMatrix('_InverseViewProjection', camera.getInverseViewProjectionMatrix());
    renderer.drawGeometry(this.geometry, math.Matrix4.IDENTITY, this.material);
  }

  override dispose (): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}

export function createGridGeometry (engine: Engine, sideLength = 12, parts = 6): Geometry {
  const data: { points: number[], indices: number[] } = { points: [], indices: [] };

  let index = 0;

  const z = 0;
  const end = sideLength / 2;
  const start = -sideLength / 2;

  for (let i = 0; i <= parts; i++) {
    const v = start + i * sideLength / parts;

    data.points.push(v, start, z, v, end, z, start, v, z, end, v, z);
    data.indices.push(index, index + 1, index + 2, index + 3);
    index += 4;
  }

  return Geometry.create(engine, {
    attributes: { a_Position: { size: 3, data: new Float32Array(data.points) } },
    indices: { data: new Uint16Array(data.indices) }, mode: glContext.LINES, drawCount: data.indices.length,
  });
}
