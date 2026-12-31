import { DEFAULT_SHADOW_SETTINGS, ShadowCascadeCount, ShadowResolution, SoftShadowQuality } from '@galacean/effects-plugin-model';
import type { ModelRenderSettings } from '@galacean/effects-plugin-model';
import { sameData } from '../serialization/scene-values';

export enum RenderPreset {
  PC = 'PC',
  Mobile = 'Mobile',
}

const defaults = {
  ...DEFAULT_SHADOW_SETTINGS,
  renderScale: 1,
  reflectionProbeBlending: false,
  reflectionProbeBoxProjection: false,
};

const common = {
  supportsMainLightShadows: true,
  shadowDistance: 50,
  cascade2Split: 0.25,
  cascade3Split: [0.1, 0.3],
  reflectionProbeBlending: true,
  reflectionProbeBoxProjection: true,
} as const;

const presets = {
  [RenderPreset.PC]: {
    ...common,
    renderScale: 1,
    mainLightShadowmapResolution: ShadowResolution.Size2048,
    shadowCascadeCount: ShadowCascadeCount.Four,
    cascade4Split: [0.12299999, 0.2926, 0.53599995],
    cascadeBorder: 0.107758604,
    shadowDepthBias: 0.1,
    shadowNormalBias: 0.5,
    supportsSoftShadows: true,
    softShadowQuality: SoftShadowQuality.High,
  },
  [RenderPreset.Mobile]: {
    ...common,
    renderScale: 0.8,
    mainLightShadowmapResolution: ShadowResolution.Size1024,
    shadowCascadeCount: ShadowCascadeCount.One,
    cascade4Split: [0.067, 0.2, 0.467],
    cascadeBorder: 0.2,
    shadowDepthBias: 1,
    shadowNormalBias: 1,
    supportsSoftShadows: false,
    softShadowQuality: SoftShadowQuality.Medium,
  },
} as const;

export function applyRenderPreset (preset: RenderPreset, settings?: ModelRenderSettings): ModelRenderSettings {
  return { postProcessingEnabled: false, ...settings, ...structuredClone(presets[preset]) };
}

const presetKeys = Object.keys(presets.PC) as (keyof typeof presets.PC)[];

// 以场景中实际生效的值为准，避免手动编辑和撤销后仍显示原预设。
export function getRenderPreset (settings?: ModelRenderSettings): RenderPreset | undefined {
  for (const preset of [RenderPreset.PC, RenderPreset.Mobile]) {
    if (presetKeys.every(key => sameData(settings?.[key] ?? defaults[key], presets[preset][key]))) {
      return preset;
    }
  }
}
