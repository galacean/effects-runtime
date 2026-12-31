import { ResourceData } from './resource-data';
import type { Matrix4, Vector3, Vector4 } from '@galacean/effects-math/es/core/index';
import { Color } from '@galacean/effects-math/es/core/color';
import type { Engine } from '../engine';
import type { Camera } from '../camera';
import type { RendererComponent } from '../components/renderer-component';
import { Material, type RenderStateOverrides } from '../material';
import { FilterMode, RenderTextureFormat, RenderTextureReadWrite } from './gpu-framebuffer';
import type { GPUFramebuffer, TextureDimension } from './gpu-framebuffer';
import { Geometry } from './geometry';
import { VertexElementType } from './vertex-element-type';
import { RenderingData } from './rendering-data';
import { cullRenderers, cullScene, type CullingParameters, type CullingResults, type CullResultsPostProcessor } from './culling';
import { CameraType } from './camera-data';
import { DrawOpaquePass } from './draw-opaque-pass';
import { DrawTransparentPass } from './draw-transparent-pass';
import { FEATHER_GROUP, FeatherOffscreenPass } from './feather-offscreen-pass';
import { BloomPass, ToneMappingPass } from './post-process-pass';
import type { RendererFeature } from './renderer-feature';
import {
  RendererListType, SortingCriteria, type RendererList, type RendererListCommand, type RendererListParams, type ShadowDrawingSettings,
} from './renderer-list';
import type { RenderPass } from './render-pass';
import { ClearFlag, RenderPassEvent, RenderPassInput } from './render-pass';
import type { ShaderLibrary, ShaderVariant } from './shader';
import type { Texture } from '../texture';
import { math } from '..';
import { glContext } from '../gl';

// Blit shader 定义
const BLIT_VERTEX_SHADER = `
precision highp float;
attribute vec2 aPos;
varying vec2 vTex;
void main(){
    gl_Position = vec4(aPos, 0.0, 1.0);
    vTex = (aPos + vec2(1.0)) / 2.0;
}`;

const BLIT_FRAGMENT_SHADER = `
precision mediump float;
varying vec2 vTex;
uniform sampler2D _MainTex;
void main(){
    gl_FragColor = texture2D(_MainTex, vTex);
}`;

function comparePriority (a: RendererComponent, b: RendererComponent): number {
  return a.priority - b.priority;
}

class DrawRenderersCommand implements RendererListCommand {
  constructor (private readonly renderers: readonly RendererComponent[]) {}

  execute (renderer: Renderer): void {
    for (const item of this.renderers) {
      item.render(renderer);
    }
  }
}

export class Renderer {
  static create (engine: Engine): Renderer {
    return new Renderer(engine);
  }

  /** Shared by successive camera views submitted to this renderer. */
  readonly renderingData = new RenderingData();

  /** Requested MSAA samples for the offscreen scene target. Use 1 to disable. */
  msaaSamples: number;

  protected currentFramebuffer: GPUFramebuffer | null = null;
  protected disposed = false;
  /** Default target for passes that do not specify their own framebuffer. */
  private cameraTarget: GPUFramebuffer | null = null;
  private postProcessCullResults?: CullResultsPostProcessor;
  private readonly drawOpaquePass: DrawOpaquePass;
  private readonly drawTransparentPass: DrawTransparentPass;
  private readonly featherOffscreenPass: FeatherOffscreenPass;
  private readonly bloomPass: BloomPass;
  private readonly toneMappingPass: ToneMappingPass;
  private readonly features: RendererFeature[] = [];
  private readonly customRenderPassQueue: RenderPass[] = [];
  private readonly drawRenderersCommands: RendererListParams[] = [];
  private readonly drawShadowCommands: ShadowDrawingSettings[] = [];
  private readonly preparedRenderers: DrawRenderersCommand[] = [];
  private readonly preparedShadows: RendererListCommand[] = [];

  private blitGeometry: Geometry | null = null;
  private blitMaterial: Material | null = null;
  private stencilMaterial: Material | null = null;

  constructor (public engine: Engine) {
    this.msaaSamples = engine.options.antialias === false ? 1 : 4;
    this.drawOpaquePass = new DrawOpaquePass(this);
    this.drawTransparentPass = new DrawTransparentPass(this);
    this.featherOffscreenPass = new FeatherOffscreenPass(this);
    this.bloomPass = new BloomPass(this, 7);
    this.toneMappingPass = new ToneMappingPass(this);
  }

