import { COPY_VERTEX_SHADER, Material, Shader, glContext, itemFrag, math, spec, type Engine } from '@galacean/effects';
import { fetchPBRShaderCode, fetchUnlitShaderCode } from '@galacean/effects-plugin-model';
import outlineFragment from './selection-outline.frag.glsl';
import selectionFragment from './selection-depth.frag.glsl';
import modelFragment from './model-selection.frag.glsl';
import spriteFragment from './sprite-selection.frag.glsl';

const modelFragments = new Set([
  fetchPBRShaderCode().fragmentShaderCode,
  fetchUnlitShaderCode().fragmentShaderCode,
]);

/** Cache replacement shaders while retaining each source's vertex code and macros. */
export class SelectionShaders {
  private readonly shaders = new Map<spec.ShaderData, Shader>();

  constructor (private readonly engine: Engine) {}

  get (source: Shader): Shader {
    const data = source.shaderData;
    let shader = this.shaders.get(data);

    if (!shader) {
      shader = new Shader(this.engine);
      const selectionData = {
        ...data,
        id: shader.getInstanceId(),
        name: 'EditorSelection',
        fragment: this.getFragment(data),
      };

      shader.fromData(selectionData);
      this.shaders.set(data, shader);
    }

    return shader;
  }

  dispose (): void {
    this.shaders.forEach(shader => shader.dispose());
    this.shaders.clear();
  }

  private getFragment ({ id, fragment }: spec.ShaderData): string {
    if (id === spec.BuiltinObjectGUID.PBRShader || id === spec.BuiltinObjectGUID.UnlitShader || modelFragments.has(fragment)) {
      return modelFragment;
    }
    if (fragment === itemFrag) { return spriteFragment; }

    return selectionFragment;
  }
}

export function createSelectionOutlineMaterial (engine: Engine): Material {
  const material = Material.create(engine, {
    shader: { name: 'SelectionOutline', vertex: COPY_VERTEX_SHADER, fragment: outlineFragment },
  });

  material.setVector3('_OutlineColor', new math.Vector3(1, 0.5, 0));
  material.depthTest = false;
  material.depthMask = false;
  material.stencilTest = false;
  material.culling = false;
  material.blending = true;
  material.blendFunction = [glContext.SRC_ALPHA, glContext.ONE_MINUS_SRC_ALPHA, glContext.ONE, glContext.ONE_MINUS_SRC_ALPHA];

  return material;
}
