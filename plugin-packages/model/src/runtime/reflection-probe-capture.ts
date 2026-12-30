import type { CullResultsPostProcessor, GPUFramebuffer, Renderer, SerializedRawCubemap } from '@galacean/effects';
import {
  Camera, CameraType, FilterMode, FrustumCullingMode, glContext, Material, math, RenderTextureFormat, RenderTextureReadWrite,
  screenMeshVert, StaticFlags, Texture, TextureDimension, TextureSourceType,
} from '@galacean/effects';
import { MeshComponent } from '../plugin/mesh-component';
import type { ReflectionProbeComponent } from '../plugin/reflection-probe-component';
import { SKYBOX_RENDER_GROUP } from './common';
import { getProbeCopyLevel } from './reflection-probe-filter';
import { ReflectionProbeClearFlags, ReflectionProbeMode } from './reflection-probe-options';
import type { ReflectionProbeSlice } from './reflection-probe-server';
import type { PSceneManager, PSceneStates } from './scene';
import { collectLights } from './lighting';
import { type ProbeCameraData, probeGammaToLinear } from './reflection-probes';
import filterFragment from './shader-libs/standard/reflection-filter.frag.glsl';

// Columns are the screen right, screen up and camera back axes for +X, -X, +Y, -Y, +Z, -Z.
const x = new math.Vector3(1, 0, 0);
const y = new math.Vector3(0, 1, 0);
const z = new math.Vector3(0, 0, 1);
const nx = new math.Vector3(-1, 0, 0);
const ny = new math.Vector3(0, -1, 0);
const nz = new math.Vector3(0, 0, -1);
const faces = [
  new math.Matrix4().setFromBasis(nz, ny, nx),
  new math.Matrix4().setFromBasis(z, ny, x),
  new math.Matrix4().setFromBasis(x, z, ny),
  new math.Matrix4().setFromBasis(x, nz, y),
  new math.Matrix4().setFromBasis(x, ny, nz),
  new math.Matrix4().setFromBasis(nx, ny, z),
] as const;

interface CaptureView {
  position: math.Vector3,
  near: number,
  far: number,
}

/** @internal Only the data that must survive between slices belongs to the probe. */
export interface ReflectionProbeUpdate {
  targets: GPUFramebuffer[],
  /** WebGL 1 keeps the original view across individual face updates. */
  view?: CaptureView,
}

function backgroundChannel (value: number, useFloat32: boolean): number {
  const f = Math.fround;
  const channel = Math.min(1, Math.max(0, value));
  const rounded = useFloat32 ? f(f(f(channel) * 255) + 0.5) : channel * 255 + 0.5;

  return probeGammaToLinear(Math.floor(rounded) / 255);
}

export function reflectionProbeTextureType (probe: ReflectionProbeComponent): SerializedRawCubemap['type'] {
  const { detail } = probe.engine.displayServer.renderingDevice.gpuCapability;

  return probe.hdr && detail.halfFloatColorAttachment && detail.halfFloatLinear ? glContext.HALF_FLOAT : glContext.UNSIGNED_BYTE;
}

function captureFormat (type: GLenum): RenderTextureFormat {
  return type === glContext.HALF_FLOAT ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;
}

const allFaces = (1 << faces.length) - 1;

/** Scene capture camera shared by all cubemap views in this scene. */
export class ReflectionProbeCapture {
  static readonly faces = faces;

  private readonly camera = new Camera('Reflection Probe', { fov: 90, aspect: 1 });
  private readonly position = new math.Vector3();
  private readonly rotation = new math.Quaternion();
  private readonly winSize = new math.Vector2();
  private filter?: Material;
  private mode = ReflectionProbeMode.Baked;

  constructor (
    private readonly scene: PSceneManager,
    private readonly renderer: Renderer,
  ) {}

  private get useMipChain (): boolean {
    const { detail } = this.renderer.engine.displayServer.renderingDevice.gpuCapability;

    return detail.shaderTextureLod && detail.fboRenderMipmap;
  }

  /**
   * Capture six faces and filter the allocated mip levels for subsequent sampling.
   * @hidden
   */
  captureFaces (probe: ReflectionProbeComponent, target: GPUFramebuffer): void {
    this.mode = probe.mode;
    this.renderFaces(probe, target, allFaces);

    const cube = target.getColorTextures()[0];
    const { mipmapCount } = cube;

    if (mipmapCount > 1 && probe.engine.displayServer.renderingDevice.gpuCapability.isWebGL2) {
      const size = cube.width;
      const format = captureFormat(cube.source.type!);
      const readWrite = cube.useSRGBBuffer ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear;
      const blur = this.renderer.getTemporaryRT(
        'Reflection blur', size, size, 0, FilterMode.Trilinear, format, readWrite, 1, TextureDimension.Cube, mipmapCount,
      );

      this.convolve([target, blur], 1, cube);
      this.renderer.releaseTemporaryRT(blur);
    }
  }

