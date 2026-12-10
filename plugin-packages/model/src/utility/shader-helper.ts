import { spec } from '@galacean/effects';
import { StandardShader } from '../runtime/shader-libs/standard-shader';
import type { PShaderContext, PShaderResults } from '../runtime/shader';
import { PMaterialType } from '../runtime';

export function fetchPBRShaderCode (): PShaderResults {
  const vertexShaderCode = StandardShader.genVertexShaderCode(PMaterialType.pbr);
  const fragmentShaderCode = StandardShader.genFragmentShaderCode(PMaterialType.pbr);

  return {
    vertexShaderCode,
    fragmentShaderCode,
  };
}

export function getPBRShaderData (): spec.ShaderData {
  const { vertexShaderCode, fragmentShaderCode } = fetchPBRShaderCode();

  return { id: spec.BuiltinObjectGUID.PBRShader, name: 'PBR Shader', dataType: spec.DataType.Shader,
    vertex: vertexShaderCode, fragment: fragmentShaderCode };
}

export function fetchUnlitShaderCode (): PShaderResults {
  const vertexShaderCode = StandardShader.genVertexShaderCode(PMaterialType.unlit);
  const fragmentShaderCode = StandardShader.genFragmentShaderCode(PMaterialType.unlit);

  return {
    vertexShaderCode,
    fragmentShaderCode,
  };
}

/**
 * 获取 PBR 材质着色器代码
 * @param context - 着色器上下文
 * @returns
 */
export function getPBRPassShaderCode (context: PShaderContext): PShaderResults {
  const vertexShaderCode = StandardShader.getVertexShaderCode(context);
  const fragmentShaderCode = StandardShader.getFragmentShaderCode(context);

  return {
    vertexShaderCode: vertexShaderCode,
    fragmentShaderCode: fragmentShaderCode,
  };
}

export function getShadowPassShaderCode (context: PShaderContext): PShaderResults {
  const vertexShaderCode = StandardShader.getVertexShaderCode(context);
  const fragmentShaderCode = StandardShader.getFragmentShaderCode(context);

  return {
    vertexShaderCode: vertexShaderCode,
    fragmentShaderCode: fragmentShaderCode,
  };
}

/**
 * 获取天空盒着色器代码
 * @param context - 着色器上下文
 * @returns
 */
export function getSkyBoxShaderCode (context: PShaderContext): PShaderResults {
  const vertexShaderCode = StandardShader.getVertexShaderCode(context);
  const fragmentShaderCode = StandardShader.getFragmentShaderCode(context);

  return {
    vertexShaderCode: vertexShaderCode,
    fragmentShaderCode: fragmentShaderCode,
  };
}

/**
 * 获取法线可视化着色器代码
 * @param context - 着色器上下文
 * @returns
 */
export function getNormalVisShaderCode (context: PShaderContext): PShaderResults {
  const fragmentShaderCode = `
    #version 100
    precision highp float;
    varying vec3 v_Normal;
    void main(){
      gl_FragColor = vec4(v_Normal * 0.5 + 0.5, 1);
    }
  `;

  return {
    vertexShaderCode: getBasicVS({ hasNormals: true }),
    fragmentShaderCode: fragmentShaderCode,
  };
}

/**
 * 获取简单滤波着色器代码
 * @param context - 着色器上下文
 * @returns
 */
export function getSimpleFilterShaderCode (context: PShaderContext): PShaderResults {
  const fragmentShaderCode = `
    #version 100
    precision highp float;
    uniform sampler2D _FilterSampler;

    varying vec2 v_UVCoord1;
    void main() {
      gl_FragColor = texture2D(_FilterSampler, v_UVCoord1) * vec4(0.5);
    }
  `;

  return {
    vertexShaderCode: getQuadFilterVS(),
    fragmentShaderCode: fragmentShaderCode,
  };
}

/**
 * 获取高斯模糊着色器代码
 * @param context - 着色器上下文
 * @returns
 */
export function getGaussianBlurShaderCodeV2 (context: PShaderContext): PShaderResults {
  const fragmentShaderCode = `
    #version 100
    precision highp float;
    uniform vec2 _BlurScale;
    uniform sampler2D _FilterSampler;

    varying vec2 v_UVCoord1;
    void main() {
      vec4 color = vec4(0);
      vec2 offset0 = vec2(0.53805) * _BlurScale.xy;
      vec2 offset1 = vec2(2.06278) * _BlurScale.xy;
      color += (texture2D(_FilterSampler, v_UVCoord1 + offset0) + texture2D(_FilterSampler, v_UVCoord1 - offset0)) * 0.44908;
      color += (texture2D(_FilterSampler, v_UVCoord1 + offset1) + texture2D(_FilterSampler, v_UVCoord1 - offset1)) * 0.05092;
      gl_FragColor = color;
    }
  `;

  return {
    vertexShaderCode: getQuadFilterVS(),
    fragmentShaderCode: fragmentShaderCode,
  };
}

function getBasicVS (params: Record<string, boolean> = {}): string {
  const featureList: string[] = ['#version 100'];

  if (params.hasUVs) { featureList.push('#define HAS_UVS 1'); }
  if (params.hasNormals) { featureList.push('#define HAS_NORMALS 1'); }

  featureList.push(`
    precision highp float;

    uniform mat4 effects_ObjectToWorld;
    uniform mat4 effects_MatrixVP;
    attribute vec3 aPos;
    varying vec3 v_Position;

    #ifdef HAS_UVS
    attribute vec2 aUV;
    varying vec2 v_UVCoord1;
    #endif

    #ifdef HAS_NORMALS
    uniform mat4 _NormalMatrix;
    attribute vec3 aNormal;
    varying vec3 v_Normal;
    #endif

    void main(){
      vec4 pos = effects_ObjectToWorld * vec4(aPos, 1);
      v_Position = pos.xyz / pos.w;

      #ifdef HAS_UVS
      v_UVCoord1 = aUV;
      #endif

      #ifdef HAS_NORMALS
      v_Normal = normalize(vec3(effects_ObjectToWorld * vec4(aNormal, 0)));
      #endif

      gl_Position = effects_MatrixVP * pos;
    }
  `);

  return featureList.join('\n');
}

function getQuadFilterVS (): string {
  return `
    #version 100
    precision highp float;
    attribute vec3 aPos;
    attribute vec2 aUV;

    varying vec2 v_UVCoord1;
    void main(){
      v_UVCoord1 = aUV;
      gl_Position = vec4(aPos.xy, 0.0, 1.0);
    }
  `;
}
