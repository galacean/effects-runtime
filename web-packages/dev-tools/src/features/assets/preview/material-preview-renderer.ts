import type { Engine, GPUFramebuffer, Geometry, Renderer } from '@galacean/effects';
import { Material, RenderPassAttachmentStorageType, RenderingData, SerializationHelper, Shader, ShaderCompileResultStatus,
  Texture, TextureLoadAction, TextureSourceType, TextureStoreAction, glContext, math, spec } from '@galacean/effects';
import { PLightType, PMaterialPBR } from '@galacean/effects-plugin-model';
import { GLShaderLibrary } from '@galacean/effects-webgl';
import type { GPUProgramWebGL } from '@galacean/effects-webgl';
import { createPrimitiveGeometry, PrimitiveType } from '@galacean/effects-plugin-editor-gizmo';
import type { EditorRenderingDevice } from '../../../platform/effects-runtime/editor-rendering-device';
import type { RenderedPreview } from './texture-preview-cache';
import { materialPreviewCamera, thumbnailMaterialView, type MaterialPreviewSettings, type PreviewPrimitive } from './material-preview-settings';

export interface MaterialPreviewInput {
  data: spec.MaterialData,
  shader: spec.ShaderData,
  version: string,
  material?: Material,
  view?: MaterialPreviewSettings,
}

const builtinUniformTypes = new Map([
  ['_Time', 'vec4'], ['uTime', 'float'], ['_Size', 'vec2'], ['_Scale', 'vec3'],
  ['_Color', 'vec4'], ['_TexParams', 'vec4'], ['_TexOffset', 'vec4'], ['_MainTex', 'sampler2D'],
  ['effects_MatrixVP', 'mat4'], ['effects_MatrixV', 'mat4'], ['effects_MatrixInvV', 'mat4'],
  ['effects_ObjectToWorld', 'mat4'], ['_MatrixP', 'mat4'], ['effects_WorldSpaceCameraPos', 'vec3'],
  ['_AssetPreviewWorld', 'mat4'], ['_AssetPreviewView', 'vec3'], ['_AssetPreviewLight', 'vec3'],
]);

const uniformTypeNames = new Map<number, string>([
  [glContext.FLOAT, 'float'], [glContext.FLOAT_VEC2, 'vec2'], [glContext.FLOAT_VEC3, 'vec3'], [glContext.FLOAT_VEC4, 'vec4'],
  [glContext.INT, 'int'], [glContext.INT_VEC2, 'ivec2'], [glContext.INT_VEC3, 'ivec3'], [glContext.INT_VEC4, 'ivec4'],
  [glContext.BOOL, 'bool'], [glContext.BOOL_VEC2, 'bvec2'], [glContext.BOOL_VEC3, 'bvec3'], [glContext.BOOL_VEC4, 'bvec4'],
  [glContext.FLOAT_MAT2, 'mat2'], [glContext.FLOAT_MAT3, 'mat3'], [glContext.FLOAT_MAT4, 'mat4'],
  [glContext.SAMPLER_2D, 'sampler2D'], [glContext.SAMPLER_CUBE, 'samplerCube'],
]);

function previewShader (shader: spec.ShaderData, lit: boolean): spec.ShaderData {
  if (shader.id === spec.BuiltinObjectGUID.PBRShader || !lit || !shader.fragment.includes('gl_FragColor')) { return shader; }
  const main = /\bvoid\s+main\s*\(\s*(?:void)?\s*\)/;
  const code = shader.fragment.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, comment => ' '.repeat(comment.length));
  const match = main.exec(code);

  if (!match) { return shader; }
  let depth = 0, closing = -1;

  for (let index = code.indexOf('{', match.index); index < code.length; index++) {
    if (code[index] === '{') { depth++; }
    if (code[index] === '}' && --depth === 0) {
      closing = index;

      break;
    }
  }
  if (closing < 0) { return shader; }
  const attribute = '\\b(?:attribute|in)\\s+(?:(?:lowp|mediump|highp)\\s+)?vec[34]\\s+';
  const normal = new RegExp(attribute + 'a_Normal\\b').test(shader.vertex) ? 'a_Normal' : 'aNormal';
  const declaration = new RegExp(attribute + normal + '\\b').test(shader.vertex) ? '' : 'attribute vec3 ' + normal + ';';
  const lighting = `
  vec3 assetN = normalize(assetPreviewNormal);
  float assetDiffuse = max(dot(assetN, normalize(_AssetPreviewLight)), 0.0);
  vec3 assetHalf = normalize(normalize(_AssetPreviewLight) + _AssetPreviewView);
  float assetHighlight = pow(max(dot(assetN, assetHalf), 0.0), 40.0) * 0.09;
  gl_FragColor.rgb = gl_FragColor.rgb * (0.25 + 0.75 * assetDiffuse) + vec3(assetHighlight * gl_FragColor.a);
`;

  return { ...shader,
    vertex: shader.vertex.replace(main, 'void assetPreviewVertex()') + `
${declaration}
uniform mat4 _AssetPreviewWorld;
varying vec3 assetPreviewNormal;
void main() { assetPreviewVertex(); assetPreviewNormal = mat3(_AssetPreviewWorld) * ${normal}.xyz; }
`,
    fragment: shader.fragment.slice(0, match.index) + 'varying vec3 assetPreviewNormal;\nuniform vec3 _AssetPreviewLight;\nuniform vec3 _AssetPreviewView;\n'
      + shader.fragment.slice(match.index, closing) + lighting + shader.fragment.slice(closing),
  };
}

