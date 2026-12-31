import type { ModelRenderSettings } from './scene';

export enum LightShadows {
  None = 0,
  Hard = 1,
  Soft = 2,
}

/** Controls how a mesh casts real-time shadows. */
export enum ShadowCastingMode {
  Off = 0,
  On = 1,
  /** Disable face culling only when rendering the shadow map. */
  TwoSided = 2,
  /** Cast shadows without drawing the mesh in the camera view. */
  ShadowsOnly = 3,
}

export enum ShadowResolution {
  Size256 = 256,
  Size512 = 512,
  Size1024 = 1024,
  Size2048 = 2048,
  Size4096 = 4096,
}

export enum SoftShadowQuality {
  UsePipelineSettings = 0,
  Low = 1,
  Medium = 2,
  High = 3,
}

export enum ShadowCascadeCount {
  One = 1,
  Two = 2,
  Three = 3,
  Four = 4,
}

export const DEFAULT_SHADOW_SETTINGS = {
  supportsMainLightShadows: true,
  mainLightShadowmapResolution: ShadowResolution.Size2048,
  shadowDistance: 50,
  shadowCascadeCount: ShadowCascadeCount.One,
  cascade2Split: 0.25,
  cascade3Split: [0.1, 0.3],
  cascade4Split: [0.067, 0.2, 0.467],
  cascadeBorder: 0.2,
  shadowDepthBias: 1,
  shadowNormalBias: 1,
  supportsSoftShadows: false,
  softShadowQuality: SoftShadowQuality.Medium,
} as const;

/**
 * 当前级数的累计分割比例，不含最远边界。
 * @hidden
 */
export function getShadowCascadeSplits (settings?: ModelRenderSettings): readonly number[] {
  const defaults = DEFAULT_SHADOW_SETTINGS;

  switch (settings?.shadowCascadeCount ?? defaults.shadowCascadeCount) {
    case ShadowCascadeCount.One:
      return [];
    case ShadowCascadeCount.Two:
      return [settings?.cascade2Split ?? defaults.cascade2Split];
    case ShadowCascadeCount.Three:
      return settings?.cascade3Split ?? defaults.cascade3Split;
    case ShadowCascadeCount.Four:
      return settings?.cascade4Split ?? defaults.cascade4Split;
  }
}

/** Realtime shadows are evaluated for the main directional light. */
export interface LightShadowOptions {
  shadows?: LightShadows,
  shadowStrength?: number,
  usePipelineSettings?: boolean,
  shadowBias?: number,
  shadowNormalBias?: number,
  shadowNearPlane?: number,
  softShadowQuality?: SoftShadowQuality,
}