  setGlobalMacro (keyword: string, value: number | boolean): void {
    const { globalMacros } = this.renderingData;

    if (value === false) {
      delete globalMacros[keyword];
    } else {
      globalMacros[keyword] = value;
    }
  }

  /** 设置后续绘制的常量偏移和斜率偏移，与材质已启用的深度偏移相加。 */
  setGlobalDepthBias (bias: number, slopeBias: number): void {
    this.engine.displayServer.renderingDevice.setGlobalDepthBias(bias, slopeBias);
  }

  getGlobalDepthBias (): [bias: number, slopeBias: number] {
    return this.engine.displayServer.renderingDevice.getGlobalDepthBias();
  }

  setGlobalFloat (name: string, value: number) {
    this.checkGlobalUniform(name);
    this.renderingData.globalUniforms.floats[name] = value;
  }

  setGlobalVector4 (name: string, value: Vector4) {
    this.checkGlobalUniform(name);
    this.renderingData.globalUniforms.vector4s[name] = value;
  }

  setGlobalInt (name: string, value: number) {
    this.checkGlobalUniform(name);
    this.renderingData.globalUniforms.ints[name] = value;
  }

  setGlobalMatrix (name: string, value: Matrix4) {
    this.checkGlobalUniform(name);
    this.renderingData.globalUniforms.matrices[name] = value;
  }

  /** @hidden */
  setGlobalMatrixArray (name: string, matrices: readonly Matrix4[]): void {
    this.checkGlobalUniform(name);
    const values = new Array<number>(matrices.length * 16);

    for (let i = 0; i < matrices.length; i++) {
      matrices[i].fill(values, i * 16);
    }
    this.renderingData.globalUniforms.matrixArrays[name] = values;
  }

  setGlobalVector3 (name: string, value: Vector3) {
    this.checkGlobalUniform(name);
    this.renderingData.globalUniforms.vector3s[name] = value;
  }

  setGlobalTexture (name: string, texture: Texture) {
    const globalUniforms = this.renderingData.globalUniforms;

    if (!globalUniforms.samplers.includes(name)) {
      globalUniforms.samplers.push(name);
    }
    globalUniforms.textures[name] = texture;
  }

  getFramebuffer (): GPUFramebuffer | null {
    return this.currentFramebuffer;
  }

  setFramebuffer (framebuffer: GPUFramebuffer | null) {
    if (framebuffer) {
      this.currentFramebuffer = framebuffer;
      this.currentFramebuffer.bind();
      this.setViewport(framebuffer.viewport[0], framebuffer.viewport[1], framebuffer.viewport[2], framebuffer.viewport[3]);
    } else {
      this.currentFramebuffer = null;
      this.engine.displayServer.renderingDevice.bindSystemFramebuffer();
      this.setViewport(0, 0, this.getWidth(), this.getHeight());
    }
  }

  setViewport (x: number, y: number, width: number, height: number) {
    this.engine.displayServer.renderingDevice.setViewport(x, y, width, height);
  }

  getViewport (): [number, number, number, number] {
    return this.engine.displayServer.renderingDevice.getViewport();
  }

  /** 清除当前渲染目标中指定的缓冲区。深度默认为 1，模板默认为 0。 */
  clear (clearFlag: ClearFlag, clearColor?: Color, depth?: number, stencil?: number): void {
    this.engine.displayServer.renderingDevice.clear(clearFlag, clearColor, depth, stencil);
  }

  getWidth (): number {
    return this.engine.displayServer.renderingDevice.getWidth();
  }

  getHeight (): number {
    return this.engine.displayServer.renderingDevice.getHeight();
  }

  /**
   *
   * @override
   * @returns
   */
  getShaderLibrary (): ShaderLibrary | null {
    return this.engine.displayServer.renderingDevice.getShaderLibrary();
  }

  get rendererFeatures (): readonly RendererFeature[] {
    return this.features;
  }

  /** Attach a feature for the lifetime of this renderer. */
  addRendererFeature (feature: RendererFeature): void {
    if (this.disposed) {
      throw new Error('Renderer is disposed.');
    }
    if (!this.features.includes(feature)) {
      feature.create(this);
      this.features.push(feature);
    }
  }

