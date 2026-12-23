import type { Engine, GPUFramebuffer, SerializedRawCubemap, Texture } from '@galacean/effects';
import { FilterMode, glContext, RenderTextureFormat, RenderTextureReadWrite, StaticFlags, TextureDimension } from '@galacean/effects';
import type { PSceneManager, ReflectionProbeComponent } from '@galacean/effects-plugin-model';
import { getSceneManager, maxSpecularMip, ReflectionProbeCapture, ReflectionProbeMode, reflectionProbeTextureType } from '@galacean/effects-plugin-model';
import type { EditorRenderingDevice } from '../../../platform/effects-runtime/editor-rendering-device';
import { type ConvolutionInput, maxSourceSize, prepareSourceFace } from './reflection-probe-convolution';
import ReflectionProbeWorker from './reflection-probe-worker?worker';

/** Linear RGBA, one complete mip chain per cubemap face. */
export interface ReflectionCaptureData {
  faceSize: number,
  type: SerializedRawCubemap['type'],
  pixels: Uint16Array | Uint8Array,
}

// Keep the rounding bit even for the smallest half subnormal. Midpoints round away from zero.
function writePixels (pixels: Uint16Array | Uint8Array, offset: number, data: Float32Array): void {
  if (pixels instanceof Uint8Array) {
    for (let i = 0; i < data.length; i++) {
      pixels[offset + i] = Math.round(data[i] * 255);
    }

    return;
  }

  const words = new Uint32Array(data.buffer, data.byteOffset, data.length);

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const sign = (word >>> 16) & 0x8000;
    const exponent = (word >>> 23) & 255;
    const mantissa = word & 0x7fffff;
    let value: number;

    if (exponent < 102) {
      value = 0;
    } else if (exponent < 113) {
      const shift = 126 - exponent;

      value = ((mantissa | 0x800000) + (1 << (shift - 1))) >>> shift;
    } else if (exponent < 143) {
      value = ((exponent - 112) << 10) + ((mantissa + 0x1000) >>> 13);
    } else {
      value = exponent === 255 && mantissa ? 0x7e00 : 0x7c00;
    }
    pixels[offset + i] = sign | value;
  }
}

function filterFace (input: ConvolutionInput, capture: ReflectionCaptureData): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new ReflectionProbeWorker();

    worker.onerror = event => {
      worker.terminate();
      reject(new Error(event.message));
    };
    worker.onmessage = (event: MessageEvent<Float32Array>) => {
      worker.terminate();
      const { face, resolution } = input;
      const offset = face * (capture.pixels.length / 6) + resolution * resolution * 4;

      writePixels(capture.pixels, offset, event.data);
      resolve();
    };
    worker.postMessage(input);
  });
}

function captureFaces (scene: PSceneManager, probe: ReflectionProbeComponent, type: SerializedRawCubemap['type'], mipCount = 1): GPUFramebuffer {
  const { resolution } = probe;
  const format = type === glContext.HALF_FLOAT ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;
  const filter = mipCount > 1 ? FilterMode.Trilinear : FilterMode.Bilinear;
  const target = probe.engine.renderer.getTemporaryRT(
    'Reflection capture', resolution, resolution, 0, filter, format, RenderTextureReadWrite.Linear, 1, TextureDimension.Cube, mipCount,
  );
  const includeDynamic = probe.mode === ReflectionProbeMode.Custom && probe.renderDynamicObjects;

  scene.reflectionProbeCapture.captureFaces(probe, target, includeDynamic ? StaticFlags.None : StaticFlags.ReflectionProbe);

  return target;
}

