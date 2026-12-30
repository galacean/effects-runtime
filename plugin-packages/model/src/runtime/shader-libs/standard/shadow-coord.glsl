#if defined(USE_PUNCTUAL) && defined(MAIN_LIGHT_SHADOWS) && !defined(RECEIVE_SHADOWS_OFF) && !defined(SHADOW_CASTER)
#define MAIN_LIGHT_CALCULATE_SHADOWS
varying vec3 v_ShadowCoord;
#endif
