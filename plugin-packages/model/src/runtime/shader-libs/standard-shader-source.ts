import { ShaderFactory } from '@galacean/effects';
import { default as animationVertGLSL } from './standard/animation.vert.glsl';
import { default as extensionsFragGLSL } from './standard/extensions.frag.glsl';
import { default as texturesVertGLSL } from './standard/textures.vert.glsl';
import { default as functionsFragGLSL } from './standard/functions.frag.glsl';
import { default as viewModeGLSL } from './standard/view-mode.glsl';
import { default as shadowFragGLSL } from './standard/shadow.frag.glsl';
import { default as shadowCommonVert } from './standard/shadow-common.vert.glsl';
import reflectionProbeFragGLSL from './standard/reflection-probe.frag.glsl';
import { default as lightmapFragGLSL } from './standard/lightmap.frag.glsl';

/**
 * GLSL 着色器代码编译预处理
 */
export namespace StandardShaderSource {
  /**
   * GLSL 代码预处理和生成最终代码
   * @param source - GLSL 代码
   * @param features - 宏定义
   * @returns 最终代码
   */
  export function build (source: string, features: string[]): string {

    source = source.replace(/#define FEATURES/,
      features.map(value => `#define ${value}`).join('\n'));

    return source;
  }
}

ShaderFactory.registerInclude('animation.vert.glsl', animationVertGLSL);
ShaderFactory.registerInclude('extensions.frag.glsl', extensionsFragGLSL);
ShaderFactory.registerInclude('textures.vert.glsl', texturesVertGLSL);
ShaderFactory.registerInclude('functions.frag.glsl', functionsFragGLSL);
ShaderFactory.registerInclude('view-mode.glsl', viewModeGLSL);
ShaderFactory.registerInclude('shadow.frag.glsl', shadowFragGLSL);
ShaderFactory.registerInclude('shadow-common.vert.glsl', shadowCommonVert);
ShaderFactory.registerInclude('lightmap.frag.glsl', lightmapFragGLSL);
ShaderFactory.registerInclude('reflection-probe.frag.glsl', reflectionProbeFragGLSL);

