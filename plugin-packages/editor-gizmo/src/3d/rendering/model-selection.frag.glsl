precision highp float;

#include <textures.vert.glsl>

uniform vec3 _SelectionId;

#ifdef MATERIAL_METALLICROUGHNESS
uniform vec4 _BaseColorFactor;
#endif
#ifdef MATERIAL_SPECULARGLOSSINESS
uniform vec4 _DiffuseFactor;
#endif
#ifdef ALPHATEST_ON
uniform float _AlphaCutoff;
#endif
#ifdef HAS_VERTEX_COLOR_VEC4
varying vec4 v_Color;
#endif

void main() {
    float alpha = 1.0;
#ifdef MATERIAL_SPECULARGLOSSINESS
    alpha = _DiffuseFactor.a;
    #ifdef HAS_DIFFUSE_MAP
    alpha *= texture2D(_DiffuseSampler, getDiffuseUV()).a;
    #endif
#endif
#ifdef MATERIAL_METALLICROUGHNESS
    alpha = _BaseColorFactor.a;
    #ifdef HAS_BASE_COLOR_MAP
    alpha *= texture2D(_BaseColorSampler, getBaseColorUV()).a;
    #endif
#endif
#ifdef HAS_VERTEX_COLOR_VEC4
    alpha *= v_Color.a;
#endif
#ifdef ALPHATEST_ON
    if (alpha < _AlphaCutoff) {
        discard;
    }
#elif defined(SURFACE_TYPE_TRANSPARENT)
    if (alpha < 0.01) {
        discard;
    }
#endif
    gl_FragColor = vec4(_SelectionId, 1.0);
}