  /** Add a custom pass at its renderPassEvent insertion point. */
  enqueuePass (pass: RenderPass): void {
    this.customRenderPassQueue.push(pass);
  }

  /** @internal */
  onPreCullRenderPasses (): void {
    for (const feature of this.features) {
      if (feature.active) {
        feature.onCameraPreCull?.(this, this.renderingData);
      }
    }
  }

  /**
   * 当前相机渲染期间，各次空间剔除共用此回调。
   * @internal
   */
  setCullingPostprocessing (callback?: CullResultsPostProcessor): void {
    this.postProcessCullResults = callback;
  }

  /** @hidden */
  cull (parameters?: CullingParameters): CullingResults {
    return cullScene(this.renderingData.scene!, parameters, this.postProcessCullResults);
  }

  /**
   * 用独立的剔除平面筛选候选物体，保留输入顺序。
   * @hidden
   */
  cullRenderers<T extends RendererComponent> (renderers: readonly T[], parameters: CullingParameters): T[] {
    return cullRenderers(renderers, parameters, this.postProcessCullResults);
  }

  /** @hidden */
  onPostCullRenderPasses (): void {
    for (const feature of this.features) {
      if (feature.active) {
        feature.onCameraPostCull?.(this, this.renderingData);
      }
    }
  }

  /** Execute passes for the prepared camera view. */
  execute (): void {
    if (this.disposed) {
      return;
    }

    const data = this.renderingData;
    const cameraData = data.cameraData!;
    const resourceData = data.frameData.get(ResourceData);
    const previousTarget = this.getFramebuffer();
    const previousCameraTarget = this.cameraTarget;
    const previousViewport = this.getViewport();
    const previousDepthBias = this.getGlobalDepthBias();

    this.customRenderPassQueue.length = 0;
    this.setGlobalMacro('OUTPUT_LINEAR_SPACE', cameraData.cameraType === CameraType.Reflection || !!cameraData.postProcessEnabled);
    this.setupCameraProperties(cameraData.camera);

    if (data.cullResults!.groups.has(FEATHER_GROUP)) {
      this.enqueuePass(this.featherOffscreenPass);
    }

    for (const feature of this.features) {
      if (feature.active) {
        feature.addRenderPasses(this, data);
      }
    }

    this.customRenderPassQueue.sort((a, b) => a.renderPassEvent - b.renderPassEvent);
    this.getShaderLibrary()?.compileAllShaders();
    let passInputs = RenderPassInput.None;

    for (const pass of this.customRenderPassQueue) {
      passInputs |= pass.input;
    }
    const outputTarget = cameraData.targetTexture ?? null;
    const requiresDepthTexture = (passInputs & RenderPassInput.Depth) !== 0;
    let sceneTarget: GPUFramebuffer | undefined;

    if (cameraData.postProcessEnabled || (requiresDepthTexture && !outputTarget?.getDepthTexture())) {
      const width = outputTarget?.viewport[2] ?? this.getWidth();
      const height = outputTarget?.viewport[3] ?? this.getHeight();
      const format = cameraData.postProcessEnabled || outputTarget?.getColorTextures()[0].source.type === glContext.HALF_FLOAT
        ? RenderTextureFormat.RGBAHalf : RenderTextureFormat.RGBA32;

      sceneTarget = this.getTemporaryRT(
        '_CameraColor', width, height, 24, FilterMode.Bilinear, format, RenderTextureReadWrite.Linear, this.msaaSamples,
      );
      resourceData.cameraColor = sceneTarget.getColorTextures()[0];
    }

    this.cameraTarget = sceneTarget ?? outputTarget;
    resourceData.cameraDepth = this.cameraTarget?.getDepthTexture();
    this.setFramebuffer(this.cameraTarget);
    // 合成共用输出颜色，临时目标和指定背景色的相机需要清除颜色。
    this.drawOpaquePass.configureClear(sceneTarget || cameraData.clearColor ? ClearFlag.All : ClearFlag.DepthStencil, cameraData.clearColor ?? Color.CLEAR);

    for (const pass of this.customRenderPassQueue) {
      pass.onCameraSetup(this, data);
    }
    this.drawOpaquePass.onCameraSetup(this, data);
    this.drawTransparentPass.onCameraSetup(this, data);
    if (cameraData.postProcessEnabled) {
      this.bloomPass.onCameraSetup(this, data);
      this.toneMappingPass.onCameraSetup(this, data);
    }

    this.executeCustomPasses(RenderPassEvent.BeforeRendering, RenderPassEvent.AfterRenderingOpaques);
    this.executeRenderPass(this.drawOpaquePass);
    this.executeCustomPasses(RenderPassEvent.AfterRenderingOpaques, RenderPassEvent.AfterRenderingTransparents);
    this.executeRenderPass(this.drawTransparentPass);
    this.executeCustomPasses(RenderPassEvent.AfterRenderingTransparents, RenderPassEvent.BeforeRenderingPostProcessing);

    if (sceneTarget) {
      this.resolveSceneTarget(sceneTarget);
    } else if (resourceData.cameraDepth) {
      outputTarget!.resolve(glContext.DEPTH_BUFFER_BIT);
    }

    this.executeCustomPasses(RenderPassEvent.BeforeRenderingPostProcessing, RenderPassEvent.AfterRenderingPostProcessing);

    if (cameraData.postProcessEnabled) {
      this.executeRenderPass(this.bloomPass);
      this.executeRenderPass(this.toneMappingPass);
      this.setGlobalMacro('OUTPUT_LINEAR_SPACE', false);
    } else if (sceneTarget) {
      this.blit(resourceData.cameraColor!, outputTarget);
    }

    this.cameraTarget = outputTarget;
    this.executeCustomPasses(RenderPassEvent.AfterRenderingPostProcessing);

    for (const pass of this.customRenderPassQueue) {
      pass.onCameraCleanup(this, data);
    }

    this.drawOpaquePass.onCameraCleanup(this, data);
    this.drawTransparentPass.onCameraCleanup(this, data);

    if (cameraData.postProcessEnabled) {
      this.bloomPass.onCameraCleanup(this, data);
      this.toneMappingPass.onCameraCleanup(this);
    }

    this.customRenderPassQueue.length = 0;

    if (sceneTarget) {
      this.releaseTemporaryRT(sceneTarget);
    }

    this.cameraTarget = previousCameraTarget;
    this.setFramebuffer(previousTarget);
    this.setViewport(...previousViewport);
    this.setGlobalDepthBias(...previousDepthBias);
    this.clearRendererLists();
    this.postProcessCullResults = undefined;
  }

