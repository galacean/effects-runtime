export enum LightShadows {
  None = 0,
  Hard = 1,
  Soft = 2,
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

export const DEFAULT_SHADOW_SETTINGS = {
  supportsMainLightShadows: true,
  mainLightShadowmapResolution: ShadowResolution.Size2048,
  shadowDistance: 50,
  cascadeBorder: 0.2,
  shadowDepthBias: 1,
  shadowNormalBias: 1,
  supportsSoftShadows: false,
  softShadowQuality: SoftShadowQuality.Medium,
} as const;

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
