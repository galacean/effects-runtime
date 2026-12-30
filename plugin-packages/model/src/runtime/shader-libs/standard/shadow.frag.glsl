#include "./shadow-coord.glsl"

#ifdef MAIN_LIGHT_CALCULATE_SHADOWS
uniform highp sampler2D _MainLightShadowmapTexture;
// Strength, inverse resolution, squared-distance fade scale and offset.
uniform vec4 _MainLightShadowParams;

float sampleShadow(vec2 uv, float depth)
{
    return step(depth, texture2D(_MainLightShadowmapTexture, uv).r);
}

#ifdef SHADOWS_SOFT
// Filter the comparisons, not the depths. Four bilinear taps at half-texel
// offsets share nine texels when using a point-sampled depth texture.
float sampleShadowPCF(vec3 coord)
{
    float texel = _MainLightShadowParams.y;
    vec2 pixel = coord.xy / texel;
    vec2 center = (floor(pixel) + 0.5) * texel;
    vec2 f = fract(pixel);
    vec3 wx = vec3(1.0 - f.x, 1.0, f.x);
    vec3 wy = vec3(1.0 - f.y, 1.0, f.y);
    float visibility = 0.0;
    for (int i = 0; i < 3; ++i) {
        vec2 row = center + vec2(0.0, float(i - 1) * texel);
        vec3 taps = vec3(
            sampleShadow(row - vec2(texel, 0.0), coord.z),
            sampleShadow(row, coord.z),
            sampleShadow(row + vec2(texel, 0.0), coord.z));
        visibility += dot(wx, taps) * wy[i];
    }
    return visibility * 0.25;
}
#else
// Compare at texel centers before interpolating the four visibility values.
float sampleShadowBilinear(vec3 coord)
{
    float texel = _MainLightShadowParams.y;
    vec2 pixel = coord.xy / texel - 0.5;
    vec2 uv = (floor(pixel) + 0.5) * texel;
    vec2 f = fract(pixel);
    float lower = mix(sampleShadow(uv, coord.z),
                      sampleShadow(uv + vec2(texel, 0.0), coord.z), f.x);
    float upper = mix(sampleShadow(uv + vec2(0.0, texel), coord.z),
                      sampleShadow(uv + vec2(texel), coord.z), f.x);
    return mix(lower, upper, f.y);
}
#endif

float mainLightShadow(vec3 cameraOffset)
{
    if (any(lessThanEqual(v_ShadowCoord, vec3(0.0))) || any(greaterThanEqual(v_ShadowCoord, vec3(1.0)))) {
        return 1.0;
    }
#ifdef SHADOWS_SOFT
    float visibility = sampleShadowPCF(v_ShadowCoord);
#else
    float visibility = sampleShadowBilinear(v_ShadowCoord);
#endif
    float distanceSqr = dot(cameraOffset, cameraOffset);
    float fade = clamp(distanceSqr * _MainLightShadowParams.z + _MainLightShadowParams.w, 0.0, 1.0);
    return mix(1.0, visibility, _MainLightShadowParams.x * (1.0 - fade));
}
#endif
