import type { Texture2DArraySourceOptions, spec } from '@galacean/effects';
import { Asset, effectsClass, math, Texture, TextureSourceType } from '@galacean/effects';
import type { Lightmap } from './lightmap';

// TODO: 将 LightmapGIData 的序列化结构移入 spec，供运行时和编辑器共用。
interface LightmapGIDataDefinition {
  id: string,
  name?: string,
  dataType: spec.DataType | 'LightmapGIData',
  lightmapTextures?: (spec.DataPath | null)[],
  usesSphericalHarmonics?: boolean,
  bicubicFilter?: boolean,
  userData?: LightmapUserData[],
}

// TODO: 将光照贴图的网格绑定数据 LightmapUserData 移入 spec。
export interface LightmapUserData {
  /** 相对于 LightmapGI 所在元素的路径。 */
  path: string,
  uvScale: math.Vector4Like,
  sliceIndex: number,
}

interface LightmapUser {
  path: string,
  uvScale: math.Vector4,
  sliceIndex: number,
}

@effectsClass('LightmapGIData')
export class LightmapGIData extends Asset {
  readonly lightmap: Lightmap = {
    lightTexture: null,
    usesSphericalHarmonics: false,
  };
  private readonly users: LightmapUser[] = [];
  private storageLightTextures: (Texture | null)[] = [];
  private ownsCombinedLightTexture = false;

  get lightmapTextures () {
    return this.getLightmapTextures();
  }

  set lightmapTextures (textures: (Texture | null)[]) {
    this.setLightmapTextures(textures);
  }

  get usesSphericalHarmonics () {
    return this.isUsingSphericalHarmonics();
  }

  set usesSphericalHarmonics (enable: boolean) {
    this.setUsesSphericalHarmonics(enable);
  }

  get userData () {
    return this.getUserData();
  }

  set userData (data: LightmapUserData[]) {
    this.setUserData(data);
  }

  addUser (path: string, uvScale: math.Vector4Like, sliceIndex: number): void {
    this.users.push({ path, uvScale: new math.Vector4().copyFrom(uvScale), sliceIndex });
  }

  getUserCount (): number {
    return this.users.length;
  }

  getUserPath (userIdx: number): string {
    return this.users[userIdx]?.path ?? '';
  }

  /** xy 为光照贴图的 UV 偏移，zw 为缩放。 */
  getUserLightmapUvScale (user: number, out = new math.Vector4()): math.Vector4 {
    return out.copyFrom(this.users[user]?.uvScale ?? math.Vector4.ZERO);
  }

  getUserLightmapSliceIndex (user: number): number {
    return this.users[user]?.sliceIndex ?? -1;
  }

  clearUsers (): void {
    this.users.length = 0;
  }

  setUserData (data: LightmapUserData[]): void {
    this.clearUsers();
    for (const user of data) {
      this.addUser(user.path, user.uvScale, user.sliceIndex);
    }
  }

  getUserData (): LightmapUserData[] {
    const data: LightmapUserData[] = [];

    for (const { path, uvScale, sliceIndex } of this.users) {
      data.push({ path, uvScale: uvScale.clone(), sliceIndex });
    }

    return data;
  }

  setLightmapTextures (textures: (Texture | null)[]): void {
    this.storageLightTextures = textures.slice();
    let texture = textures[0] ?? null;

    if (textures.length > 1) {
      const first = texture?.source;

      if (first?.sourceType !== TextureSourceType.layers) {
        return;
      }
      const layers: Texture2DArraySourceOptions['layers'] = [];

      for (const level of first.layers) {
        layers.push(level.slice());
      }
      for (let i = 1; i < textures.length; i++) {
        const source = textures[i]?.source;

        if (source?.sourceType !== TextureSourceType.layers) {
          return;
        }
        for (let level = 0; level < layers.length; level++) {
          layers[level].push(...source.layers[level]);
        }
      }
      texture = new Texture(this.engine, { ...first, layers });
    }
    const previousOwnedTexture = this.ownsCombinedLightTexture ? this.lightmap.lightTexture : null;

    this.lightmap.lightTexture = texture;
    this.ownsCombinedLightTexture = textures.length > 1;
    if (previousOwnedTexture && previousOwnedTexture !== texture) {
      previousOwnedTexture.dispose();
    }
  }

  getLightmapTextures (): (Texture | null)[] {
    return this.storageLightTextures.slice();
  }

  setUsesSphericalHarmonics (enable: boolean): void {
    this.lightmap.usesSphericalHarmonics = enable;
  }

  isUsingSphericalHarmonics (): boolean {
    return this.lightmap.usesSphericalHarmonics;
  }

  override fromData (data: LightmapGIDataDefinition): void {
    const textures: (Texture | null)[] = [];

    for (const path of data.lightmapTextures ?? []) {
      const texture = path && this.findObject(path, Texture);

      textures.push(texture ?? null);
    }
    this.setLightmapTextures(textures);
    this.setUsesSphericalHarmonics(data.usesSphericalHarmonics ?? false);
    this.lightmap.bicubicFilter = data.bicubicFilter;
    this.setUserData(data.userData ?? []);
  }

  override dispose (): void {
    this.setLightmapTextures([]);
    super.dispose();
  }
}
