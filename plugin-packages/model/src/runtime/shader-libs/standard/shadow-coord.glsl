#if defined(USE_PUNCTUAL) && !defined(RECEIVE_SHADOWS_OFF) && !defined(SHADOW_CASTER)
#if defined(MAIN_LIGHT_SHADOWS) || defined(MAIN_LIGHT_SHADOWS_CASCADE)
#define MAIN_LIGHT_CALCULATE_SHADOWS
#endif
#ifdef MAIN_LIGHT_SHADOWS
#define REQUIRES_VERTEX_SHADOW_COORD_INTERPOLATOR
varying vec3 v_ShadowCoord;
#endif
#endif

#ifdef MAIN_LIGHT_CALCULATE_SHADOWS
uniform mat4 _MainLightWorldToShadow[5];

#ifdef MAIN_LIGHT_SHADOWS_CASCADE
uniform vec4 _CascadeShadowSplitSpheres0;
uniform vec4 _CascadeShadowSplitSpheres1;
uniform vec4 _CascadeShadowSplitSpheres2;
uniform vec4 _CascadeShadowSplitSpheres3;
uniform vec4 _CascadeShadowSplitSphereRadii;

int computeCascadeIndex(vec3 positionWS)
{
    vec3 delta0 = positionWS - _CascadeShadowSplitSpheres0.xyz;
    vec3 delta1 = positionWS - _CascadeShadowSplitSpheres1.xyz;
    vec3 delta2 = positionWS - _CascadeShadowSplitSpheres2.xyz;
    vec3 delta3 = positionWS - _CascadeShadowSplitSpheres3.xyz;
    vec4 distances2 = vec4(dot(delta0, delta0), dot(delta1, delta1), dot(delta2, delta2), dot(delta3, delta3));
    vec4 weights = vec4(lessThan(distances2, _CascadeShadowSplitSphereRadii));
    weights.yzw = clamp(weights.yzw - weights.xyz, 0.0, 1.0);
    return 4 - int(dot(weights, vec4(4.0, 3.0, 2.0, 1.0)));
}
#endif

vec3 transformWorldToShadowCoord(vec3 positionWS)
{
    vec4 world = vec4(positionWS, 1.0);
#ifdef MAIN_LIGHT_SHADOWS_CASCADE
    int cascadeIndex = computeCascadeIndex(positionWS);
#else
    const int cascadeIndex = 0;
#endif
#if defined(MAIN_LIGHT_SHADOWS_CASCADE) && !defined(WEBGL2)
    // WebGL 1 fragment shaders require constant indices for uniform arrays.
    if (cascadeIndex == 0) {
        return (_MainLightWorldToShadow[0] * world).xyz;
    }
    if (cascadeIndex == 1) {
        return (_MainLightWorldToShadow[1] * world).xyz;
    }
    if (cascadeIndex == 2) {
        return (_MainLightWorldToShadow[2] * world).xyz;
    }
    if (cascadeIndex == 3) {
        return (_MainLightWorldToShadow[3] * world).xyz;
    }
    return (_MainLightWorldToShadow[4] * world).xyz;
#else
    return (_MainLightWorldToShadow[cascadeIndex] * world).xyz;
#endif
}
#endif