function configurePBRPreview (material: Material, lit: boolean, source?: Material): void {
  const pbr = new PMaterialPBR();

  pbr.create(material);
  pbr.setMaterialStates(material);
  pbr.updateUniforms(material);
  for (const { name, value } of pbr.getShaderMacros()) { material.enableMacro(name, value); }
  material.enableMacro('HAS_NORMALS');
  material.enableMacro('HAS_UV_SET1');
  if (!lit) {
    material.enableMacro('MATERIAL_UNLIT');

    return;
  }
  if (source?.enabledMacros.USE_IBL) {
    for (const name of ['USE_IBL', 'USE_TEX_LOD', 'ENVIRONMENT_LOD_FALLBACK', 'REFLECTION_RGBD', 'BRDF_RGBD']) {
      if (source.enabledMacros[name]) { material.enableMacro(name); }
    }
  }
  material.enableMacro('USE_PUNCTUAL');
  material.enableMacro('LIGHT_COUNT', 2);
  material.setInt('_Lights[0].type', PLightType.directional);
  material.setVector3('_Lights[0].color', math.Vector3.ONE);
  material.setFloat('_Lights[0].intensity', 2);
  material.setInt('_Lights[1].type', PLightType.ambient);
  material.setVector3('_Lights[1].color', math.Vector3.ONE);
  material.setFloat('_Lights[1].intensity', .25);
}

/** Renders an isolated material preview using the editor's existing graphics device. */
export class MaterialPreviewRenderer implements RenderedPreview {
  get texture (): Texture | (() => Texture | undefined) { return () => this.ready && !this.disposed ? this.color : undefined; }
  readonly flipY = true;
  error?: string;
  private readonly renderer: Renderer;
  private readonly renderingData = new RenderingData();
  private geometry?: Geometry;
  private primitive?: PreviewPrimitive;
  private readonly target: GPUFramebuffer;
  private readonly color: Texture;
  private material?: Material;
  private shader?: Shader;
  private library?: GLShaderLibrary;
  private shaderVersion = '';
  private version = '';
  private validatedProgram?: WebGLProgram | null;
  private ready = false;
  private disposed = false;

  get byteSize (): number { return this.width * this.height * 8 * (this.target.samples > 1 ? this.target.samples + 1 : 1); }

  get statistics (): string {
    const vertices = this.geometry?.getAttributeData('a_Position')?.length ?? 0;

    return Math.floor((this.geometry?.getDrawCount() ?? 0) / 3) + ' triangles  |  ' + Math.floor(vertices / 3) + ' vertices';
  }

  constructor (private readonly engine: Engine, public width: number, public height: number, private readonly source: () => MaterialPreviewInput) {
    const device = engine.displayServer.renderingDevice;

    this.renderer = engine.renderer;
    this.color = Texture.create(engine, {
      name: 'MaterialPreviewColor', sourceType: TextureSourceType.framebuffer, data: { width, height },
      minFilter: glContext.LINEAR, magFilter: glContext.LINEAR, wrapS: glContext.CLAMP_TO_EDGE, wrapT: glContext.CLAMP_TO_EDGE,
    });
    this.color.unregisterObject();
    this.target = device.createFramebuffer({
      name: 'MaterialPreview', attachments: [this.color], viewport: [0, 0, width, height],
      samples: this.renderer.msaaSamples,
      depthStencilAttachment: { storageType: RenderPassAttachmentStorageType.depth_stencil_opaque },
      storeAction: { colorAction: TextureStoreAction.store },
    });
  }

