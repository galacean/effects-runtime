import * as spec from '@galacean/effects-specification';
import type { Color, Matrix3, Matrix4, Quaternion, Vector2, Vector3, Vector4 } from '@galacean/effects-math/es/core/index';
import { Asset } from '../asset';
import type { GPUProgram } from './gpu-program';
import { effectsClass } from '../decorators';
import type { Engine } from '../engine';
import type { Texture } from '../texture';

export type ShaderMacros = [key: string, value: string | number | boolean][];

export enum ShaderCompileResultStatus {
  noShader = 0,
  success = 1,
  fail = 2,
  compiling = 3,
}

export interface ShaderCompileResult {
  status: ShaderCompileResultStatus,
  error?: string | null,
  compileTime?: number,
}

export enum GLSLVersion {
  'GLSL1' = '100',
  'GLSL3' = '300 es',
}

export interface ShaderWithSource {
  /**
   * fragment shader字符串
   */
  fragment: string,
  /**
   * vertex shader字符串
   */
  vertex: string,
  /**
   * shader 字符串的版本，用于添加版本头
   */
  glslVersion?: GLSLVersion,
  /**
   * shader的name
   */
  name?: string,
  /**
   * shader的宏定义
   */
  macros?: ShaderMacros,
}

export class ShaderVariant extends Asset {
  shader: Shader;
  private disposed = false;

  constructor (
    engine: Engine,
    public readonly source: ShaderWithSource,
    public readonly program: GPUProgram,
    private readonly library: ShaderLibrary,
  ) {
    super(engine);
  }

  get key (): string { return this.program.key; }
  get compileResult (): ShaderCompileResult { return this.program.compileResult; }
  get initialized (): boolean { return this.program.isReady; }

  initialize (): void {
    if (!this.initialized) {
      this.library.compileShader(this);
    }
  }

  setFloat (name: string, value: number) {
    this.program.setFloat(name, value);
  }
  setInt (name: string, value: number) {
    this.program.setInt(name, value);
  }
  setFloats (name: string, value: number[]) {
    this.program.setFloats(name, value);
  }
  setTexture (name: string, texture: Texture) {
    this.program.setTexture(name, texture);
  }
  setVector2 (name: string, value: Vector2) {
    this.program.setVector2(name, value);
  }
  setVector3 (name: string, value: Vector3) {
    this.program.setVector3(name, value);
  }
  setVector4 (name: string, value: Vector4) {
    this.program.setVector4(name, value);
  }
  setColor (name: string, value: Color) {
    this.program.setColor(name, value);
  }
  setQuaternion (name: string, value: Quaternion) {
    this.program.setQuaternion(name, value);
  }
  setMatrix (name: string, value: Matrix4) {
    this.program.setMatrix(name, value);
  }
  setMatrix3 (name: string, value: Matrix3) {
    this.program.setMatrix3(name, value);
  }
  setVector3Array (name: string, array: number[]) {
    this.program.setVector3Array(name, array);
  }
  setVector4Array (name: string, array: number[]) {
    this.program.setVector4Array(name, array);
  }
  setMatrixArray (name: string, array: number[]) {
    this.program.setMatrixArray(name, array);
  }

  override toData (): void {
    const shaderData = this.definition as spec.ShaderData;

    shaderData.dataType = spec.DataType.Shader;
    shaderData.id = this.guid;
    shaderData.vertex = this.source.vertex;
    shaderData.fragment = this.source.fragment;
  }

  override dispose (): void {
    if (this.disposed) { return; }
    this.disposed = true;
    this.shader?.removeVariant(this);
    this.library.deleteShader(this.key);
    super.dispose();
  }

  bind () {
    this.program.bind();
  }

  isReady () {
    return this.program.isReady;
  }
}

@effectsClass(spec.DataType.Shader)
export class Shader extends Asset {
  shaderData: spec.ShaderData;
  private readonly variants = new Map<string, ShaderVariant>();

  constructor (engine: Engine, private readonly library?: ShaderLibrary) {
    super(engine);
  }

  createVariant (macros?: Record<string, number | boolean>): ShaderVariant {
    const shaderMacros: ShaderMacros = [];

    if (macros) {
      for (const name of Object.keys(macros).sort()) {
        shaderMacros.push([name, macros[name]]);
      }
    }
    const key = JSON.stringify(shaderMacros);
    let variant = this.variants.get(key);

    if (!variant) {
      const library = this.library ?? this.engine.displayServer.renderingDevice.getShaderLibrary()!;

      variant = library.createShader(this.shaderData, shaderMacros);
      variant.shader = this;
      this.variants.set(key, variant);
    }

    return variant;
  }

  /** @internal */
  removeVariant (variant: ShaderVariant): void {
    for (const [key, cached] of this.variants) {
      if (cached === variant) {
        this.variants.delete(key);
        this.eventEmitter.emit('changed', this);

        return;
      }
    }
  }

  override fromData (data: spec.ShaderData): void {
    super.fromData(data);
    this.clearVariants();
    this.shaderData = data;
  }

  override dispose (): void {
    this.clearVariants();
    super.dispose();
  }

  private clearVariants (): void {
    const variants = Array.from(this.variants.values());

    this.variants.clear();
    for (const variant of variants) { variant.dispose(); }
  }
}

export interface ShaderLibrary {
  readonly shaderResults: { [key: string]: ShaderCompileResult },

  /** Acquire a program for precompilation. Release it with deleteShader. */
  addShader (shader: ShaderWithSource, macros?: ShaderMacros): string,

  compileShader (shader: ShaderVariant, asyncCallback?: (result: ShaderCompileResult) => void): void,

  createShader (shaderSource: ShaderWithSource, macros?: ShaderMacros): ShaderVariant,

  /** Release one program reference acquired by addShader or createShader. */
  deleteShader (key: string): void,

  /***
   * 编译现有的所有shader
   * @param asyncCallback 如果传入，则会启用异步编译，当所有编译完成后被回调
   */
  compileAllShaders (asyncCallback?: (results: ShaderCompileResult[]) => void): void,
}