  /** Executes custom passes from startEvent up to, but excluding, endEvent. */
  private executeCustomPasses (startEvent: RenderPassEvent, endEvent: RenderPassEvent = Infinity): void {
    for (const pass of this.customRenderPassQueue) {
      if (pass.renderPassEvent >= startEvent && pass.renderPassEvent < endEvent) {
        this.executeRenderPass(pass);
      }
    }
  }

  /** Resolve after all scene geometry, before any post-processing texture reads. */
  private resolveSceneTarget (target: GPUFramebuffer): void {
    target.resolve(glContext.COLOR_BUFFER_BIT | glContext.DEPTH_BUFFER_BIT);
  }

  /** Initialize the camera uniforms used by subsequent draw commands. */
  setupCameraProperties (camera: Camera): void {
    this.setGlobalMatrix('effects_MatrixInvV', camera.getInverseViewMatrix());
    this.setGlobalMatrix('effects_MatrixV', camera.getViewMatrix());
    this.setGlobalMatrix('effects_MatrixVP', camera.getViewProjectionMatrix());
    this.setGlobalMatrix('_MatrixP', camera.getProjectionMatrix());
    this.setGlobalVector3('effects_WorldSpaceCameraPos', camera.position);
  }

  executeRenderPass (pass: RenderPass): void {
    const target = pass.target === undefined ? this.cameraTarget : pass.target;

    if (target !== this.currentFramebuffer) {
      this.setFramebuffer(target);
    }
    if (pass.clearFlag !== ClearFlag.None) {
      this.clear(pass.clearFlag, pass.clearColor);
    }
    pass.execute(this, this.renderingData);
  }

  /** 记录剔除结果和绘制设置，首次绘制时选择分组并排序。 */
  createRendererList (params: RendererListParams): RendererList {
    const index = this.drawRenderersCommands.length;

    this.drawRenderersCommands.push(params);

    return { index, type: RendererListType.Renderers };
  }

  createShadowRendererList (settings: ShadowDrawingSettings): RendererList {
    const index = this.drawShadowCommands.length;

    this.drawShadowCommands.push(settings);

    return { index, type: RendererListType.Shadows };
  }

