import type { Composition, Geometry, Material, Texture } from '@galacean/effects';
import { getConfig, getTextureSize, glContext, TextureSourceType, VertexElementType } from '@galacean/effects';
import type { LightmapBinding } from '../plugin/mesh-component';
import type { LightmapSettings } from './lightmap';
import { LIGHTMAP_SETTINGS } from './lightmap';
import { Matrix3 } from './math';

function setFlag (material: Material, name: string, enabled: boolean): void {
  if (enabled) {
    material.enableMacro(name, true);
  } else {
    material.disableMacro(name);
  }
}

function bindTexture (material: Material, name: string, texture: Texture): void {
  texture.initialize();
  material.setTexture(name, texture);
}

export function bindLightmap (
  material: Material, binding: LightmapBinding, geometry: Geometry, composition: Composition | null,
): boolean {
  const lightmapGI = binding.lightmap;
  const lightmap = lightmapGI?.lightData?.lightmap;
  const texture = lightmap?.lightTexture;
  const layersPerSlice = lightmap?.usesSphericalHarmonics ? 4 : 1;
  const slice = binding.lightmapSliceIndex;
  const firstLayer = slice * layersPerSlice;

  if (!composition || lightmapGI?.item.composition !== composition || !texture || slice < 0
    || firstLayer + layersPerSlice > texture.getLayers() || !geometry.getVertexBuffer(VertexElementType.TexCoord1)) {
    material.disableMacro('USE_LIGHTMAP');

    return false;
  }

  material.enableMacro('USE_LIGHTMAP', true);
  setFlag(material, 'USE_SH_LIGHTMAP', lightmap.usesSphericalHarmonics);
  setFlag(material, 'LIGHTMAP_BICUBIC_FILTER', lightmap.bicubicFilter ?? getConfig<LightmapSettings>(LIGHTMAP_SETTINGS).bicubicFilter);
  material.setVector4('_LightmapUvScale', binding.lightmapUvScale);
  material.setVector2('_LightmapTextureSize', getTextureSize(texture));

  if (lightmap.usesSphericalHarmonics) {
    const normalMatrix = new Matrix3().setFromMatrix4(lightmapGI.transform.getWorldMatrix()).transpose();

    material.setMatrix3('_LightmapNormalXform', normalMatrix);
    material.setFloat('_LightmapSpecularIntensity', lightmapGI.specularIntensity);
  }

  const useArray = material.engine.displayServer.renderingDevice.gpuCapability.level === 2
    && texture.source.sourceType === TextureSourceType.layers;

  setFlag(material, 'USE_LIGHTMAP_ARRAY', useArray);
  if (useArray) {
    bindTexture(material, '_LightmapTextures', texture);
    material.setFloat('_LightmapSlice', slice);
  } else {
    let manualFilter = false;

    for (let i = 0; i < layersPerSlice; i++) {
      const layer = texture.getLayerData(firstLayer + i)!;

      bindTexture(material, `_LightmapLayers[${i}]`, layer);
      if (layer.source.magFilter === glContext.NEAREST) {
        manualFilter = true;
      }
    }
    setFlag(material, 'LIGHTMAP_MANUAL_FILTER', manualFilter);
  }

  return true;
}
