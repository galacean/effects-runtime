import type {
  Disposable, RestoreHandler, ShaderCompileResult, ShaderLibrary, ShaderMacros, ShaderWithSource,
} from '@galacean/effects-core';
import { ShaderCompileResultStatus, ShaderType, ShaderFactory, ShaderVariant } from '@galacean/effects-core';
import type { GPUProgramWebGL } from './gpu-program-webgl';
import { assignInspectorName } from './debug-utils';
import type { RenderingDeviceWebGL } from './rendering-device-webgl';

type CompileCallback = (result: ShaderCompileResult) => void;

interface ProgramCompilation {
  nativeProgram: WebGLProgram,
  startTime: number,
  callbacks: CompileCallback[],
  frame?: number,
}

interface CachedProgram {
  source: ShaderWithSource,
  cacheKey: string,
  program: GPUProgramWebGL,
  references: number,
  compilation?: ProgramCompilation,
}

let programSeed = 0;

export class GLShaderLibrary implements ShaderLibrary, Disposable, RestoreHandler {
  readonly shaderResults: Record<string, ShaderCompileResult> = {};

  private glAsyncCompileExt: KHR_parallel_shader_compile | null;
  private readonly programCache = new Map<string, CachedProgram>();
  private readonly programs = new Map<string, CachedProgram>();
  private readonly glVertShaderMap = new Map<string, WebGLShader>();
  private readonly glFragShaderMap = new Map<string, WebGLShader>();
  private shaderAllDone = false;

  constructor (public device: RenderingDeviceWebGL) {
    this.glAsyncCompileExt = device.gpuCapability.glAsyncCompileExt;
  }

  compileAllShaders (asyncCallback?: (results: ShaderCompileResult[]) => void): void {
    if (this.shaderAllDone && !asyncCallback) { return; }
    const pending = Array.from(this.programs.values()).filter(entry => {
      const status = entry.program.compileResult.status;

      return status === ShaderCompileResultStatus.noShader
        || (asyncCallback !== undefined && status === ShaderCompileResultStatus.compiling);
    });

    if (!pending.length) {
      this.shaderAllDone = true;
      asyncCallback?.([]);

      return;
    }
    // Rendering must not synchronously finish an asynchronous batch already submitted.
    this.shaderAllDone = true;
    if (!asyncCallback) {
      pending.forEach(entry => this.compileProgram(entry));

      return;
    }
    const results: ShaderCompileResult[] = new Array(pending.length);
    let remaining = pending.length;

    pending.forEach((entry, index) => this.compileProgram(entry, result => {
      results[index] = { ...result };
      if (--remaining === 0) { asyncCallback(results); }
    }));
  }

  addShader (source: ShaderWithSource, macros?: ShaderMacros): string {
    return this.acquireProgram(source, macros).program.key;
  }

  createShader (source: ShaderWithSource, macros?: ShaderMacros): ShaderVariant {
    const entry = this.acquireProgram(source, macros);

    return new ShaderVariant(this.device.engine, entry.source, entry.program, this);
  }

  compileShader (shader: ShaderVariant, asyncCallback?: CompileCallback): void {
    const entry = this.programs.get(shader.program.key);

    if (entry) {
      this.compileProgram(entry, asyncCallback);
    } else {
      asyncCallback?.(shader.compileResult);
    }
  }

