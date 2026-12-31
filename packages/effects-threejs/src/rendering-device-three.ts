import type {
  Composition, GPUBuffer, IndicesArray, spec,
} from '@galacean/effects-core';
import {
  DrawPass, RenderingDevice, GPUCapability, SortingCriteria, ViewMode, toBufferView,
} from '@galacean/effects-core';
import type * as THREE from 'three';
import { GPUBufferThree } from './gpu-buffer-three';
import { GPUTextureThree } from './gpu-texture-three';

export interface RenderingDeviceThreeOptions {
  threeCamera?: THREE.Camera,
  composition: Composition,
  threeGroup: THREE.Group,
}

type BufferData = number[] | ArrayBuffer | ArrayBufferView;

/** Adapts effects buffers and scene bindings to the host Three.js renderer. */
export class RenderingDeviceThree extends RenderingDevice {
  threeCamera?: THREE.Camera;
  threeGroup: THREE.Group;
  composition: Composition;

  /** The host supplies its context after Engine construction, keeping canvas sizing with Three.js. */
  setContext (context: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.gpuCapability = new GPUCapability(context);
  }

  override getWidth (): number {
    return this.engine.canvas.width;
  }

  override getHeight (): number {
    return this.engine.canvas.height;
  }

  setOptions (options: RenderingDeviceThreeOptions) {
    const { threeCamera, threeGroup, composition } = options;

    this.threeCamera = threeCamera;
    this.threeGroup = threeGroup;
    this.composition = composition;
  }

  drawComposition (composition: Composition): void {
    const { engine } = this;
    const { renderer } = engine;
    const data = renderer.renderingData;
    const previousComposition = this.composition;

    data.reset({
      camera: composition.camera,
      targetTexture: null,
      postProcessEnabled: false,
    }, composition.sceneRendering);

    this.composition = composition;
    try {
      data.cullResults = renderer.cull();
      renderer.onPostCullRenderPasses();
      renderer.setupCameraProperties(composition.camera);
      data.drawPass = composition.camera.renderMode === ViewMode.Wireframe ? DrawPass.Wireframe : DrawPass.Forward;
      const list = renderer.createRendererList({
        cullingResults: data.cullResults,
        sortingCriteria: SortingCriteria.RendererPriority,
      });

      renderer.drawRendererList(list);
    } finally {
      renderer.clearRendererLists();
      data.clear();
      this.composition = previousComposition;
    }
  }

  override createTexture (): GPUTextureThree {
    return new GPUTextureThree(this);
  }

  override createBuffer (): GPUBufferThree {
    return new GPUBufferThree(this);
  }

  override updateDynamicVertexBuffer (
    vertexBuffer: GPUBuffer,
    data: BufferData,
    byteOffset = 0,
    byteLength?: number,
  ): void {
    const view = toBufferView(data);
    const length = byteLength === undefined ? view.byteLength : Math.min(byteLength, view.byteLength);
    const buffer = vertexBuffer as GPUBufferThree;
    const resource = buffer.resource;

    if (!resource) {
      return;
    }
    if (byteOffset < 0 || length < 0 || byteOffset + length > vertexBuffer.capacity) {
      throw new RangeError('Buffer update is out of range.');
    }
    if (length === 0) {
      return;
    }
    const target = resource.array as spec.TypedArray;

    new Uint8Array(target.buffer, target.byteOffset, target.byteLength)
      .set(new Uint8Array(view.buffer, view.byteOffset, length), byteOffset);
    buffer.markVertexBuffersUpdated(byteOffset, length);
  }

  override updateDynamicIndexBuffer (
    indexBuffer: GPUBuffer,
    indices: IndicesArray,
    byteOffset = 0,
  ): void {
    const data = indexBuffer.is32Bits
      ? indices instanceof Uint32Array ? indices : new Uint32Array(indices)
      : indices instanceof Uint16Array ? indices : new Uint16Array(indices);

    const resource = (indexBuffer as GPUBufferThree).resource;

    if (!resource) {
      return;
    }
    if (byteOffset < 0 || byteOffset + data.byteLength > indexBuffer.capacity) {
      throw new RangeError('Buffer update is out of range.');
    }
    const target = resource.array as spec.TypedArray;
    const elementOffset = byteOffset / target.BYTES_PER_ELEMENT;

    if (!Number.isInteger(elementOffset)) {
      throw new RangeError('Buffer update is not aligned.');
    }
    if (data.length === 0) {
      return;
    }
    target.set(data, elementOffset);
    const range = resource.updateRange;
    let start = elementOffset;
    let end = elementOffset + data.length;

    if (range.count > 0) {
      start = Math.min(start, range.offset);
      end = Math.max(end, range.offset + range.count);
    }
    range.offset = start;
    range.count = end - start;
    resource.needsUpdate = true;
  }
}