  /** 首次绘制时准备命令，重复绘制时仍使用当前的渲染状态。 */
  drawRendererList (list: RendererList): void {
    const { type, index } = list;

    switch (type) {
      case RendererListType.Renderers:
        return this.prepareDrawRenderersCommand(index).execute(this);
      case RendererListType.Shadows:
        return this.prepareDrawShadowsCommand(index).execute(this);
    }
  }

  private prepareDrawRenderersCommand (index: number): DrawRenderersCommand {
    const { cullingResults, group, sortingCriteria } = this.drawRenderersCommands[index];
    const renderers = group === undefined ? cullingResults.visibleRenderers : cullingResults.groups.get(group) ?? [];

    return this.preparedRenderers[index] ??= new DrawRenderersCommand(
      (sortingCriteria & SortingCriteria.RendererPriority) !== 0 ? renderers.slice().sort(comparePriority) : renderers,
    );
  }

  private prepareDrawShadowsCommand (index: number): RendererListCommand {
    const { cullingResults, lightIndex, splitIndex } = this.drawShadowCommands[index];

    return this.preparedShadows[index] ??= cullingResults.prepareDrawShadowsCommand(lightIndex, splitIndex);
  }

  clearRendererLists (): void {
    this.drawRenderersCommands.length = 0;
    this.drawShadowCommands.length = 0;
    this.preparedRenderers.length = 0;
    this.preparedShadows.length = 0;
  }

  drawGeometry (geometry: Geometry, matrix: Matrix4, material: Material, subMeshIndex = 0, stateOverrides?: RenderStateOverrides) {
    if (!geometry || !material) {
      return;
    }

    geometry.initialize();
    geometry.flush();
    material.setMatrix('effects_ObjectToWorld', matrix);

    let variant: ShaderVariant | null;

    try {
      variant = material.use(this, stateOverrides);
    } catch (e) {
      console.error(e);
      this.engine.renderErrors.add(e as Error);

      return;
    }
    if (variant === null) {
      return;
    }

    const indexBuffer = geometry.getIndexBuffer();
    let offset = geometry.getDrawStart();
    let count = geometry.getDrawCount();
    const subMeshes = geometry.subMeshes;

    if (subMeshes.length > 0) {
      const subMesh = subMeshes[subMeshIndex];

      offset = subMesh.offset;
      count = indexBuffer ? subMesh.indexCount ?? 0 : subMesh.vertexCount;
    }
    if (count <= 0) {
      return;
    }

    geometry.bind(variant);
    const instanceCount = geometry.instanceCount || undefined;

    if (indexBuffer) {
      this.engine.displayServer.renderingDevice.drawElementsType(geometry.mode, offset, count, instanceCount);
    } else {
      this.engine.displayServer.renderingDevice.drawArraysType(geometry.mode, offset, count, instanceCount);
    }
  }

  drawGeometryInstanced (geometry: Geometry, material: Material, instanceCount: number, subMeshIndex = 0): void {
    if (!geometry || !material || instanceCount <= 0) {
      return;
    }
    const previousInstanceCount = geometry.instanceCount;

    try {
      geometry.instanceCount = instanceCount;
      this.drawGeometry(geometry, math.Matrix4.IDENTITY, material, subMeshIndex);
    } finally {
      geometry.instanceCount = previousInstanceCount;
    }
  }

  getTemporaryRT (
    name: string,
    width: number,
    height: number,
    depthBuffer: number,
    filter: FilterMode,
    format: RenderTextureFormat,
    readWrite?: RenderTextureReadWrite,
    samples?: number,
    dimension?: TextureDimension,
    mipCount?: number,
    anisotropic?: number,
  ): GPUFramebuffer {
    return this.engine.renderingServer.renderTargetPool.get(
      name, width, height, depthBuffer, filter, format, readWrite, samples, dimension, mipCount, anisotropic,
    );
  }

  releaseTemporaryRT (rt: GPUFramebuffer): void {
    this.engine.renderingServer.renderTargetPool.release(rt);
  }

  /** Copy a framebuffer's color to a texture or a cubemap face without changing the render target. */
  copyTexture (source: GPUFramebuffer | null, destination: Texture, cubeFace?: number, mipLevel?: number): void {
    source?.resolve(glContext.COLOR_BUFFER_BIT);
    this.engine.displayServer.renderingDevice.copyTexture(source, destination.getGPUTexture(), cubeFace, mipLevel);
  }

