#ifdef USE_LIGHTMAP
uniform vec4 _LightmapUvScale;
uniform vec2 _LightmapTextureSize;

#ifdef USE_SH_LIGHTMAP
uniform mat3 _LightmapNormalXform;
uniform float _LightmapSpecularIntensity;
#endif

#ifdef USE_LIGHTMAP_ARRAY
uniform highp sampler2DArray _LightmapTextures;
uniform float _LightmapSlice;
#define LIGHTMAP_SAMPLER highp sampler2DArray
#ifdef USE_SH_LIGHTMAP
#define READ_LIGHTMAP(UV, LAYER) sampleLightmap(_LightmapTextures, UV, 4.0 * _LightmapSlice + float(LAYER))
#else
#define READ_LIGHTMAP(UV, LAYER) sampleLightmap(_LightmapTextures, UV, _LightmapSlice)
#endif
#else
#ifdef USE_SH_LIGHTMAP
uniform highp sampler2D _LightmapLayers[4];
#else
uniform highp sampler2D _LightmapLayers[1];
#endif
#define LIGHTMAP_SAMPLER highp sampler2D
#define READ_LIGHTMAP(UV, LAYER) sampleLightmap(_LightmapLayers[LAYER], UV, 0.0)

vec4 sampleLightmapTexel(highp sampler2D tex, vec2 uv) {
    vec2 halfTexel = 0.5 / _LightmapTextureSize;
    return texture2D(tex, clamp(uv, halfTexel, 1.0 - halfTexel), -16.0);
}
#endif

vec4 sampleLightmapLayer(LIGHTMAP_SAMPLER tex, vec2 uv, float layer) {
#ifdef USE_LIGHTMAP_ARRAY
    return textureLod(tex, vec3(uv, layer), 0.0);
#elif defined(LIGHTMAP_MANUAL_FILTER)
    vec2 p = uv * _LightmapTextureSize - 0.5;
    vec2 base = (floor(p) + 0.5) / _LightmapTextureSize;
    vec2 next = base + 1.0 / _LightmapTextureSize;
    vec2 f = fract(p);
    return mix(mix(sampleLightmapTexel(tex, base), sampleLightmapTexel(tex, vec2(next.x, base.y)), f.x),
               mix(sampleLightmapTexel(tex, vec2(base.x, next.y)), sampleLightmapTexel(tex, next), f.x), f.y);
#else
    return sampleLightmapTexel(tex, uv);
#endif
}

vec4 sampleLightmap(LIGHTMAP_SAMPLER tex, vec2 uv, float layer) {
#ifdef LIGHTMAP_BICUBIC_FILTER
    vec2 pixel = uv * _LightmapTextureSize + 0.5;
    vec2 f = fract(pixel);
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
    vec2 w1 = (f * f * (3.0 * f - 6.0) + 4.0) / 6.0;
    vec2 w3 = f * f * f / 6.0;
    vec2 low = w0 + w1;
    vec2 high = 1.0 - low;
    vec2 origin = floor(pixel) - 0.5;
    vec2 p0 = (origin - 1.0 + w1 / low) / _LightmapTextureSize;
    vec2 p1 = (origin + 1.0 + w3 / high) / _LightmapTextureSize;
    return mix(mix(sampleLightmapLayer(tex, p0, layer), sampleLightmapLayer(tex, vec2(p1.x, p0.y), layer), high.x),
               mix(sampleLightmapLayer(tex, vec2(p0.x, p1.y), layer), sampleLightmapLayer(tex, p1, layer), high.x), high.y);
#else
    return sampleLightmapLayer(tex, uv, layer);
#endif
}

vec3 lightmapLight(MaterialInfo material, vec3 normal, vec3 view) {
    vec2 uv = v_UVCoord2 * _LightmapUvScale.zw + _LightmapUvScale.xy;
    vec3 l0 = READ_LIGHTMAP(uv, 0).rgb;
#ifdef USE_SH_LIGHTMAP
    vec3 ly = l0 * (READ_LIGHTMAP(uv, 1).rgb * 2.0 - 1.0);
    vec3 lz = l0 * (READ_LIGHTMAP(uv, 2).rgb * 2.0 - 1.0);
    vec3 lx = l0 * (READ_LIGHTMAP(uv, 3).rgb * 2.0 - 1.0);
    vec3 n = normalize(_LightmapNormalXform * normal);
    vec3 irradiance = l0 + 4.0 * (lx * n.x + ly * n.y + lz * n.z);
    vec3 result = irradiance * material.diffuseColor;

    if (_LightmapSpecularIntensity > 0.0) {
        const vec3 luminance = vec3(0.2126, 0.7152, 0.0722);
        vec3 l1 = vec3(dot(lx, luminance), dot(ly, luminance), dot(lz, luminance));
        float len = length(l1);
        float energy = dot(l0, luminance);
        if (len > 0.00001 && energy > 0.00001) {
            vec3 direction = normalize((l1 / len) * _LightmapNormalXform);
            AngularInfo angles = getAngularInfo(direction, normal, view);
            if (angles.NdotL > 0.0001) {
                vec3 light = max(irradiance, vec3(0.0)) / max(angles.NdotL, 0.1);
                float intensity = clamp(len / energy, 0.0, 1.0) * 2.0 * _LightmapSpecularIntensity;
                result += angles.NdotL * light * intensity * specularReflection(material, angles)
                    * visibilityOcclusion(material, angles) * microfacetDistribution(material, angles);
            }
        }
    }
    return result;
#else
    return l0 * material.diffuseColor;
#endif
}
#endif