  resize (width: number, height: number): void {
    this.width = width; this.height = height;
  }

  render (time: number): void {
    const device = this.engine.displayServer.renderingDevice as EditorRenderingDevice;

    if (this.disposed || device.contextWasLost || device.gl.isContextLost()) { return; }
    const previousData = this.renderer.renderingData;

    this.ready = false;
    this.renderer.renderingData = this.renderingData;
    try { this.renderPreview(time, device); } finally { this.renderer.renderingData = previousData; }
  }

  private renderPreview (time: number, device: EditorRenderingDevice): void {
    device.prepareFrame();
    const input = this.source(), view = input.view ?? thumbnailMaterialView;
    const material = this.sync(input, view);

    this.prepareGeometry(view.primitive);
    const camera = materialPreviewCamera(view), model = math.Matrix4.IDENTITY;
    const world = camera.world.elements;
    const position = new math.Vector3(world[12], world[13], world[14]);
    const light = new math.Vector3(Math.sin(view.lightYaw) * Math.cos(view.lightPitch), Math.sin(view.lightPitch), Math.cos(view.lightYaw) * Math.cos(view.lightPitch));

    this.renderer.setGlobalMatrix('effects_MatrixVP', camera.viewProjection);
    this.renderer.setGlobalMatrix('effects_MatrixV', camera.view);
    this.renderer.setGlobalMatrix('effects_MatrixInvV', camera.world);
    this.renderer.setGlobalMatrix('_MatrixP', camera.projection);
    this.renderer.setGlobalVector3('effects_WorldSpaceCameraPos', position);
    if (input.shader.id === spec.BuiltinObjectGUID.PBRShader) {
      material.setMatrix('_NormalMatrix', model);
      material.setVector3('_Camera', position);
      material.setVector3('_Lights[0].direction', light.multiply(-1));
    } else {
      material.setMatrix('_AssetPreviewWorld', model);
      material.setVector3('_AssetPreviewView', new math.Vector3(world[8], world[9], world[10]));
      material.setVector3('_AssetPreviewLight', light);
    }

    this.validateShader(material);
    material.setVector4('_Time', new math.Vector4(time / 20, time, time * 2, time * 3));
    material.setFloat('uTime', time);
    this.target.initialize();
    this.target.resize(0, 0, this.width, this.height);
    this.renderer.setFramebuffer(this.target);
    this.renderer.clear({ colorAction: TextureLoadAction.clear, clearColor: [0, 0, 0, 0],
      depthAction: TextureLoadAction.clear, clearDepth: 1, stencilAction: TextureLoadAction.clear, clearStencil: 0 });
    const doubleSided = !material.culling && view.primitive !== 'plane';

    if (doubleSided) {
      material.culling = true; material.cullFace = glContext.FRONT;
      this.renderer.drawGeometry(this.geometry!, model, material);
      material.cullFace = glContext.BACK;
    }
    this.renderer.drawGeometry(this.geometry!, model, material);
    if (doubleSided) { material.culling = false; }
    this.target.resolve(glContext.COLOR_BUFFER_BIT);
    this.ready = true;
  }

