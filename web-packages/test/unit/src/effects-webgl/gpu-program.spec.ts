import { Engine, GPUProgram, GPUResource, ShaderCompileResultStatus, ShaderVariant, Asset, spec } from '@galacean/effects-core';
import { GPUProgramWebGL } from '@galacean/effects-webgl';
import type { RenderingDeviceWebGL } from '@galacean/effects-webgl';

const { expect } = chai;
const vertex = 'attribute vec2 aPosition; void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }';
const fragment = 'precision mediump float; void main() { gl_FragColor = vec4(1.0); }';

describe('webgl/gpu-program', () => {
  let engine: Engine;
  let device: RenderingDeviceWebGL;
  let gl: WebGL2RenderingContext;

  beforeEach(() => {
    engine = new Engine(document.createElement('canvas'), { glType: 'webgl2', manualRender: true });
    device = engine.displayServer.renderingDevice as RenderingDeviceWebGL;
    gl = device.gl;
  });

  afterEach(() => {
    engine.dispose();
  });

  function createLinkedProgram (): WebGLProgram {
    const program = gl.createProgram()!;

    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;

      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      expect(gl.getShaderParameter(shader, gl.COMPILE_STATUS), gl.getShaderInfoLog(shader) ?? '').equals(true);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    expect(gl.getProgramParameter(program, gl.LINK_STATUS), gl.getProgramInfoLog(program) ?? '').equals(true);

    return program;
  }

  it('registers an unallocated object, preserves attributes and can release and initialize again', () => {
    const count = device['resources'].length;
    const resource = device.createProgram('lifetime');

    expect(resource).instanceOf(GPUProgram);
    expect(resource).instanceOf(GPUResource);
    expect(resource).instanceOf(GPUProgramWebGL);
    expect(resource.program).equals(null);
    expect(device['resources'].length).equals(count + 1);
    const native = createLinkedProgram();

    resource.initialize(native);
    expect(resource.getAttributesNames()).deep.equals(['aPosition']);
    expect(resource.getAttributeLocation(0)).equals(gl.getAttribLocation(native, 'aPosition'));
    expect(resource.getAttributeLocation(1)).equals(-1);
    expect(gl.getParameter(gl.CURRENT_PROGRAM)).equals(null);
    let releases = 0;

    resource.on('releasing', () => {
      releases++;
      expect(resource.device).equals(device);
      expect(gl.isProgram(resource.program)).equals(true);
    });
    resource.releaseGPU();
    expect(releases).equals(1);
    expect(resource.program).equals(null);
    expect(resource.getAttributesNames()).deep.equals([]);
    expect(gl.isProgram(native)).equals(false);
    expect(device['resources'].length).equals(count + 1);
    const replacement = createLinkedProgram();

    resource.initialize(replacement);
    resource.bind();
    expect(gl.getParameter(gl.CURRENT_PROGRAM)).equals(replacement);
    device.useProgram(null);
    resource.dispose();
    resource.dispose();
    expect(releases).equals(2);
    expect(resource.device).equals(null);
    expect(gl.isProgram(replacement)).equals(false);
    expect(device['resources'].length).equals(count);
  });

  it('forgets the released binding without adding an unbind call', () => {
    const resource = device.createProgram('bound');
    const native = createLinkedProgram();

    resource.initialize(native);
    resource.bind();
    expect(device['glCapabilityCache'].useProgram).equals(native);
    resource.releaseGPU();
    expect(device['glCapabilityCache'].useProgram).equals(undefined);
    // WebGL defers deletion of a current program until it is unbound.
    expect(gl.getParameter(gl.CURRENT_PROGRAM)).equals(native);
    device.useProgram(null);
    expect(gl.isProgram(native)).equals(false);
    resource.dispose();
  });

  it('detaches surviving resources on device shutdown and deletes only once', () => {
    const resource = device.createProgram('shutdown');
    const native = createLinkedProgram();

    resource.initialize(native);
    let deletions = 0;
    const deleteProgram = gl.deleteProgram.bind(gl);

    gl.deleteProgram = program => {
      if (program === native) {
        deletions++;
      }
      deleteProgram(program);
    };
    device.dispose();
    expect(resource.device).equals(null);
    expect(resource.program).equals(null);
    expect(deletions).equals(1);
    resource.dispose();
    resource.dispose();
    expect(deletions).equals(1);
  });

  it('releases a shared program after the last variant is disposed', () => {
    const library = device.shaderLibrary;
    const first = library.createShader({ vertex, fragment });
    const second = library.createShader({ vertex, fragment });

    expect(second).not.equals(first);
    expect(second.program).equals(first.program);
    first.initialize();
    const native = (first.program as GPUProgramWebGL).program;

    first.dispose();
    first.dispose();
    expect(gl.isProgram(native)).equals(true);
    expect(second.initialized).equals(true);
    second.dispose();
    expect(gl.isProgram(native)).equals(false);
    expect(device['resources'].filter(resource => resource instanceof GPUProgram)).length(0);
  });

  it('keeps variant identity and stable uniform/sampler bindings on a shared program', () => {
    const source = {
      vertex,
      fragment: `precision mediump float;
        uniform float uValue;
        uniform sampler2D uFirst;
        uniform sampler2D uSecond;
        void main() {
          gl_FragColor = (texture2D(uFirst, vec2(0.0)) + texture2D(uSecond, vec2(0.0))) * uValue;
        }`,
    };
    const variant = device.shaderLibrary.createShader(source);
    const shared = device.shaderLibrary.createShader(source);
    const id = variant.getInstanceId();

    expect(variant).instanceOf(ShaderVariant);
    expect(variant).instanceOf(Asset);
    expect(shared).not.equals(variant);
    expect(shared.program).equals(variant.program);
    variant.initialize();
    variant.bind();
    const program = (variant.program as GPUProgramWebGL).program!;
    const texture = engine.assetServer.whiteTexture;

    texture.initialize();
    const firstLocation = gl.getUniformLocation(program, 'uFirst')!;
    const secondLocation = gl.getUniformLocation(program, 'uSecond')!;
    const firstChannel = gl.getUniform(program, firstLocation);
    const secondChannel = gl.getUniform(program, secondLocation);

    expect(firstChannel).not.equals(secondChannel);
    variant.setFloat('uValue', 0.5);
    variant.setTexture('uSecond', texture);
    variant.setTexture('uFirst', texture);
    expect(gl.getUniform(program, gl.getUniformLocation(program, 'uValue')!)).equals(0.5);
    expect(gl.getUniform(program, firstLocation)).equals(firstChannel);
    expect(gl.getUniform(program, secondLocation)).equals(secondChannel);

    shared.setFloat('uValue', 0.25);
    shared.setTexture('uSecond', texture);
    expect(gl.getUniform(program, gl.getUniformLocation(program, 'uValue')!)).equals(0.25);
    expect(gl.getUniform(program, firstLocation)).equals(firstChannel);
    expect(gl.getUniform(program, secondLocation)).equals(secondChannel);
    variant.toData();
    expect(variant.definition).deep.equals({
      dataType: spec.DataType.Shader,
      id,
      vertex: variant.source.vertex,
      fragment: variant.source.fragment,
    });
  });

  it('releases a failed program when its variant is disposed', () => {
    const count = device['resources'].length;
    const getProgramParameter = gl.getProgramParameter.bind(gl);

    gl.getProgramParameter = (program, name) => name === gl.VALIDATE_STATUS ? false : getProgramParameter(program, name);
    gl.getProgramInfoLog = () => 'test validation failure';
    const shader = device.shaderLibrary.createShader({ vertex, fragment });

    shader.initialize();
    expect(shader.compileResult.status).equals(ShaderCompileResultStatus.fail);
    expect(shader.initialized).equals(false);
    shader.dispose();
    expect(device['resources'].length).equals(count);
  });
});
