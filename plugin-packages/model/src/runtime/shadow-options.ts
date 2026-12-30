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

/** Realtime shadows are evaluated for the main directional light. */
export interface LightShadowOptions {
  shadows?: LightShadows,
  shadowResolution?: ShadowResolution,
  shadowStrength?: number,
  shadowBias?: number,
  shadowNormalBias?: number,
  shadowDistance?: number,
}
