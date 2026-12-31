import type { CullResultsPostProcessor, GPUFramebuffer, Renderer, SerializedRawCubemap } from '@galacean/effects';
import {
  Camera, CameraType, FilterMode, glContext, Material, math, RenderTextureFormat, RenderTextureReadWrite,
  screenMeshVert, StaticFlags, Texture, TextureDimension, TextureSourceType,
} from '@galacean/effects';
import { MeshComponent } from '../plugin/mesh-component';
import type { ReflectionProbeComponent } from '../plugin/reflection-probe-component';
import { SKYBOX_RENDER_GROUP } from './common';
import { getProbeCopyLevel } from './reflection-probe-filter';
import { ReflectionProbeClearFlags, ReflectionProbeMode } from './reflection-probe-options';
import type { ReflectionProbeSlice } from './reflection-probe-server';
import type { PSceneManager, PSceneStates } from './scene';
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

function backgroundChannel (value: number): number {
  const channel = Math.min(1, Math.max(0, value));

  return probeGammaToLinear(Math.round(channel * 255) / 255);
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
  ) {
    this.camera.frustumCulling = true;
  }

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
    const cube = target.getColorTextures()[0];

    if (cube.mipmapCount === 1) {
      this.renderFaces(probe, target, allFaces);

      return;
    }

    // 无法直接渲染到 mip 层时，先逐层采集到独立贴图，再拷回目标。
    const targets = this.begin(probe, cube, this.useMipChain ? target : undefined);

    this.renderFaces(probe, targets[0], allFaces);
    this.convolve(targets, 1, cube);
    for (const rt of targets) {
      if (rt !== target) {
        this.renderer.releaseTemporaryRT(rt);
      }
    }
  }

  private renderFaces (probe: ReflectionProbeComponent, target: GPUFramebuffer, faceMask: number): void {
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
    const clearColor = new math.Color(backgroundChannel(r), backgroundChannel(g), backgroundChannel(b), 1);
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

    probe.transform.assignWorldTRS(this.position);
    camera.position = this.position;
    camera.near = probe.nearClipPlane;
    camera.far = probe.farClipPlane;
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

  /** 每个面使用自己的相机矩阵。 */
  private prepareFace (): PSceneStates {
    const { scene, camera } = this;
    const viewProjectionMatrix = camera.getViewProjectionMatrix();

    return {
      ...scene.sceneStates, camera, cameraPosition: camera.worldPosition,
      viewMatrix: camera.getViewMatrix(), inverseViewMatrix: camera.getInverseViewMatrix(),
      projectionMatrix: camera.getProjectionMatrix(), viewProjectionMatrix,
      winSize: this.winSize,
      reflectionProbes: this.mode === ReflectionProbeMode.Custom ? undefined : scene.reflectionProbes,
    };
  }

  /** @internal */
  begin (probe: ReflectionProbeComponent, targetTexture: Texture | null, capture?: GPUFramebuffer): GPUFramebuffer[] {
    const resolution = Math.min(2048, Math.max(16, targetTexture?.width ?? probe.resolution));
    const format = captureFormat(reflectionProbeTextureType(probe));
    const srgb = targetTexture ? targetTexture.useSRGBBuffer : format === RenderTextureFormat.RGBA32;
    const readWrite = srgb ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear;
    const { useMipChain } = this;
    const filterMips = !targetTexture || targetTexture.mipmapCount > 1;
    const mipCount = useMipChain && filterMips ? Math.floor(Math.log2(resolution)) + 1 : 1;
    const filter = mipCount > 1 ? FilterMode.Trilinear : FilterMode.Bilinear;
    const targets = [
      capture ?? this.renderer.getTemporaryRT('Reflection capture', resolution, resolution, 0, filter, format, readWrite, 1, TextureDimension.Cube, mipCount),
    ];

    if (!filterMips) {
      return targets;
    }

    if (useMipChain) {
      targets.push(this.renderer.getTemporaryRT('Reflection blur', resolution, resolution, 0, filter, format, readWrite, 1, TextureDimension.Cube, mipCount));
    } else {
      // Without both mip rendering and explicit LOD sampling, each level uses a separate cubemap.
      for (let size = resolution >> 1; size > 0; size >>= 1) {
        targets.push(this.renderer.getTemporaryRT('Reflection blur', size, size, 0, FilterMode.Bilinear, format, readWrite, 1, TextureDimension.Cube));
      }
    }

    return targets;
  }

  /** @internal Advance one slice. A previously published texture is only touched in the final copy. */
  update (
    probe: ReflectionProbeComponent, targets: GPUFramebuffer[], targetTexture: Texture | null,
    previous: Texture | null, slice?: ReflectionProbeSlice,
  ): Texture | null {
    const { renderer } = this;
    const previousFramebuffer = renderer.getFramebuffer();
    const viewport = renderer.getViewport();
    let result: Texture | null = null;

    // Face capture is followed by one step for mip 1 and one for all remaining mips.
    if (!slice || slice.step < slice.faceSteps) {
      const mask = slice && slice.faceSteps > 1 ? 1 << slice.step : allFaces;

      this.mode = ReflectionProbeMode.Realtime;
      this.renderFaces(probe, targets[0], mask);
    }
    if (targets.length > 1 && slice && slice.step === slice.faceSteps) {
      this.convolve(targets, 1);
    }
    if (!slice || slice.step > slice.faceSteps) {
      const source = targets[0].getColorTextures()[0];
      const reuse = previous && previous.width === source.width && previous.source.type === source.source.type;

      result = targetTexture ?? (reuse ? previous : this.createDestination(source));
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
    if (destination.mipmapCount === 1) {
      return;
    }

    // Interpolate the separate cubemaps into a 2D face before copying to the destination mip.
    const lastMip = targets.length - 1;
    const halfSize = resolution >> 1;
    const format = captureFormat(destination.source.type!);
    const intermediate = renderer.getTemporaryRT('Reflection face', halfSize, halfSize, 0, FilterMode.Bilinear, format);

    renderer.setFramebuffer(intermediate);
    for (let level = 1; level < destination.mipmapCount; level++) {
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
