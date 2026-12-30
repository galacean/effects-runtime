import type { CullingResults, Renderer, RenderingData } from '@galacean/effects';
import { ClearFlag, ContextItem, DrawPass, FilterMode, math, RenderPass, RenderPassEvent, RenderTextureFormat } from '@galacean/effects';
import type { ShadowSliceData } from './shadow-culling';
import { DEFAULT_SHADOW_SETTINGS, LightShadows, SoftShadowQuality } from './shadow-options';

// 继承管线质量时偏移半径保持 2.5，单灯指定质量时按对应的滤波半径缩放。
const softShadowBiasRadius = {
  [SoftShadowQuality.UsePipelineSettings]: 2.5,
  [SoftShadowQuality.Low]: 1.5,
  [SoftShadowQuality.Medium]: 2.5,
  [SoftShadowQuality.High]: 3.5,
};

export class ShadowData extends ContextItem {
  mainLightShadowSlice?: ShadowSliceData;

  override reset (): void {
    this.mainLightShadowSlice = undefined;
  }
}

export class MainLightShadowCasterPass extends RenderPass {
  private viewProjection: math.Matrix4;
  private readonly direction = new math.Vector3();
  private readonly bias = new math.Vector3();
  private readonly params = new math.Vector4();
  private readonly shadowmapSize = new math.Vector4();
  private resolution: number;

  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'MainLightShadowCasterPass';
    this.renderPassEvent = RenderPassEvent.BeforeRenderingShadows;
    this.clearFlag = ClearFlag.Depth;
  }

  setup (cullingResults: CullingResults, slice: ShadowSliceData): boolean {
    const { settings, light, lightIndex, direction, distance, resolution, texelSize, viewProjection } = slice;

    if (!cullingResults.getShadowCasterBounds(lightIndex)) {
      return false;
    }

    const defaults = DEFAULT_SHADOW_SETTINGS;
    const soft = light.shadows === LightShadows.Soft && (settings?.supportsSoftShadows ?? defaults.supportsSoftShadows);
    const quality = light.softShadowQuality === SoftShadowQuality.UsePipelineSettings
      ? settings?.softShadowQuality ?? defaults.softShadowQuality : light.softShadowQuality;
    const depthBias = light.usePipelineSettings ? settings?.shadowDepthBias ?? defaults.shadowDepthBias : light.shadowBias;
    const normalBias = light.usePipelineSettings ? settings?.shadowNormalBias ?? defaults.shadowNormalBias : light.shadowNormalBias;
    const biasScale = -texelSize * (soft ? softShadowBiasRadius[light.softShadowQuality] : 1);
    const border = settings?.cascadeBorder ?? defaults.cascadeBorder;
    const distanceSqr = distance * distance;
    const fadeStartSqr = border < 0.0001 ? distanceSqr : distanceSqr * (1 - border) * (1 - border);
    const fadeScale = fadeStartSqr === distanceSqr ? 1000 : 1 / (distanceSqr - fadeStartSqr);

    this.resolution = resolution;
    this.viewProjection = viewProjection;
    this.direction.copyFrom(direction);
    this.bias.set(depthBias * biasScale, normalBias * biasScale, 0);
    this.params.set(Math.min(light.shadowStrength, 1), soft ? quality : 0, fadeScale, -fadeStartSqr * fadeScale);
    this.shadowmapSize.set(1 / resolution, 1 / resolution, resolution, resolution);

    return true;
  }

  override onCameraSetup (renderer: Renderer): void {
    this.configureTarget(renderer.getTemporaryRT(
      '_MainLightShadowmapTexture', this.resolution, this.resolution, 16, FilterMode.Point, RenderTextureFormat.Depth,
    ));
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const slice = data.frameData.get(ShadowData).mainLightShadowSlice!;
    const list = renderer.createShadowRendererList({
      cullingResults: data.cullResults!,
      lightIndex: slice.lightIndex,
    });
    const previousDepthBias = renderer.getGlobalDepthBias();

    data.drawPass = DrawPass.Depth;
    renderer.setGlobalMatrix('_MainLightViewProjection', this.viewProjection);
    renderer.setGlobalVector3('_ShadowLightDirection', this.direction);
    renderer.setGlobalVector3('_ShadowBias', this.bias);
    renderer.setGlobalDepthBias(1, 2.5);
    renderer.setGlobalMacro('SHADOW_CASTER', true);
    renderer.drawRendererList(list);
    renderer.setGlobalMacro('SHADOW_CASTER', false);
    renderer.setGlobalDepthBias(...previousDepthBias);
    data.drawPass = DrawPass.None;

    renderer.setGlobalMacro('MAIN_LIGHT_SHADOWS', true);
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
