import type { Texture, math } from '@galacean/effects-core';
import { GPUProgram } from '@galacean/effects-core';
import type { RenderingDeviceWebGL } from './rendering-device-webgl';

type Color = math.Color;
type Vector2 = math.Vector2;
type Vector3 = math.Vector3;
type Vector4 = math.Vector4;
type Matrix3 = math.Matrix3;
type Matrix4 = math.Matrix4;
type Quaternion = math.Quaternion;

export interface ProgramAttributeInfo {
  readonly name: string,
  readonly size: number,
  readonly type: number,
  readonly loc: number,
}

// TODO: 待移除？
export interface ProgramUniformInfo {
  readonly loc: WebGLUniformLocation,
  readonly subInfos: ProgramUniformInfo[],
  readonly name: string,
  readonly size: number,
  readonly type: number,
  readonly textureIndex: number,
  readonly isTexture: boolean,
}
export class GPUProgramWebGL extends GPUProgram {
  program: WebGLProgram | null = null;

  private uniformLocations: Record<string, WebGLUniformLocation | null> = {};
  private samplerChannels: Record<string, number> = {};

  private attribInfoMap: Record<string, ProgramAttributeInfo> = {};
  private attributeNames: string[] = [];

  initialize (program: WebGLProgram): void {
    this.releaseGPU();
    this.program = program;
    const device = this.device as RenderingDeviceWebGL;

    device.useProgram(program);
    this.attribInfoMap = this.createAttribMap();
    this.attributeNames = Object.keys(this.attribInfoMap);
    this.initializeUniforms();
    device.useProgram(null);
    this.initialized = true;
  }

  override setFloat (name: string, value: number) {
    (this.device as RenderingDeviceWebGL).setFloat(this.getUniformLocation(name), value);
  }
  override setInt (name: string, value: number) {
    (this.device as RenderingDeviceWebGL).setInt(this.getUniformLocation(name), value);
  }
  override setFloats (name: string, value: number[]) {
    (this.device as RenderingDeviceWebGL).setFloats(this.getUniformLocation(name), value);
  }
  override setTexture (name: string, texture: Texture) {
    const channel = this.samplerChannels[name];

    if (channel !== undefined) {
      (this.device as RenderingDeviceWebGL).setTexture(channel, texture);
    }
  }
  override setVector2 (name: string, value: Vector2) {
    (this.device as RenderingDeviceWebGL).setVector2(this.getUniformLocation(name), value);
  }
  override setVector3 (name: string, value: Vector3) {
    (this.device as RenderingDeviceWebGL).setVector3(this.getUniformLocation(name), value);
  }
  override setVector4 (name: string, value: Vector4) {
    (this.device as RenderingDeviceWebGL).setVector4(this.getUniformLocation(name), value);
  }
  override setColor (name: string, value: Color) {
    (this.device as RenderingDeviceWebGL).setColor(this.getUniformLocation(name), value);
  }
  override setQuaternion (name: string, value: Quaternion) {
    (this.device as RenderingDeviceWebGL).setQuaternion(this.getUniformLocation(name), value);
  }
  override setMatrix (name: string, value: Matrix4) {
    (this.device as RenderingDeviceWebGL).setMatrix(this.getUniformLocation(name), value);
  }
  override setMatrix3 (name: string, value: Matrix3) {
    (this.device as RenderingDeviceWebGL).setMatrix3(this.getUniformLocation(name), value);
  }
  override setVector4Array (name: string, array: number[]) {
    (this.device as RenderingDeviceWebGL).setVector4Array(this.getUniformLocation(name), array);
  }
  override setMatrixArray (name: string, array: number[]) {
    (this.device as RenderingDeviceWebGL).setMatrixArray(this.getUniformLocation(name), array);
  }

  override bind (): void {
    (this.device as RenderingDeviceWebGL).useProgram(this.program);
  }

  /**
   * @hide
   */
  override getAttributesNames (): readonly string[] {
    return this.attributeNames;
  }

  /**
   * @hide
   */
  override getAttributeLocation (index: number): number {
    const name = this.attributeNames[index];

    return name === undefined ? -1 : this.attribInfoMap[name].loc;
  }

  private createAttribMap () {
    const { gl } = this.device as RenderingDeviceWebGL;
    const program = this.program!;
    const attribMap: Record<string, ProgramAttributeInfo> = {};
    const num = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES);

    for (let i = 0; i < num; i++) {
      const info = gl.getActiveAttrib(program, i);

      if (info) {
        const { name, type, size } = info;
        const loc = gl.getAttribLocation(program, name);

        attribMap[name] = {
          type, name, size, loc,
        };
      }
    }

    return attribMap;
  }

  private getUniformLocation (name: string): WebGLUniformLocation | null {
    let location = this.uniformLocations[name];

    if (location === undefined) {
      const { gl } = this.device as RenderingDeviceWebGL;

      location = gl.getUniformLocation(this.program!, name);
      this.uniformLocations[name] = location;
    }

    return location;
  }

  private initializeUniforms (): void {
    const { gl } = this.device as RenderingDeviceWebGL;
    const program = this.program!;
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    let channel = 0;

    for (let index = 0; index < count; index++) {
      const info = gl.getActiveUniform(program, index)!;
      const location = gl.getUniformLocation(program, info.name);

      if (location === null) { continue; }
      const isArray = info.name.endsWith('[0]');
      const name = isArray ? info.name.slice(0, -3) : info.name;

      this.uniformLocations[info.name] = location;
      this.uniformLocations[name] = location;
      if (!isSamplerType(gl, info.type)) { continue; }
      this.samplerChannels[name] = channel;
      if (isArray) {
        const channels = new Int32Array(info.size);

        for (let element = 0; element < info.size; element++) {
          channels[element] = channel;
          this.samplerChannels[`${name}[${element}]`] = channel++;
        }
        gl.uniform1iv(location, channels);
      } else {
        gl.uniform1i(location, channel++);
      }
    }
  }

  protected override onReleaseGPU (): void {
    const device = this.device as RenderingDeviceWebGL;

    device.invalidateProgram(this.program!);
    if (!device.gl.isContextLost()) {
      device.gl.deleteProgram(this.program);
    }
    this.program = null;
    this.attribInfoMap = {};
    this.attributeNames = [];
    this.uniformLocations = {};
    this.samplerChannels = {};
  }
}

function isSamplerType (gl: WebGL2RenderingContext, type: number): boolean {
  switch (type) {
    case gl.SAMPLER_2D:
    case gl.SAMPLER_CUBE:
    case gl.SAMPLER_3D:
    case gl.SAMPLER_2D_ARRAY:
    case gl.SAMPLER_2D_SHADOW:
    case gl.SAMPLER_CUBE_SHADOW:
    case gl.SAMPLER_2D_ARRAY_SHADOW:
    case gl.INT_SAMPLER_2D:
    case gl.INT_SAMPLER_3D:
    case gl.INT_SAMPLER_CUBE:
    case gl.INT_SAMPLER_2D_ARRAY:
    case gl.UNSIGNED_INT_SAMPLER_2D:
    case gl.UNSIGNED_INT_SAMPLER_3D:
    case gl.UNSIGNED_INT_SAMPLER_CUBE:
    case gl.UNSIGNED_INT_SAMPLER_2D_ARRAY:
      return true;
    default:
      return false;
  }
}
