import type { CullingResults, Renderer, RendererList, RenderingData } from '@galacean/effects';
import { ClearFlag, ContextItem, DrawPass, FilterMode, math, RenderPass, RenderPassEvent, RenderTextureFormat } from '@galacean/effects';
import type { MainLightShadow } from './shadow-culling';
import { DEFAULT_SHADOW_SETTINGS, LightShadows, SoftShadowQuality } from './shadow-options';

// _ShadowBias.z 使用着色器的光源类型编号。
const directionalLightType = 1;

// 继承管线质量时偏移半径保持 2.5，单灯指定质量时按对应的滤波半径缩放。
const softShadowBiasRadius = {
  [SoftShadowQuality.UsePipelineSettings]: 2.5,
  [SoftShadowQuality.Low]: 1.5,
  [SoftShadowQuality.Medium]: 2.5,
  [SoftShadowQuality.High]: 3.5,
};

/** @internal */
export class ShadowData extends ContextItem {
  mainLightShadow?: MainLightShadow;

  override reset (): void {
    this.mainLightShadow = undefined;
  }
}

/** @internal */
export class MainLightShadowCasterPass extends RenderPass {
  private depthBias: number;
  private normalBias: number;
  private readonly bias = new math.Vector4();
  private readonly params = new math.Vector4();
  private readonly shadowmapSize = new math.Vector4();
  private readonly cascadeRadii = new math.Vector4();
  private readonly shadowMatrices: math.Matrix4[] = [];

  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'MainLightShadowCasterPass';
    this.renderPassEvent = RenderPassEvent.BeforeRenderingShadows;
    this.clearFlag = ClearFlag.Depth;
  }

  setup (cullingResults: CullingResults, shadow: MainLightShadow): boolean {
    const { settings, light, lightIndex, distance, atlasWidth, atlasHeight } = shadow;

    if (!cullingResults.getShadowCasterBounds(lightIndex)) {
      return false;
    }

    const defaults = DEFAULT_SHADOW_SETTINGS;
    const soft = light.shadows === LightShadows.Soft && (settings?.supportsSoftShadows ?? defaults.supportsSoftShadows);
    const quality = light.softShadowQuality === SoftShadowQuality.UsePipelineSettings
      ? settings?.softShadowQuality ?? defaults.softShadowQuality : light.softShadowQuality;
    const depthBias = light.usePipelineSettings ? settings?.shadowDepthBias ?? defaults.shadowDepthBias : light.shadowBias;
    const normalBias = light.usePipelineSettings ? settings?.shadowNormalBias ?? defaults.shadowNormalBias : light.shadowNormalBias;
    const biasScale = soft ? softShadowBiasRadius[light.softShadowQuality] : 1;
    const border = settings?.cascadeBorder ?? defaults.cascadeBorder;
    const distanceSqr = distance * distance;
    const fadeStartSqr = border < 0.0001 ? distanceSqr : distanceSqr * (1 - border) * (1 - border);
    const fadeScale = fadeStartSqr === distanceSqr ? 1000 : 1 / (distanceSqr - fadeStartSqr);

    this.depthBias = -depthBias * biasScale;
    this.normalBias = -normalBias * biasScale;
    this.params.set(Math.min(light.shadowStrength, 1), soft ? quality : 0, fadeScale, -fadeStartSqr * fadeScale);
    this.shadowmapSize.set(1 / atlasWidth, 1 / atlasHeight, atlasWidth, atlasHeight);

    return true;
  }

  override onCameraSetup (renderer: Renderer): void {
    this.configureTarget(renderer.getTemporaryRT(
      '_MainLightShadowmapTexture', this.shadowmapSize.z, this.shadowmapSize.w, 16, FilterMode.Point, RenderTextureFormat.Depth,
    ));
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const { slices, lightIndex, direction } = data.frameData.get(ShadowData).mainLightShadow!;
    const cascaded = slices.length > 1;
    const shadowRendererLists: RendererList[] = [];

    for (let splitIndex = 0; splitIndex < slices.length; splitIndex++) {
      shadowRendererLists.push(renderer.createShadowRendererList({ cullingResults: data.cullResults!, lightIndex, splitIndex }));
    }

    const previousDepthBias = renderer.getGlobalDepthBias();

    data.drawPass = DrawPass.Depth;
    renderer.setGlobalVector3('_LightDirection', direction);
    renderer.setGlobalDepthBias(1, 2.5);
    renderer.setGlobalMacro('SHADOW_CASTER', true);
    for (let splitIndex = 0; splitIndex < slices.length; splitIndex++) {
      const { offsetX, offsetY, resolution, texelSize, viewProjection } = slices[splitIndex];

      renderer.setViewport(offsetX, offsetY, resolution, resolution);
      renderer.setGlobalMatrix('_MainLightViewProjection', viewProjection);
      renderer.setGlobalVector4('_ShadowBias', this.bias.set(this.depthBias * texelSize, this.normalBias * texelSize, directionalLightType, 0));
      renderer.drawRendererList(shadowRendererLists[splitIndex]);
    }
    renderer.setGlobalMacro('SHADOW_CASTER', false);
    renderer.setGlobalDepthBias(...previousDepthBias);
    data.drawPass = DrawPass.None;

    renderer.setGlobalMacro('MAIN_LIGHT_SHADOWS', !cascaded);
    renderer.setGlobalMacro('MAIN_LIGHT_SHADOWS_CASCADE', cascaded);
    // 分割球外返回索引 4，空矩阵使阴影深度为零。
    for (let i = 0; i <= 4; i++) {
      this.shadowMatrices[i] = i < slices.length ? slices[i].shadowTransform : math.Matrix4.ZERO;
    }
    renderer.setGlobalMatrixArray('_MainLightWorldToShadow', this.shadowMatrices);
    if (cascaded) {
      const radii: number[] = [];

      for (let i = 0; i < 4; i++) {
        const sphere = i < slices.length ? slices[i].splitData.cullingSphere : math.Vector4.ZERO;

        renderer.setGlobalVector4(`_CascadeShadowSplitSpheres${i}`, sphere);
        radii.push(sphere.w * sphere.w);
      }
      renderer.setGlobalVector4('_CascadeShadowSplitSphereRadii', this.cascadeRadii.setFromArray(radii));
    }
    renderer.setGlobalMacro('SHADOWS_SOFT', this.params.y > 0);
    renderer.setGlobalTexture('_MainLightShadowmapTexture', this.target!.getDepthTexture()!);
    renderer.setGlobalVector4('_MainLightShadowParams', this.params);
    renderer.setGlobalVector4('_MainLightShadowmapSize', this.shadowmapSize);
  }

  override onCameraCleanup (renderer: Renderer): void {
    renderer.releaseTemporaryRT(this.target!);
    this.target = undefined;
  }
}