  private acquireProgram (source: ShaderWithSource, macros: ShaderMacros = []): CachedProgram {
    const macroValues = new Map([...(source.macros ?? []), ...macros]);
    const mergedMacros: ShaderMacros = Array.from(macroValues.keys()).sort().map(name => [name, macroValues.get(name)!]);
    const vertex = ShaderFactory.genFinalShaderCode({
      level: this.device.gpuCapability.level, shaderType: ShaderType.vertex, shader: source.vertex, macros: mergedMacros,
    });
    const fragment = ShaderFactory.genFinalShaderCode({
      level: this.device.gpuCapability.level, shaderType: ShaderType.fragment, shader: source.fragment, macros: mergedMacros,
    });
    // Include the boundary so different vertex/fragment pairs cannot share a key.
    const cacheKey = `${vertex.length}:${vertex}${fragment}`;
    let entry = this.programCache.get(cacheKey);

    if (!entry) {
      const program = this.device.createProgram(`program_${programSeed++}`);

      entry = { source: { ...source, vertex, fragment }, cacheKey, program, references: 0 };
      this.programCache.set(cacheKey, entry);
      this.programs.set(program.key, entry);
      this.shaderResults[program.key] = program.compileResult;
      this.shaderAllDone = false;
    }
    entry.references++;

    return entry;
  }

  private compileProgram (entry: CachedProgram, asyncCallback?: CompileCallback): void {
    const result = entry.program.compileResult;

    if (entry.program.isReady || result.status === ShaderCompileResultStatus.fail) {
      asyncCallback?.(result);

      return;
    }
    if (!entry.compilation) {
      const gl = this.device.gl;
      const vertex = this.createGLShader(gl.VERTEX_SHADER, entry.source.vertex);
      const fragment = this.createGLShader(gl.FRAGMENT_SHADER, entry.source.fragment);
      const nativeProgram = gl.createProgram();

      if (!nativeProgram || !vertex || !fragment) {
        if (nativeProgram) { gl.deleteProgram(nativeProgram); }
        result.status = ShaderCompileResultStatus.fail;
        result.error = 'Unable to create the shader program.';
        asyncCallback?.(result);

        return;
      }
      gl.attachShader(nativeProgram, vertex);
      gl.attachShader(nativeProgram, fragment);
      gl.linkProgram(nativeProgram);
      entry.compilation = { nativeProgram, startTime: performance.now(), callbacks: [] };
      result.status = ShaderCompileResultStatus.compiling;
    }
    if (asyncCallback) { entry.compilation.callbacks.push(asyncCallback); }
    this.finishCompilation(entry, !asyncCallback);
  }

  private finishCompilation (entry: CachedProgram, synchronous: boolean): void {
    const compilation = entry.compilation;

    if (!compilation) { return; }
    const { gl } = this.device;
    const { nativeProgram, startTime } = compilation;
    const result = entry.program.compileResult;

    if (!synchronous && this.glAsyncCompileExt && !gl.getProgramParameter(nativeProgram, this.glAsyncCompileExt.COMPLETION_STATUS_KHR)) {
      if (compilation.frame === undefined) {
        compilation.frame = requestAnimationFrame(() => {
          compilation.frame = undefined;
          this.finishCompilation(entry, false);
        });
      }

      return;
    }
    if (compilation.frame !== undefined) { cancelAnimationFrame(compilation.frame); }
    const linked = gl.getProgramParameter(nativeProgram, gl.LINK_STATUS);

    if (linked) {
      entry.program.initialize(nativeProgram);
      assignInspectorName(nativeProgram, entry.source.name);
      gl.validateProgram(nativeProgram);
      const valid = gl.getProgramParameter(nativeProgram, gl.VALIDATE_STATUS);
      const validationError = valid ? null : gl.getProgramInfoLog(nativeProgram);
      const samplerValidation = validationError?.includes('the same texture') || validationError?.includes('Two textures of different types use the same sampler');

      if (!valid && !samplerValidation) {
        result.status = ShaderCompileResultStatus.fail;
        result.error = validationError;
        entry.program.releaseGPU();
      } else {
        result.status = ShaderCompileResultStatus.success;
        result.error = undefined;
      }
    } else {
      result.status = ShaderCompileResultStatus.fail;
      const vertex = this.glVertShaderMap.get(entry.source.vertex);
      const fragment = this.glFragShaderMap.get(entry.source.fragment);
      const vertexError = vertex && checkShader(gl, vertex, 'vertex', entry.source.vertex)?.error;
      const fragmentError = fragment && checkShader(gl, fragment, 'fragment', entry.source.fragment)?.error;

      result.error = [vertexError, fragmentError].filter(Boolean).join('\n') || gl.getProgramInfoLog(nativeProgram);
      gl.deleteProgram(nativeProgram);
    }
    result.compileTime = performance.now() - startTime;
    entry.compilation = undefined;
    if (result.status === ShaderCompileResultStatus.fail) { console.error('compileProgramError: ' + result.error); }
    compilation.callbacks.forEach(callback => callback(result));
  }

