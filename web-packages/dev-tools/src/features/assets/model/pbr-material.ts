import { math, spec } from '@galacean/effects';

const textureMacros = [
  ['_BaseColorSampler', 'HAS_BASE_COLOR_MAP', 'HAS_BASECOLOR_UV_TRANSFORM'],
  ['_MetallicRoughnessSampler', 'HAS_METALLIC_ROUGHNESS_MAP', 'HAS_METALLICROUGHNESS_UV_TRANSFORM'],
  ['_NormalSampler', 'HAS_NORMAL_MAP', 'HAS_NORMAL_UV_TRANSFORM'],
  ['_OcclusionSampler', 'HAS_OCCLUSION_MAP', 'HAS_OCCLUSION_UV_TRANSFORM'],
  ['_EmissiveSampler', 'HAS_EMISSIVE_MAP', 'HAS_EMISSIVE_UV_TRANSFORM'],
] as const;

export function updatePBRMaterialMacros (data: spec.MaterialData, usePBR = true): void {
  const { floats, colors, textures, stringTags } = data;
  const emissive = colors._EmissiveFactor ?? math.Color.BLACK;
  const luminance = new math.Color(emissive.r, emissive.g, emissive.b, emissive.a).luminance();
  const alphaClip = floats.AlphaClip === 1;
  const features: Record<string, boolean> = {
    MATERIAL_METALLICROUGHNESS: true,
    ALPHAMODE_MASK: alphaClip,
    ALPHAMODE_OPAQUE: !alphaClip && (stringTags.RenderType as spec.RenderType ?? spec.RenderType.Opaque) === spec.RenderType.Opaque,
    DOUBLE_SIDED: (stringTags.RenderFace as spec.RenderFace) === spec.RenderFace.Both,
    USE_SPECULAR_AA: floats._SpecularAA === 1,
    HAS_EMISSIVE: !textures._EmissiveSampler?.texture && luminance * (floats._EmissiveIntensity ?? 1) > 0,
  };

  for (const [sampler, map, transform] of textureMacros) {
    features[map] = !!textures[sampler]?.texture;
    features[transform] = features[map];
  }
  const otherMacros = (data.macros ?? []).filter(name => !Object.hasOwn(features, name));

  data.macros = usePBR ? [...otherMacros, ...Object.keys(features).filter(name => features[name])] : otherMacros;
}