  private sync (input: MaterialPreviewInput, view: MaterialPreviewSettings): Material {
    const shaderVersion = JSON.stringify([input.shader, view.lit]);

    if (input.version === this.version && shaderVersion === this.shaderVersion && this.material) { return this.material; }

    if (shaderVersion !== this.shaderVersion || !this.material) {
      this.disposeMaterial();
      const device = this.engine.displayServer.renderingDevice as EditorRenderingDevice;

      this.library = new GLShaderLibrary(device);
      this.shader = new Shader(this.engine, this.library);
      this.shader.unregisterObject();
      this.shader.fromData(previewShader(input.shader, view.lit));
      this.material = new Material(this.engine); this.material.unregisterObject();
      this.shaderVersion = shaderVersion;
    }
    const material = this.material;
    const textures = Object.fromEntries(Object.entries(input.data.textures).map(([name, value]) => {
      const texture = value.texture as unknown as Texture;

      return [name, { ...value, texture: texture instanceof Texture && !texture.isDestroyed ? texture : this.engine.assetServer.whiteTexture }];
    }));
    const data = { ...input.data, id: material.getInstanceId(), shader: this.shader, textures } as unknown as spec.MaterialData;

    SerializationHelper.deserialize(data, material);
    if (input.material) {
      material.cloneUniforms(input.material);
      material.blending = input.material.blending;
      material.blendFunction = input.material.blendFunction;
      material.blendEquation = input.material.blendEquation;
      material.culling = input.material.culling; material.cullFace = input.material.cullFace; material.frontFace = input.material.frontFace;
    }
    if (input.shader.id === spec.BuiltinObjectGUID.PBRShader) {
      configurePBRPreview(material, view.lit, input.material);
    } else {
      for (const [name, value] of Object.entries(input.material?.enabledMacros ?? {})) { material.enableMacro(name, value); }
      material.depthTest = true; material.depthMask = true;
    }
    this.validateShader(material);
    material.setVector2('_Size', new math.Vector2(1, 1));
    material.setVector3('_Scale', new math.Vector3(1, 1, 1));
    if (!material.getColor('_Color')) { material.setColor('_Color', new math.Color(1, 1, 1, 1)); }
    const params = material.getVector4('_TexParams') ?? new math.Vector4(1, 1, 1, 0);

    material.setVector4('_TexParams', new math.Vector4(params.x, params.y, 1, params.w));
    if (!material.getVector4('_TexOffset')) { material.setVector4('_TexOffset', new math.Vector4(0, 0, 1, 1)); }
    if (!material.getTexture('_MainTex')) { material.setTexture('_MainTex', this.engine.assetServer.whiteTexture); }
    material.stencilTest = false;
    this.version = input.version;

    return material;
  }

  private validateShader (material: Material): void {
    material.createShaderVariant();
    material.shaderVariant.unregisterObject();
    material.shaderVariant.initialize();
    if (material.shaderVariant.compileResult?.status !== ShaderCompileResultStatus.success) {
      throw new Error(material.shaderVariant.compileResult?.error || 'The material shader could not be compiled.');
    }
    const program = (material.shaderVariant.program as GPUProgramWebGL).program;

    if (program === this.validatedProgram) { return; }
    const gl = (this.engine.displayServer.renderingDevice as EditorRenderingDevice).gl;
    const count = gl.getProgramParameter(program!, gl.ACTIVE_UNIFORMS) as number;

    for (let index = 0; index < count; index++) {
      const uniform = gl.getActiveUniform(program!, index);

      if (!uniform) { continue; }
      const name = uniform.name.replace(/\[0\]$/, '');
      const expected = builtinUniformTypes.get(name);
      const type = uniformTypeNames.get(uniform.type) ?? '0x' + uniform.type.toString(16);

      if (expected && (type !== expected || uniform.name !== name || uniform.size !== 1)) {
        const actual = type + (uniform.name !== name || uniform.size !== 1 ? '[' + uniform.size + ']' : '');
        const shader = this.shader!.shaderData;

        throw new Error('Material "' + (material.name || material.getInstanceId()) + '", shader "' + (shader.name || shader.id)
          + '": built-in uniform "' + name + '" must be ' + expected + ', but the shader declares ' + actual + '.');
      }
    }
    this.validatedProgram = program;
  }

  private prepareGeometry (primitive: PreviewPrimitive): void {
    if (this.primitive === primitive && this.geometry) { return; }
    this.geometry?.dispose();
    const type = { sphere: PrimitiveType.Sphere, plane: PrimitiveType.Plane, cube: PrimitiveType.Box, cylinder: PrimitiveType.Cylinder }[primitive];
    const geometry = createPrimitiveGeometry(this.engine, type, { radius: 1, width: 1.7, height: 1.7, depth: 1.7, widthSegments: 48, heightSegments: 32, radialSegments: 48 });
    const aliases = { a_Position: 'aPos', a_Normal: 'aNormal', a_UV1: 'aUV' };

    for (const [name, alias] of Object.entries(aliases)) {
      const view = geometry.getVertexBuffer(name);

      if (view) {
        geometry.setVerticesBuffer({ ...view, kind: alias });
      }
    }
    geometry.unregisterObject(); this.geometry = geometry; this.primitive = primitive;
  }

  private disposeMaterial (): void {
    this.material?.dispose(); this.shader?.dispose(); this.library?.dispose();
    this.material = undefined; this.shader = undefined; this.library = undefined;
    this.validatedProgram = undefined;
  }

  dispose (): void {
    if (this.disposed) { return; }
    this.disposed = true; this.ready = false;
    this.disposeMaterial(); this.geometry?.dispose(); this.target.dispose();
  }
}
