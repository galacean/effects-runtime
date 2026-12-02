import { deserializeMipmapTexture, loadBinary, spec } from '@galacean/effects';
import type { TextureCubeJSONOptions } from '@galacean/effects';
import type { ModelSkyboxComponentData } from '@galacean/effects-plugin-model';
import environment from '../../../examples/assets/skybox/kloofendal-environment.json';

const texture = environment.textures[0] as TextureCubeJSONOptions;
const bin: spec.BinaryFile = {
  ...environment.bins[0], dataType: spec.DataType.BinaryAsset,
  url: new URL('../../../examples/assets/skybox/kloofendal-environment.bin', import.meta.url).href,
};

export const defaultSkyboxOptions: Omit<ModelSkyboxComponentData, 'id' | 'item' | 'dataType'> = {
  renderable: true, intensity: 1, reflectionsIntensity: 1,
  environmentTexture: { id: texture.id! }, backgroundIntensity: 1,
};

/** Store the environment as ordinary scene resources so saving and reloading retain it. */
export function addDefaultSkyboxResources (scene: spec.JSONScene): void {
  const bins = scene.bins ??= [];
  let binIndex = bins.findIndex(existing => existing.id === bin.id);

  if (binIndex < 0) {
    binIndex = bins.length;
    bins.push(bin);
  }
  const textures = scene.textures ??= [];

  if (!textures.some(existing => existing.id === texture.id)) {
    textures.push({
      ...texture,
      mipmaps: texture.mipmaps.map(mip => mip.map(([, range]): spec.BinaryPointer => [
        spec.ValueType.BINARY, [binIndex, range[1], range[2]],
      ]) as spec.SerializedTextureCubeMipmap),
    });
  }
}

let pendingResources: ReturnType<typeof loadResources> | undefined;

export function loadDefaultSkyboxResources (): ReturnType<typeof loadResources> {
  return pendingResources ??= loadResources().catch(error => {
    pendingResources = undefined;

    throw error;
  });
}

async function loadResources () {
  const data = await loadBinary(bin.url);

  return [await deserializeMipmapTexture(texture, [data], {}, [bin])];
}
