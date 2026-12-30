import type { math, spec } from '@galacean/effects';

export const REFLECTION_PROBE_COMPONENT = 'ReflectionProbeComponent' as spec.DataType;

export enum ReflectionProbeUsage {
  Off = 0,
  BlendProbes = 1,
}

export enum ReflectionProbeMode {
  Baked = 0,
  Realtime = 1,
  Custom = 2,
}

export enum ReflectionProbeRefreshMode {
  OnAwake = 0,
  EveryFrame = 1,
  ViaScripting = 2,
}

export enum ReflectionProbeTimeSlicingMode {
  AllFacesAtOnce = 0,
  IndividualFaces = 1,
  NoTimeSlicing = 2,
}

export enum ReflectionProbeClearFlags {
  Skybox = 1,
  SolidColor = 2,
}

export enum ReflectionProbeResolution {
  Size16 = 16,
  Size32 = 32,
  Size64 = 64,
  Size128 = 128,
  Size256 = 256,
  Size512 = 512,
  Size1024 = 1024,
}

export interface ReflectionProbeOptions {
  mode: ReflectionProbeMode,
  size: math.Vector3Like,
  center: math.Vector3Like,
  intensity: number,
  importance: number,
  blendDistance: number,
  boxProjection: boolean,
  bakedTexture: spec.DataPath | null,
  customBakedTexture: spec.DataPath | null,
  resolution: ReflectionProbeResolution,
  hdr: boolean,
  renderDynamicObjects: boolean,
  nearClipPlane: number,
  farClipPlane: number,
  clearFlags: ReflectionProbeClearFlags,
  backgroundColor: spec.ColorData,
  refreshMode: ReflectionProbeRefreshMode,
  timeSlicingMode: ReflectionProbeTimeSlicingMode,
}

export interface ReflectionProbeComponentData extends spec.ComponentData, ReflectionProbeOptions {}
