import type { Texture2DArray } from '@galacean/effects';
import { getConfig, setConfig } from '@galacean/effects';

/** @internal */
export const LIGHTMAP_SETTINGS = 'lightmap_settings';

export interface LightmapSettings {
  bicubicFilter: boolean,
}

export interface Lightmap {
  lightTexture: Texture2DArray | null,
  usesSphericalHarmonics: boolean,
}

if (getConfig(LIGHTMAP_SETTINGS) === undefined) {
  setConfig<LightmapSettings>(LIGHTMAP_SETTINGS, { bicubicFilter: true });
}