  private renderFaces (probe: ReflectionProbeComponent, target: GPUFramebuffer, faceMask: number, view?: CaptureView): void {
    const { camera, renderer, scene } = this;
    const resolution = target.viewport[2];
    const cube = target.getColorTextures()[0];
    const format = captureFormat(cube.source.type!);
    const readWrite = cube.useSRGBBuffer ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear;
    const faceTarget = renderer.getTemporaryRT('Reflection camera', resolution, resolution, 16, FilterMode.Bilinear, format, readWrite);
    const { r, g, b } = probe.backgroundColor;
    const { reflectionProbes } = scene;
    const realtime = this.mode === ReflectionProbeMode.Realtime;
    const singleBounce = realtime && reflectionProbes.bounces === 1;
    const useFloat32 = realtime && renderer.engine.displayServer.renderingDevice.gpuCapability.isWebGL2;
    const clearColor = new math.Color(backgroundChannel(r, useFloat32), backgroundChannel(g, useFloat32), backgroundChannel(b, useFloat32), 1);
    const skybox = probe.clearFlags === ReflectionProbeClearFlags.Skybox ? scene.skybox : undefined;
    // 每个面和投射物按各自的可见索引筛选，保留能向面内投影的面外网格。
    const postProcessCullResultsForReflectionProbes: CullResultsPostProcessor = (renderers, indices, group) => {
      const includeDynamic = realtime || (this.mode === ReflectionProbeMode.Custom && probe.renderDynamicObjects);
      let count = 0;

      for (const index of indices) {
        const object = renderers[index];

        if (group !== undefined) {
          if (group !== SKYBOX_RENDER_GROUP || object !== skybox) {
            continue;
          }
        } else if (!(object instanceof MeshComponent) || (!includeDynamic && !(object.item.staticFlags & StaticFlags.ReflectionProbe))) {
          continue;
        }
        indices[count++] = index;
      }
      indices.length = count;
    };

    if (!view) {
      probe.transform.assignWorldTRS(this.position);
    }
    camera.position = view?.position ?? this.position;
    camera.near = view?.near ?? probe.nearClipPlane;
    camera.far = view?.far ?? probe.farClipPlane;
    camera.frustumCullingMode = useFloat32 ? FrustumCullingMode.Float32 : FrustumCullingMode.Float64;
    this.winSize.set(resolution, resolution);
    if (singleBounce) {
      for (const registeredProbe of reflectionProbes.registeredProbes) {
        reflectionProbes.forceProbeToUseTexture(registeredProbe, null);
      }
    }
    for (let face = 0; face < faces.length; face++) {
      if (faceMask & (1 << face)) {
        camera.setQuat(this.rotation.setFromRotationMatrix(faces[face]));
        const cameraData: ProbeCameraData = {
          camera, cameraType: CameraType.Reflection, targetTexture: faceTarget, clearColor,
          states: this.prepareFace(),
        };

        renderer.engine.renderingServer.renderCamera(scene.sceneRendering, cameraData, postProcessCullResultsForReflectionProbes);
        renderer.copyTexture(faceTarget, cube, face, 0);
      }
    }
    if (singleBounce) {
      reflectionProbes.updateSampleData();
    }
    renderer.releaseTemporaryRT(faceTarget);
  }

  /** 每个面使用自己的相机矩阵和相机空间光照。 */
  private prepareFace (): PSceneStates {
    const { scene, camera } = this;
    const viewProjectionMatrix = camera.getViewProjectionMatrix();
    const inverseViewMatrix = camera.getInverseViewMatrix();

    return {
      ...scene.sceneStates, camera, cameraPosition: camera.worldPosition,
      viewMatrix: camera.getViewMatrix(), inverseViewMatrix,
      projectionMatrix: camera.getProjectionMatrix(), viewProjectionMatrix,
      winSize: this.winSize,
      lighting: collectLights(scene.lightList, inverseViewMatrix),
      reflectionProbes: this.mode === ReflectionProbeMode.Custom ? undefined : scene.reflectionProbes,
    };
  }

