import { COPY_VERTEX_SHADER, GLSLVersion, Material, glContext, itemFrag, math, spec, type Engine, type Shader } from '@galacean/effects';
import outlineFragment from './selection-outline.frag.glsl';
import selectionFragment from './selection-depth.frag.glsl';
import modelFragment from './model-selection.frag.glsl';
import spriteFragment from './sprite-selection.frag.glsl';

interface SelectionVariant {
  shader: Shader,
  material: Material,
}

/** Reuse source vertex shaders without changing scene materials. */
export class SelectionMaterials {
  private readonly variants = new Map<Material, SelectionVariant>();

  constructor (private readonly engine: Engine) {}

  get (source: Material): Material {
    let entry = this.variants.get(source);

    if (entry?.shader !== source.shader) {
      entry?.material.dispose();
      const { vertex } = source.shader.shaderData;
      const material = Material.create(this.engine, {
        shader: {
          name: 'EditorSelection', vertex, fragment: this.getBuiltinFragment(source.shader),
          macros: source.props?.shader.macros,
          glslVersion: this.engine.displayServer.renderingDevice.gpuCapability.level === 2 ? GLSLVersion.GLSL3 : GLSLVersion.GLSL1,
          shared: true,
        },
      });

      entry = { shader: source.shader, material };
      this.variants.set(source, entry);
    }
    const material = entry.material;

    material.cloneUniforms(source);
    for (const name of Object.keys(material.enabledMacros)) {
      if (!(name in source.enabledMacros)) { material.disableMacro(name); }
    }
    for (const name of Object.keys(source.enabledMacros)) { material.enableMacro(name, source.enabledMacros[name]); }
    material.blending = false;
    material.depthTest = true;
    material.depthMask = true;
    material.depthFunc = glContext.LEQUAL;
    material.culling = false;
    material.stencilTest = source.stencilTest;
    material.stencilRef = source.stencilRef;
    material.stencilMask = source.stencilMask;
    material.stencilFunc = source.stencilFunc;
    material.stencilOpFail = source.stencilOpFail;
    material.stencilOpZFail = source.stencilOpZFail;
    material.stencilOpZPass = source.stencilOpZPass;

    return material;
  }

  retain (sources: ReadonlySet<Material>): void {
    for (const [source, entry] of this.variants) {
      if (!sources.has(source)) {
        entry.material.dispose();
        this.variants.delete(source);
      }
    }
  }

  dispose (): void {
    this.variants.forEach(entry => entry.material.dispose());
    this.variants.clear();
  }

  private getBuiltinFragment (shader: Shader): string {
    const { id, fragment } = shader.shaderData;

    if (id === spec.BuiltinObjectGUID.PBRShader || id === spec.BuiltinObjectGUID.UnlitShader) { return modelFragment; }
    if (fragment === itemFrag) { return spriteFragment; }

    return selectionFragment;
  }
}

export function createSelectionOutlineMaterial (engine: Engine): Material {
  const material = Material.create(engine, {
    shader: { name: 'SelectionOutline', vertex: COPY_VERTEX_SHADER, fragment: outlineFragment, shared: true },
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
