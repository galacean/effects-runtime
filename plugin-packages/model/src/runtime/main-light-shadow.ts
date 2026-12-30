import type { CullingResults, Renderer, RenderingData } from '@galacean/effects';
import { ClearFlag, ContextItem, DrawPass, FilterMode, math, RenderPass, RenderPassEvent, RenderTextureFormat } from '@galacean/effects';
import type { ShadowSliceData } from './shadow-culling';
import { LightShadows } from './shadow-options';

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
  private resolution: number;

  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'MainLightShadowCasterPass';
    this.renderPassEvent = RenderPassEvent.BeforeRenderingShadows;
    this.clearFlag = ClearFlag.Depth;
  }

  setup (cullingResults: CullingResults, slice: ShadowSliceData): boolean {
    const { light, lightIndex, direction, distance, resolution, texelSize, viewProjection } = slice;

    if (!cullingResults.getShadowCasterBounds(lightIndex)) {
      return false;
    }

    const biasScale = -texelSize * (light.shadows === LightShadows.Soft ? 1.5 : 1);
    const fadeStart = distance * 0.9;
    const fadeScale = 1 / (distance * distance - fadeStart * fadeStart);

    this.resolution = resolution;
    this.viewProjection = viewProjection;
    this.direction.copyFrom(direction);
    this.bias.set(light.shadowBias * biasScale, light.shadowNormalBias * biasScale, 0);
    this.params.set(Math.min(light.shadowStrength, 1), 1 / resolution, fadeScale, -fadeStart * fadeStart * fadeScale);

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
    renderer.setGlobalMacro('SHADOWS_SOFT', slice.light.shadows === LightShadows.Soft);
    renderer.setGlobalTexture('_MainLightShadowmapTexture', this.target!.getDepthTexture()!);
    renderer.setGlobalVector4('_MainLightShadowParams', this.params);
  }

  override onCameraCleanup (renderer: Renderer): void {
    renderer.releaseTemporaryRT(this.target!);
    this.target = undefined;
  }
}
