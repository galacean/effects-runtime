#include "./shadow-coord.glsl"

#ifdef MAIN_LIGHT_CALCULATE_SHADOWS
uniform highp sampler2D _MainLightShadowmapTexture;
// Strength, soft shadow quality, squared-distance fade scale and offset.
uniform vec4 _MainLightShadowParams;
uniform vec4 _MainLightShadowmapSize;

float sampleShadow(vec2 uv, float depth)
{
    return step(depth, texture2D(_MainLightShadowmapTexture, uv).r);
}

#ifdef SHADOWS_SOFT
// Filter the comparisons, not the depths. Four bilinear taps at half-texel
// offsets share nine texels when using a point-sampled depth texture.
float sampleShadowLow(vec3 coord)
{
    vec2 texel = _MainLightShadowmapSize.xy;
    vec2 pixel = coord.xy / texel;
    vec2 center = (floor(pixel) + 0.5) * texel;
    vec2 f = fract(pixel);
    vec3 wx = vec3(1.0 - f.x, 1.0, f.x);
    vec3 wy = vec3(1.0 - f.y, 1.0, f.y);
    float visibility = 0.0;
    for (int i = 0; i < 3; ++i) {
        vec2 row = center + vec2(0.0, float(i - 1) * texel.y);
        vec3 taps = vec3(
            sampleShadow(row - vec2(texel.x, 0.0), coord.z),
            sampleShadow(row, coord.z),
            sampleShadow(row + vec2(texel.x, 0.0), coord.z));
        visibility += dot(wx, taps) * wy[i];
    }
    return visibility * 0.25;
}

// Integrate one half of the tent over each texel, from the center outwards.
// A fractional center covers six texels for a 5-wide tent and eight for a 7-wide tent.
vec4 tentWeights(float offset, bool highQuality)
{
    float peak = max(offset, 0.0);
    float edge = 0.5 * (0.5 + offset) * (0.5 + offset);
    if (highQuality) {
        return vec4(3.0 + offset - peak * peak, 2.0 + offset, 1.0 + offset, edge) / 12.25;
    }
    return vec4(2.0 + offset - peak * peak, 1.0 + offset, edge, 0.0) / 6.25;
}

float sampleShadowTent(vec3 coord, bool highQuality)
{
    vec2 texel = _MainLightShadowmapSize.xy;
    vec2 pixel = coord.xy * _MainLightShadowmapSize.zw;
    vec2 center = floor(pixel + 0.5);
    vec2 offset = pixel - center;
    vec4 left = tentWeights(-offset.x, highQuality);
    vec4 right = tentWeights(offset.x, highQuality);
    vec4 bottom = tentWeights(-offset.y, highQuality);
    vec4 top = tentWeights(offset.y, highQuality);
    float visibility = 0.0;
    for (int y = 0; y < 4; ++y) {
        if (y == 3 && !highQuality) {
            break;
        }
        vec2 v = (center.y + vec2(-1.0, 1.0) * (float(y) + 0.5)) * texel.y;
        vec2 rows = vec2(0.0);
        for (int x = 0; x < 4; ++x) {
            if (x == 3 && !highQuality) {
                break;
            }
            vec2 u = (center.x + vec2(-1.0, 1.0) * (float(x) + 0.5)) * texel.x;
            rows += left[x] * vec2(sampleShadow(vec2(u.x, v.x), coord.z), sampleShadow(vec2(u.x, v.y), coord.z));
            rows += right[x] * vec2(sampleShadow(vec2(u.y, v.x), coord.z), sampleShadow(vec2(u.y, v.y), coord.z));
        }
        visibility += dot(rows, vec2(bottom[y], top[y]));
    }
    return visibility;
}
#else
// Compare at texel centers before interpolating the four visibility values.
float sampleShadowBilinear(vec3 coord)
{
    vec2 texel = _MainLightShadowmapSize.xy;
    vec2 pixel = coord.xy / texel - 0.5;
    vec2 uv = (floor(pixel) + 0.5) * texel;
    vec2 f = fract(pixel);
    float lower = mix(sampleShadow(uv, coord.z),
                      sampleShadow(uv + vec2(texel.x, 0.0), coord.z), f.x);
    float upper = mix(sampleShadow(uv + vec2(0.0, texel.y), coord.z),
                      sampleShadow(uv + texel, coord.z), f.x);
    return mix(lower, upper, f.y);
}
#endif

float mainLightShadow(vec3 cameraOffset)
{
#ifdef REQUIRES_VERTEX_SHADOW_COORD_INTERPOLATOR
    vec3 coord = v_ShadowCoord;
#else
    vec3 coord = transformWorldToShadowCoord(v_Position);
#endif
    if (coord.z <= 0.0 || coord.z >= 1.0) {
        return 1.0;
    }
#ifdef SHADOWS_SOFT
    float quality = _MainLightShadowParams.y;
    float visibility = quality == 1.0 ? sampleShadowLow(coord) : sampleShadowTent(coord, quality == 3.0);
#else
    float visibility = sampleShadowBilinear(coord);
#endif
    float distanceSqr = dot(cameraOffset, cameraOffset);
    float fade = clamp(distanceSqr * _MainLightShadowParams.z + _MainLightShadowParams.w, 0.0, 1.0);
    return mix(1.0, visibility, _MainLightShadowParams.x * (1.0 - fade));
}
#endif
