precision highp float;

#define FEATURES

#include <animation.vert.glsl>

attribute vec4 aPos;
varying vec3 v_Position;

#ifdef HAS_NORMALS
attribute vec4 aNormal;
#endif

#ifdef HAS_TANGENTS
attribute vec4 aTangent;
#endif

#ifdef HAS_NORMALS
varying vec3 v_Normal;
#if defined(HAS_TANGENTS) && defined(HAS_NORMAL_MAP)
varying vec4 v_Tangent;
#endif
#endif

#ifdef HAS_UV_SET1
attribute vec2 aUV;
#endif

#if defined(HAS_UV_SET2) || defined(USE_LIGHTMAP)
attribute vec2 aUV2;
#endif

varying vec2 v_UVCoord1;

#if defined(HAS_UV_SET2) || defined(USE_LIGHTMAP)
varying vec2 v_UVCoord2;
#endif

#ifdef HAS_VERTEX_COLOR_VEC3
attribute vec3 aColor;
varying vec3 v_Color;
#endif

#ifdef HAS_VERTEX_COLOR_VEC4
attribute vec4 aColor;
varying vec4 v_Color;
#endif

uniform mat4 effects_MatrixVP;
uniform mat4 effects_ObjectToWorld;
uniform mat4 _NormalMatrix;

#if defined(SHADOW_CASTER) || defined(MAIN_LIGHT_SHADOWS)
uniform mat4 _MainLightViewProjection;
#endif
#ifdef SHADOW_CASTER
uniform vec3 _ShadowLightDirection;
uniform vec3 _ShadowBias;
#elif defined(MAIN_LIGHT_SHADOWS)
varying vec3 v_ShadowCoord;
#endif

vec4 getPosition()
{
    vec4 pos = vec4(aPos.xyz, 1.0);

#ifdef USE_MORPHING
    pos += getTargetPosition();
#endif

#ifdef USE_SKINNING
    pos = getSkinningMatrix() * pos;
#endif

    return pos;
}

#ifdef HAS_NORMALS
vec4 getNormal()
{
    vec4 normal = aNormal;

#ifdef USE_MORPHING
    normal += getTargetNormal();
#endif

#ifdef USE_SKINNING
    normal = getSkinningNormalMatrix() * normal;
#endif

    return normalize(normal);
}
#endif

#ifdef HAS_TANGENTS
vec4 getTangent()
{
    vec4 tangent = aTangent;

#ifdef USE_MORPHING
    tangent += getTargetTangent();
#endif

#ifdef USE_SKINNING
    tangent.xyz = mat3(getSkinningMatrix()) * tangent.xyz;
#endif

    return tangent;
}
#endif

void main()
{
    vec4 pos = effects_ObjectToWorld * getPosition();
    v_Position = vec3(pos.xyz) / pos.w;

    #ifdef HAS_NORMALS
    v_Normal = normalize(vec3(_NormalMatrix * vec4(getNormal().xyz, 0.0)));
    #if defined(HAS_TANGENTS) && defined(HAS_NORMAL_MAP)
    vec4 tangent = getTangent();
    mat3 worldBasis = mat3(effects_ObjectToWorld);
    float handedness = sign(dot(cross(worldBasis[0], worldBasis[1]), worldBasis[2]));
    v_Tangent = vec4(normalize(worldBasis * tangent.xyz), tangent.w * handedness);
    #endif
    #endif // !HAS_NORMALS

    v_UVCoord1 = vec2(0.0, 0.0);

    #ifdef HAS_UV_SET1
    v_UVCoord1 = aUV;
    #endif

    #if defined(HAS_UV_SET2) || defined(USE_LIGHTMAP)
    v_UVCoord2 = aUV2;
    #endif

    #if defined(HAS_VERTEX_COLOR_VEC3) || defined(HAS_VERTEX_COLOR_VEC4)
    v_Color = aColor;
    #endif

    #ifdef SHADOW_CASTER
    vec3 caster = v_Position + _ShadowLightDirection * _ShadowBias.x;
    #ifdef HAS_NORMALS
    float slope = 1.0 - clamp(dot(_ShadowLightDirection, v_Normal), 0.0, 1.0);
    caster += v_Normal * (_ShadowBias.y * slope);
    #endif
    gl_Position = _MainLightViewProjection * vec4(caster, 1.0);
    gl_Position.z = max(gl_Position.z, -gl_Position.w);
    #else
    #ifdef MAIN_LIGHT_SHADOWS
    v_ShadowCoord = (_MainLightViewProjection * vec4(v_Position, 1.0)).xyz * 0.5 + 0.5;
    #endif
    gl_Position = effects_MatrixVP * pos;
    #endif
}
