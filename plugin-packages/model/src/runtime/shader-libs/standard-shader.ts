import { default as primitiveVert } from './standard/primitive.vert.glsl';
import { default as metallicRoughnessFrag } from './standard/metallic-roughness.frag.glsl';
import { default as skyboxVert } from './standard/skybox.vert.glsl';
import { default as skyboxFrag } from './standard/skybox.frag.glsl';
import { StandardShaderSource } from './standard-shader-source';
import { PMaterialType } from '../common';
import type { PShaderContext } from '../shader';

/**
 * 着色器代码生成类
 */
export class StandardShader {
  /**
   * 获取顶点着色器代码
   * @param context - 着色器上下文
   * @returns
   */
  static getVertexShaderCode (context: PShaderContext): string {
    return StandardShaderSource.build(StandardShader.genVertexShaderCode(context.material.materialType), context.featureList);
  }

  /**
   * 获取片段着色器代码
   * @param context - 着色器上下文
   * @returns
   */
  static getFragmentShaderCode (context: PShaderContext): string {
    return StandardShaderSource.build(StandardShader.genFragmentShaderCode(context.material.materialType), context.featureList);
  }

  static genVertexShaderCode (materialType: PMaterialType): string {
    switch (materialType) {
      case PMaterialType.unlit:
      case PMaterialType.pbr:
        return primitiveVert;
      case PMaterialType.shadowBase:
        return '#define SHADOW_CASTER\n' + primitiveVert;
      case PMaterialType.skyboxFilter:
        return skyboxVert;
      default:
        throw new Error(`Invalid material type ${materialType} for genVertexShaderCode!`);
    }
  }

  /**
   * 获取片段着色器代码
   * @param materialType - 材质类型
   * @returns
   */
  static genFragmentShaderCode (materialType: PMaterialType): string {
    switch (materialType) {
      case PMaterialType.unlit:
      case PMaterialType.pbr:
        return metallicRoughnessFrag;
      case PMaterialType.shadowBase:
        return '#define SHADOW_CASTER\n' + metallicRoughnessFrag;
      case PMaterialType.skyboxFilter:
        return skyboxFrag;
      default:
        throw new Error(`Invalid material type ${materialType} for genFragmentShaderCode!`);
    }
  }

}
