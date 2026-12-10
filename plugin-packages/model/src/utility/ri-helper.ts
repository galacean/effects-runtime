import type { GeometryProps, Engine } from '@galacean/effects';
import { glContext, Geometry, Material, Mesh, VertexElementType } from '@galacean/effects';
import type { Matrix4 } from '../runtime/math';
import { Vector3 } from '../runtime/math';

/**
 * 包围盒 Mesh 类，负责 3D Mesh 测试包围盒的显示
 */
export class BoxMesh {
  /**
   * core 层 Mesh 对象
   */
  mesh: Mesh;

  /**
   * 构造函数，创建基础 Mesh 对象
   * @param engine - 引擎
   * @param priority - 优先级
   */
  constructor (engine: Engine, priority: number) {
    const material = Material.create(
      engine,
      {
        shader: {
          vertex: this.vertexShader,
          fragment: this.fragmentShader,
        },
      }
    );

    material.depthTest = true;
    material.depthMask = true;
    this.mesh = Mesh.create(
      engine,
      {
        name: 'boxMesh',
        material,
        geometry: Geometry.create(engine, this.geometry),
        priority,
      }
    );
  }

  /**
   * 更新包围盒着色器 Uniform 数据
   * @param modelMatrix - 模型矩阵
   * @param viewProjMatrix - 相机投影矩阵
   * @param positions - 位置数组
   * @param lineColor - 线颜色
   */
  update (modelMatrix: Matrix4, viewProjMatrix: Matrix4, positions: Float32Array, lineColor: Vector3) {
    const material = this.mesh.material;
    const points: Vector3[] = [];

    for (let i = 0; i < positions.length; i += 3) {
      points.push(Vector3.fromArray(positions, i));
    }

    material.setMatrix('effects_ObjectToWorld', modelMatrix);
    material.setVector3Array('_PositionList', points);
    material.setVector3('_LineColor', lineColor);
  }

  /**
   * 销毁，需要销毁 Mesh 对象
   */
  dispose () {
    this.mesh.dispose();
    // @ts-expect-error
    this.mesh = undefined;
  }

  /**
   * 获取顶点着色器代码
   */
  get vertexShader (): string {
    return `
      precision highp float;

      uniform mat4 effects_ObjectToWorld;
      uniform mat4 effects_MatrixVP;
      uniform vec3 _PositionList[8];
      attribute vec3 aPos;
      void main(){
        int index = int(aPos.x + 0.5);
        vec4 pos = effects_ObjectToWorld * vec4(_PositionList[index], 1);
        gl_Position = effects_MatrixVP * pos;
      }
    `;
  }

  /**
   * 获取片段着色器代码
   */
  get fragmentShader (): string {
    return `
      precision highp float;

      uniform vec3 _LineColor;
      void main(){
        gl_FragColor = vec4(_LineColor, 1);
      }
    `;
  }

  /**
   * 获取基础几何体
   */
  get geometry (): GeometryProps {
    const data = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]);
    const index = new Uint32Array([
      0, 1, 1, 2, 2, 3, 3, 0,
      4, 5, 5, 6, 6, 7, 7, 4,
      0, 4, 1, 5, 2, 6, 3, 7,
    ]);

    return {
      attributes: {
        [VertexElementType.Position]: {
          type: glContext.FLOAT,
          size: 1,
          data,
          stride: Float32Array.BYTES_PER_ELEMENT,
          offset: 0,
        },
      },
      mode: glContext.LINES,
      indices: { data: index },
      drawStart: 0,
      drawCount: 24,
    };
  }
}