  /** @internal */
  begin (probe: ReflectionProbeComponent, targetTexture: Texture | null = null): ReflectionProbeUpdate {
    const resolution = probe.captureResolution;
    const { isWebGL2 } = probe.engine.displayServer.renderingDevice.gpuCapability;
    const format = captureFormat(reflectionProbeTextureType(probe));
    const readWrite = isWebGL2 && format === RenderTextureFormat.RGBA32 ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear;
    const { useMipChain } = this;
    const filterMips = useMipChain && (!targetTexture || targetTexture.mipmapCount > 1);
    const mipCount = filterMips ? Math.floor(Math.log2(resolution)) + 1 : 1;
    const filter = filterMips ? FilterMode.Trilinear : FilterMode.Bilinear;
    const targets = [
      this.renderer.getTemporaryRT('Reflection capture', resolution, resolution, 0, filter, format, readWrite, 1, TextureDimension.Cube, mipCount),
    ];

    const update: ReflectionProbeUpdate = { targets };

    if (!isWebGL2) {
      update.view = { position: probe.transform.getWorldPosition(), near: probe.nearClipPlane, far: probe.farClipPlane };
    }
    if (filterMips) {
      targets.push(this.renderer.getTemporaryRT('Reflection blur', resolution, resolution, 0, filter, format, readWrite, 1, TextureDimension.Cube, mipCount));
    } else if (!useMipChain) {
      // Without both mip rendering and explicit LOD sampling, each level uses a separate cubemap.
      for (let size = resolution >> 1; size > 0; size >>= 1) {
        targets.push(this.renderer.getTemporaryRT('Reflection blur', size, size, 0, FilterMode.Bilinear, format, readWrite, 1, TextureDimension.Cube));
      }
    }

    return update;
  }

  /** @internal Advance one slice. A previously published texture is only touched in the final copy. */
  update (probe: ReflectionProbeComponent, state: ReflectionProbeUpdate, previous: Texture | null, slice?: ReflectionProbeSlice): Texture | null {
    const { renderer } = this;
    const previousFramebuffer = renderer.getFramebuffer();
    const viewport = renderer.getViewport();
    const { targets } = state;
    let result: Texture | null = null;

    // Face capture is followed by one step for mip 1 and one for all remaining mips.
    if (!slice || slice.step < slice.faceSteps) {
      const mask = slice && slice.faceSteps > 1 ? 1 << slice.step : allFaces;

      this.mode = ReflectionProbeMode.Realtime;
      this.renderFaces(probe, targets[0], mask, state.view);
    }
    if (targets.length > 1 && slice && slice.step === slice.faceSteps) {
      this.convolve(targets, 1);
    }
    if (!slice || slice.step > slice.faceSteps) {
      result = previous ?? this.createDestination(targets[0].getColorTextures()[0]);
      this.convolve(targets, slice ? 2 : 1, result);
      result.source.gammaSpace = false;
    }

    renderer.setFramebuffer(previousFramebuffer);
    renderer.setViewport(...viewport);

    return result;
  }

  private convolve (targets: GPUFramebuffer[], firstLevel: number, destination?: Texture): void {
    const resolution = targets[0].viewport[2];

    if (targets.length > 1 && this.useMipChain) {
      targets[0].getColorTextures()[0].filterMode = FilterMode.Point;
      targets[1].getColorTextures()[0].filterMode = FilterMode.Point;
    }
    // The first filter slice only blurs mip 1, leaving both cubemaps ready for the next slice.
    if (!destination) {
      this.blurLevel(targets, firstLevel);

      return;
    }
    for (let level = firstLevel; targets.length > 1 && (resolution >> level) > 0; level++) {
      this.blurLevel(targets, level);
    }
    this.copyLevels(targets, destination, resolution);
  }

  private createDestination (capture: Texture): Texture {
    const { engine, width, height, source } = capture;
    const { type, internalFormat } = source;

    const texture = Texture.create(engine, {
      name: 'Reflection probe', sourceType: TextureSourceType.framebuffer,
      target: glContext.TEXTURE_CUBE_MAP, data: { width, height }, type, internalFormat,
      mipLevelCount: Math.floor(Math.log2(width)) + 1,
    });

    texture.filterMode = FilterMode.Trilinear;

    return texture;
  }

  private getFilter (): Material {
    if (!this.filter) {
      const filter = Material.create(this.renderer.engine, { shader: { name: 'Reflection filter', vertex: screenMeshVert, fragment: filterFragment } });

      filter.blending = false;
      filter.culling = false;
      filter.depthTest = false;
      filter.enableMacro('USE_TEX_LOD', this.useMipChain);
      this.filter = filter;
    }

    return this.filter;
  }