  private createGLShader (type: GLenum, code: string): WebGLShader | null {
    const { gl } = this.device;
    const cache = type === gl.VERTEX_SHADER ? this.glVertShaderMap : this.glFragShaderMap;
    const cached = cache.get(code);

    if (cached) { return cached; }
    const shader = gl.createShader(type);

    if (shader) {
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      cache.set(code, shader);
    }

    return shader;
  }

  deleteShader (key: string): void {
    const entry = this.programs.get(key);

    if (!entry || --entry.references > 0) { return; }
    this.programs.delete(key);
    this.programCache.delete(entry.cacheKey);
    delete this.shaderResults[key];
    this.cancelCompilation(entry);
    entry.program.dispose();
  }

  private cancelCompilation (entry: CachedProgram): void {
    const compilation = entry.compilation;

    if (!compilation) { return; }
    entry.compilation = undefined;
    if (compilation.frame !== undefined) { cancelAnimationFrame(compilation.frame); }
    const { gl } = this.device;

    if (gl.isProgram(compilation.nativeProgram)) { gl.deleteProgram(compilation.nativeProgram); }
    const result = entry.program.compileResult;

    result.status = ShaderCompileResultStatus.noShader;
    compilation.callbacks.forEach(callback => callback(result));
  }

  async restore (): Promise<void> {
    this.glAsyncCompileExt = this.device.gl.getExtension('KHR_parallel_shader_compile');
    this.clearShaderStages();
    this.shaderAllDone = false;
    const entries = Array.from(this.programs.values());

    await Promise.all(entries.map(entry => {
      const callbacks = entry.compilation?.callbacks.splice(0) ?? [];

      this.cancelCompilation(entry);
      entry.program.releaseGPU();
      entry.program.compileResult.status = ShaderCompileResultStatus.noShader;
      entry.program.compileResult.error = undefined;

      return new Promise<void>(resolve => {
        this.compileProgram(entry, result => {
          callbacks.forEach(callback => callback(result));
          resolve();
        });
      });
    }));
  }

  dispose (): void {
    const entries = Array.from(this.programs.values());

    this.programs.clear();
    this.programCache.clear();
    for (const entry of entries) {
      delete this.shaderResults[entry.program.key];
      this.cancelCompilation(entry);
      entry.program.dispose();
    }
    this.clearShaderStages();
  }

  private clearShaderStages (): void {
    const { gl } = this.device;

    // Handles from a lost context are already invalid after restoration.
    this.glVertShaderMap.forEach(shader => { if (gl.isShader(shader)) { gl.deleteShader(shader); } });
    this.glFragShaderMap.forEach(shader => { if (gl.isShader(shader)) { gl.deleteShader(shader); } });
    this.glVertShaderMap.clear();
    this.glFragShaderMap.clear();
  }
}

function checkShader (gl: WebGLRenderingContext, shader: WebGLShader, type: string, code: string) {
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const error = gl.getShaderInfoLog(shader);

    console.error(
      'compile ' + type + ' error: ' + error,
      (code ?? '')
        .split('\n')
        .map((line, index) => `${index + 1} ${line}`)
        .join('\n')
    );

    return { error, status: ShaderCompileResultStatus.fail };
  }
}

export function stringHash (...strings: string[]): number {
  let h = 0;

  for (let j = 0; j < arguments.length; j++) {
    const s = strings[j];

    for (let i = 0; i < s.length; i++) {
      h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    }
  }

  return h;
}