  /**
   * 更新当前视口内的 stencil，不写入颜色和深度。
   * @internal
   */
  drawStencilInViewport (
    readMask: number, reference: number, comparison: number, pass: number,
    fail: number = glContext.KEEP, writeMask = 0xFF,
  ): void {
    if (!this.stencilMaterial) {
      this.stencilMaterial = Material.create(this.engine, {
        shader: {
          vertex: BLIT_VERTEX_SHADER,
          fragment: 'precision mediump float; void main() { gl_FragColor = vec4(0.0); }',
        },
      });
      this.stencilMaterial.blending = false;
      this.stencilMaterial.depthTest = false;
      this.stencilMaterial.depthMask = false;
      this.stencilMaterial.colorMask = false;
      this.stencilMaterial.culling = false;
      this.stencilMaterial.stencilTest = true;
    }
    const material = this.stencilMaterial;

    material.stencilReadMask = [readMask, readMask];
    material.stencilWriteMask = [writeMask, writeMask];
    material.stencilRef = [reference, reference];
    material.stencilFunc = [comparison, comparison];
    material.stencilOpZPass = [pass, pass];
    material.stencilOpFail = [fail, fail];
    this.drawFullscreen(material);
  }

  /** Draw a material into the current render target using the shared fullscreen quad. */
  drawFullscreen (material: Material): void {
    this.drawGeometry(this.getFullscreenGeometry(), math.Matrix4.IDENTITY, material);
  }

  /**
   * 将源纹理复制到目标 GPUFramebuffer，可使用自定义材质进行处理
   * 结束后恢复原 framebuffer 和视口。
   * @param source - 源纹理
   * @param destination - 目标 GPUFramebuffer，如果为 null 则渲染到屏幕
   * @param material - 可选的自定义材质，不传则使用默认复制材质
   */
  blit (source: Texture, destination: GPUFramebuffer | null, material?: Material): void {
    // 懒加载创建默认 blit material
    if (!this.blitMaterial) {
      this.blitMaterial = Material.create(this.engine, {
        shader: {
          vertex: BLIT_VERTEX_SHADER,
          fragment: BLIT_FRAGMENT_SHADER,
        },
      });
      this.blitMaterial.blending = false;
      this.blitMaterial.depthTest = false;
      this.blitMaterial.culling = false;
    }

    const blitMat = material || this.blitMaterial;

    // 设置源纹理
    blitMat.setTexture('_MainTex', source);

    // 保存当前 framebuffer 和视口
    const prevFramebuffer = this.currentFramebuffer;
    const prevViewport = this.getViewport();

    this.setFramebuffer(destination);

    this.drawFullscreen(blitMat);

    this.setFramebuffer(prevFramebuffer);
    this.setViewport(...prevViewport);
  }

  dispose (): void {
    if (this.disposed) {
      return;
    }

    this.clearRendererLists();
    this.renderingData.clear();
    this.drawOpaquePass.dispose();
    this.drawTransparentPass.dispose();
    this.featherOffscreenPass.dispose();
    this.bloomPass.dispose();
    this.toneMappingPass.dispose();
    for (const feature of this.features) {
      feature.dispose();
    }
    this.features.length = 0;
    this.customRenderPassQueue.length = 0;
    this.blitGeometry?.dispose();
    this.blitGeometry = null;
    this.blitMaterial?.dispose();
    this.blitMaterial = null;
    this.stencilMaterial?.dispose();
    this.stencilMaterial = null;

    this.disposed = true;
  }

  private getFullscreenGeometry (): Geometry {
    // 懒加载创建 blit geometry
    if (!this.blitGeometry) {
      this.blitGeometry = Geometry.create(this.engine, {
        mode: glContext.TRIANGLE_STRIP,
        attributes: {
          [VertexElementType.Position]: {
            type: glContext.FLOAT,
            size: 2,
            data: new Float32Array([-1, 1, -1, -1, 1, 1, 1, -1]),
          },
        },
        drawCount: 4,
      });
    }

    return this.blitGeometry;
  }

  private checkGlobalUniform (name: string) {
    const globalUniforms = this.renderingData.globalUniforms;

    if (!globalUniforms.uniforms.includes(name)) {
      globalUniforms.uniforms.push(name);
    }
  }
}