  private blurLevel (targets: GPUFramebuffer[], level: number): void {
    const filter = this.getFilter();
    const { renderer, useMipChain } = this;
    const source = useMipChain ? (level - 1) % 2 : level - 1;
    const input = targets[source].getColorTextures()[0];
    const target = targets[useMipChain ? level % 2 : level];
    const attachments = target.getColorTextures();
    const size = targets[0].viewport[2] >> level;

    filter.enableMacro('PROBE_BLUR', true);
    filter.setTexture('_MainTex', input);
    filter.setFloat('_Texel', 1 / size);
    if (useMipChain) {
      filter.setFloat('_Level', level - 1);
    } else {
      input.filterMode = FilterMode.Point;
    }
    renderer.setFramebuffer(target);
    for (let face = 0; face < faces.length; face++) {
      filter.setMatrix('_FaceToWorld', faces[face]);
      target.resetColorTextures(attachments, face, useMipChain ? level : 0);
      renderer.setViewport(0, 0, size, size);
      renderer.drawFullscreen(filter);
    }
    if (!useMipChain) {
      input.filterMode = FilterMode.Bilinear;
    }
    filter.removeTexture('_MainTex');
  }

  private copyFilteredMips (filter: Material, targets: GPUFramebuffer[], destination: Texture, resolution: number): void {
    const { renderer } = this;
    const target = targets[0];
    const originalAttachments = target.getColorTextures();
    const input = targets.length > 1 ? targets[1].getColorTextures()[0] : originalAttachments[0];
    const attachments = [destination];

    // Odd levels already reside in the second cubemap. Complete it before trilinear sampling.
    renderer.setFramebuffer(target);
    if (targets.length > 1) {
      for (let level = 0; (resolution >> level) > 0; level += 2) {
        for (let face = 0; face < faces.length; face++) {
          target.resetColorTextures(originalAttachments, face, level);
          renderer.copyTexture(target, input, face, level);
        }
      }
      input.filterMode = FilterMode.Trilinear;
    }
    filter.setTexture('_MainTex', input);
    // In-place convolution preserves the captured base level.
    const firstMip = destination === originalAttachments[0] ? 1 : 0;

    for (let level = firstMip; level < destination.mipmapCount; level++) {
      const size = destination.width >> level;

      filter.setFloat('_Level', level === 0 ? 0 : getProbeCopyLevel(resolution, level));
      for (let face = 0; face < faces.length; face++) {
        filter.setMatrix('_FaceToWorld', faces[face]);
        target.resetColorTextures(attachments, face, level);
        renderer.setViewport(0, 0, size, size);
        renderer.drawFullscreen(filter);
      }
    }
    filter.removeTexture('_MainTex');
    target.resetColorTextures(originalAttachments);
    if (targets.length > 1) {
      originalAttachments[0].filterMode = FilterMode.Trilinear;
    }
  }

  private copyLevels (targets: GPUFramebuffer[], destination: Texture, resolution: number): void {
    const { renderer } = this;
    const filter = this.getFilter();

    destination.initialize();
    filter.enableMacro('PROBE_BLUR', false);
    if (this.useMipChain) {
      this.copyFilteredMips(filter, targets, destination, resolution);

      return;
    }

    const capture = targets[0];
    const attachments = capture.getColorTextures();

    for (let face = 0; face < faces.length; face++) {
      capture.resetColorTextures(attachments, face);
      renderer.copyTexture(capture, destination, face, 0);
    }

    // Interpolate the separate cubemaps into a 2D face before copying to the destination mip.
    const lastMip = targets.length - 1;
    const halfSize = resolution >> 1;
    const format = captureFormat(destination.source.type!);
    const intermediate = renderer.getTemporaryRT('Reflection face', halfSize, halfSize, 0, FilterMode.Bilinear, format);

    renderer.setFramebuffer(intermediate);
    for (let level = 1; level <= lastMip; level++) {
      const lod = Math.max(0, Math.min(lastMip, getProbeCopyLevel(resolution, level)));
      const lower = Math.floor(lod);
      const size = resolution >> level;

      filter.setTexture('_MainTex', targets[lower].getColorTextures()[0]);
      filter.setTexture('_NextLevel', targets[Math.ceil(lod)].getColorTextures()[0]);
      filter.setFloat('_Fraction', lod - lower);
      for (let face = 0; face < faces.length; face++) {
        filter.setMatrix('_FaceToWorld', faces[face]);
        renderer.setViewport(0, 0, size, size);
        renderer.drawFullscreen(filter);
        renderer.copyTexture(intermediate, destination, face, level);
      }
    }
    filter.removeTexture('_MainTex');
    filter.removeTexture('_NextLevel');
    renderer.releaseTemporaryRT(intermediate);
  }

  dispose (): void {
    this.filter?.dispose();
  }
}