/** Only the last bounce needs a CPU readback and the offline convolution. */
function renderBounces (
  scene: PSceneManager, probes: ReflectionProbeComponent[], fullBake: boolean, snapshots?: ReadonlyMap<ReflectionProbeComponent, Texture>,
): GPUFramebuffer[] {
  const { reflectionProbes } = scene;
  const { renderer } = probes[0].engine;
  let previous: GPUFramebuffer[] = [];

  reflectionProbes.update();
  if (snapshots) {
    for (const [probe, texture] of snapshots) {
      reflectionProbes.forceProbeToUseTexture(probe, texture);
    }
  }
  for (const probe of probes) {
    reflectionProbes.forceProbeToUseTexture(probe, null);
  }
  if (fullBake) {
    for (const probe of reflectionProbes.registeredProbes) {
      if (probe.mode === ReflectionProbeMode.Realtime) {
        reflectionProbes.forceProbeToUseTexture(probe, null);
      }
    }
  }

  for (let bounce = 1; bounce < reflectionProbes.bounces; bounce++) {
    const next: GPUFramebuffer[] = [];

    for (const probe of probes) {
      next.push(captureFaces(scene, probe, reflectionProbeTextureType(probe), Math.log2(probe.resolution) + 1));
    }
    // All probes read the same previous bounce, regardless of capture order.
    for (const target of previous) {
      renderer.releaseTemporaryRT(target);
    }
    for (let i = 0; i < next.length; i++) {
      const texture = next[i].getColorTextures()[0];

      texture.source.gammaSpace = false;
      reflectionProbes.forceProbeToUseTexture(probes[i], texture);
    }
    previous = next;
  }

  return previous;
}

export async function bakeReflectionProbes (
  engine: Engine, probes: ReflectionProbeComponent[], fullBake = false, snapshots?: ReadonlyMap<ReflectionProbeComponent, Texture>,
): Promise<ReflectionCaptureData[]> {
  if (!probes.length) {
    return [];
  }
  const scene = getSceneManager(probes[0]);

  if (!scene?.sceneStates) {
    throw new Error('Reflection baking requires an active model scene.');
  }
  const { renderer } = engine;
  const device = engine.displayServer.renderingDevice as EditorRenderingDevice;
  const captures: ReflectionCaptureData[] = [];
  const sources: Float32Array[] = [];

  // Keep every capture in the same editor frame before yielding to the workers.
  device.prepareFrame();
  const previousFramebuffer = renderer.getFramebuffer();
  const viewport = renderer.getViewport();
  const baked = probes[0].mode === ReflectionProbeMode.Baked;
  const targets = baked ? renderBounces(scene, probes, fullBake, snapshots) : [];

  for (const probe of probes) {
    const { resolution } = probe;
    const type = reflectionProbeTextureType(probe);
    const target = captureFaces(scene, probe, type);
    const length = (8 * resolution * resolution - 2) * 4;
    const pixels = type === glContext.HALF_FLOAT ? new Uint16Array(length) : new Uint8Array(length);
    const capture = { faceSize: resolution, type, pixels };

    sources.push(readFaces(target, device, capture));
    captures.push(capture);
    renderer.releaseTemporaryRT(target);
  }
  if (baked) {
    scene.reflectionProbes.updateSampleData();
  }
  renderer.setFramebuffer(previousFramebuffer);
  renderer.setViewport(...viewport);
  for (const target of targets) {
    renderer.releaseTemporaryRT(target);
  }

  for (let i = 0; i < captures.length; i++) {
    const capture = captures[i];
    const faces: Promise<void>[] = [];

    for (let face = 0; face < ReflectionProbeCapture.faces.length; face++) {
      faces.push(filterFace({ source: sources[i], resolution: capture.faceSize, maxSpecularMip, face }, capture));
    }
    await Promise.all(faces);
  }

  return captures;
}

function readFaces (capture: GPUFramebuffer, device: EditorRenderingDevice, data: ReflectionCaptureData): Float32Array {
  const { gl } = device;
  const { pixels, faceSize: resolution } = data;
  const attachments = capture.getColorTextures();
  const count = resolution * resolution * 4;
  const rgba = new Float32Array(count);
  const source = new Float32Array(Math.min(resolution, maxSourceSize) ** 2 * 4 * ReflectionProbeCapture.faces.length);

  for (let face = 0; face < ReflectionProbeCapture.faces.length; face++) {
    const offset = face * (pixels.length / 6);

    capture.resetColorTextures(attachments, face);
    if (pixels instanceof Uint16Array) {
      gl.readPixels(0, 0, resolution, resolution, gl.RGBA, gl.FLOAT, rgba);
      writePixels(pixels, offset, rgba);
    } else {
      gl.readPixels(0, 0, resolution, resolution, gl.RGBA, gl.UNSIGNED_BYTE, pixels.subarray(offset, offset + count));
      for (let i = 0; i < count; i++) {
        rgba[i] = pixels[offset + i] / 255;
      }
    }
    const mip = prepareSourceFace(rgba, resolution);

    source.set(mip, face * mip.length);
  }

  return source;
}
