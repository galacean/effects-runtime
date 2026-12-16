#define FEATURES

#extension GL_OES_standard_derivatives : enable

#if defined(USE_TEX_LOD)
#extension GL_EXT_shader_texture_lod : enable
#endif


#ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
#else
  precision mediump float;
#endif


#include <extensions.frag.glsl>
#include "../../../../../../packages/effects-core/src/shader/color-space.glsl"
#include <textures.vert.glsl>
#include <functions.frag.glsl>
#include <shadow-common.vert.glsl>
#include <shadow.frag.glsl>

#ifdef USE_PUNCTUAL
uniform vec3 _MainLightDirection;
uniform vec3 _MainLightColor;
uniform vec3 _AmbientColor;

#if LIGHT_COUNT > 0
struct AdditionalLight
{
    vec3 position;
    vec3 color;
    vec3 spotDirection;
    vec4 attenuation;
};

uniform int _AdditionalLightsCount;
uniform AdditionalLight _Lights[LIGHT_COUNT];
#endif
#endif

#if defined(MATERIAL_SPECULARGLOSSINESS) || defined(MATERIAL_METALLICROUGHNESS)
uniform float _MetallicFactor;
uniform float _RoughnessFactor;
uniform vec4 _BaseColorFactor;
#endif

#ifdef MATERIAL_SPECULARGLOSSINESS
uniform vec3 _SpecularFactor;
uniform vec4 _DiffuseFactor;
uniform float _GlossinessFactor;
#endif

#ifdef ALPHAMODE_MASK
uniform float _AlphaCutoff;
#endif

#ifdef ADD_FOG
uniform vec4 _FogColor;
    #ifdef LINEAR_FOG
        uniform float _FogNear;
        uniform float _FogFar;
    #endif

    #ifdef EXP_FOG
        uniform float _FogDensity;
    #endif
#endif

#ifdef PREVIEW_BORDER
uniform vec4 uPreviewColor;
#endif


uniform vec3 _Camera;

const float HALF_MIN = 6.103515625e-5;
const float HALF_MIN_SQRT = 0.0078125;

struct MaterialInfo
{
    vec3 diffuseColor;
    vec3 specularColor;
    float perceptualRoughness;
    float roughness2;
    float roughness2MinusOne;
    float normalizationTerm;
    float grazingTerm;
};

MaterialInfo getMaterialInfo(vec3 diffuse, vec3 specular, float reflectivity, float perceptualRoughness)
{
    float roughness = max(perceptualRoughness * perceptualRoughness, HALF_MIN_SQRT);
    float roughness2 = max(roughness * roughness, HALF_MIN);
    float grazingTerm = clamp(1.0 - perceptualRoughness + reflectivity, 0.0, 1.0);
    return MaterialInfo(diffuse, specular, perceptualRoughness, roughness2,
        roughness2 - 1.0, roughness * 4.0 + 2.0, grazingTerm);
}

vec3 safeNormalize(vec3 direction)
{
#ifdef GL_FRAGMENT_PRECISION_HIGH
    const float minLengthSqr = 1.175494351e-38;
#else
    const float minLengthSqr = HALF_MIN;
#endif
    return direction * inversesqrt(max(dot(direction, direction), minLengthSqr));
}

#ifdef ADD_FOG
    vec3 getMixFogColor(vec3 baseColor) {
        vec3 distance = _Camera - v_Position;
        float fogAmount = 0.0;

        #ifdef LINEAR_FOG
            fogAmount = smoothstep(_FogNear, _FogFar, distance[2]);
        #endif

        #ifdef EXP_FOG
            #define LOG2 1.442695
            fogAmount = 1. - exp2(-_FogDensity * _FogDensity * distance[2] * distance[2] * LOG2);
            fogAmount = clamp(fogAmount, 0., 1.);
        #endif

        vec3 mixColor = baseColor.rgb + (vec3(_FogColor)- baseColor.rgb) * fogAmount;
        return mixColor;
    }
#endif

#ifdef USE_IBL
vec3 getEnvironmentIrradiance(vec3 normal)
{
    return _SphericalPolynomial.x * normal.x
        + _SphericalPolynomial.y * normal.y
        + _SphericalPolynomial.z * normal.z
        + _SphericalPolynomial.xx * normal.x * normal.x
        + _SphericalPolynomial.yy * normal.y * normal.y
        + _SphericalPolynomial.zz * normal.z * normal.z
        + _SphericalPolynomial.yz * normal.y * normal.z
        + _SphericalPolynomial.zx * normal.z * normal.x
        + _SphericalPolynomial.xy * normal.x * normal.y;
}

vec4 sampleEnvironment(vec3 direction, float perceptualRoughness)
{
    float lod = perceptualRoughness * (1.7 - 0.7 * perceptualRoughness);
#ifdef ENVIRONMENT_LOD_FALLBACK
    float lodBlend = lod * 2.0;
    vec4 middleSample = textureCube(_SpecularEnvSampler, direction);

    if (lodBlend < 1.0)
    {
        vec4 highSample = textureCube(_SpecularEnvHigh, direction);

        return mix(highSample, middleSample, lodBlend);
    }

    vec4 lowSample = textureCube(_SpecularEnvLow, direction);

    return mix(middleSample, lowSample, lodBlend - 1.0);
#else
    return _textureCubeLodEXT(_SpecularEnvSampler, direction, lod * 6.0);
#endif
}
#endif

#if defined(USE_PUNCTUAL) || defined(USE_SH_LIGHTMAP)
float directBRDFSpecular(MaterialInfo material, vec3 normal, vec3 lightDir, vec3 view)
{
    vec3 halfDir = safeNormalize(lightDir + view);
    float NoH = clamp(dot(normal, halfDir), 0.0, 1.0);
    float LoH = clamp(dot(lightDir, halfDir), 0.0, 1.0);
    float d = NoH * NoH * material.roughness2MinusOne + 1.00001;
    float specular = material.roughness2 / ((d * d) * max(0.1, LoH * LoH) * material.normalizationTerm);
#ifndef GL_FRAGMENT_PRECISION_HIGH
    specular = clamp(specular - HALF_MIN, 0.0, 1000.0);
#endif
    return specular;
}
#endif

#include <lightmap.frag.glsl>

vec3 getIndirectLighting(MaterialInfo material, vec3 normal, vec3 view)
{
#ifdef USE_LIGHTMAP
    vec3 color = lightmapLight(material, normal, view);
#else
    vec3 irradiance = vec3(0.0);
#ifdef USE_PUNCTUAL
    irradiance += _AmbientColor;
#endif
#ifdef USE_IBL
    irradiance += max(getEnvironmentIrradiance(normal), vec3(0.0)) * _IblIntensity.x;
#endif
    vec3 color = irradiance * material.diffuseColor;
#endif
#ifdef USE_IBL
    vec4 reflection = sampleEnvironment(reflect(-view, normal), material.perceptualRoughness);
#ifdef REFLECTION_RGBD
    reflection.rgb = pow(reflection.rgb, vec3(2.2)) / reflection.a;
#elif defined(REFLECTION_GAMMA)
    reflection.rgb = sRGBToLinear(reflection.rgb);
#endif
    float fresnel = 1.0 - clamp(dot(normal, view), 0.0, 1.0);
    fresnel *= fresnel;
    fresnel *= fresnel;
    vec3 reflectance = mix(material.specularColor, vec3(material.grazingTerm), fresnel);
    color += reflection.rgb * _IblIntensity.y * (reflectance / (1.0 + material.roughness2));
#endif
    return color;
}

#ifdef USE_PUNCTUAL
vec3 getDirectLighting(MaterialInfo material, vec3 normal, vec3 view, vec3 lightDir, vec3 lightColor, float attenuation)
{
    float NdotL = clamp(dot(normal, lightDir), 0.0, 1.0);
    vec3 radiance = lightColor * (attenuation * NdotL);
    vec3 brdf = material.diffuseColor + material.specularColor * directBRDFSpecular(material, normal, lightDir, view);
    return brdf * radiance;
}

#if LIGHT_COUNT > 0
float distanceAttenuation(float distanceSqr, float inverseRangeSqr)
{
    float factor = distanceSqr * inverseRangeSqr;
    float fade = clamp(1.0 - factor * factor, 0.0, 1.0);
    return (1.0 / distanceSqr) * (fade * fade);
}

float angleAttenuation(vec3 spotDirection, vec3 lightDir, vec2 scaleBias)
{
    float angle = clamp(dot(spotDirection, lightDir) * scaleBias.x + scaleBias.y, 0.0, 1.0);
    return angle * angle;
}
#endif
#endif

vec3 getLighting(MaterialInfo material, vec3 normal, vec3 view, float occlusion)
{
    vec3 color = getIndirectLighting(material, normal, view) * occlusion;
#ifdef USE_PUNCTUAL
    float shadow = 1.0;
#ifdef USE_SHADOW_MAPPING
    shadow = getShadowContribution();
#endif
    color += getDirectLighting(material, normal, view, _MainLightDirection, _MainLightColor, shadow);

#if LIGHT_COUNT > 0
    vec3 additional = vec3(0.0);
    for (int i = 0; i < LIGHT_COUNT; ++i)
    {
        if (i >= _AdditionalLightsCount)
        {
            break;
        }
        AdditionalLight light = _Lights[i];
        // Directional lights store a unit vector and have a zero positional flag.
        vec3 lightVector = light.position - v_Position * light.attenuation.y;
        float distanceSqr = max(dot(lightVector, lightVector), HALF_MIN);
        vec3 lightDir = lightVector * inversesqrt(distanceSqr);
        float attenuation = distanceAttenuation(distanceSqr, light.attenuation.x)
            * angleAttenuation(light.spotDirection, lightDir, light.attenuation.zw);
        additional += getDirectLighting(material, normal, view, lightDir, light.color, attenuation);
    }
    color += additional;
#endif
#endif
    return color;
}

void main()
{
    // Metallic and Roughness material properties are packed together
    // In glTF, these factors can be specified by fixed scalar values
    // or from a metallic-roughness map
    float perceptualRoughness = 0.0;
    float metallic = 0.0;
    vec4 baseColor = vec4(0.0, 0.0, 0.0, 1.0);
    vec3 diffuseColor = vec3(0.0);
    vec3 specularColor = vec3(0.0);
    float reflectivity = 0.0;
    vec3 f0 = vec3(0.04);

#ifdef PREVIEW_BORDER
    gl_FragColor = vec4(sRGBToOutput(uPreviewColor.rgb), uPreviewColor.a);
    return;
#endif

#ifdef MATERIAL_SPECULARGLOSSINESS

#ifdef HAS_SPECULAR_GLOSSINESS_MAP
    vec4 sgSample = sRGBToLinear(texture2D(_SpecularGlossinessSampler, getSpecularGlossinessUV()));
    perceptualRoughness = (1.0 - sgSample.a * _GlossinessFactor); // glossiness to roughness
    f0 = sgSample.rgb * _SpecularFactor; // specular
#else
    f0 = _SpecularFactor;
    perceptualRoughness = 1.0 - _GlossinessFactor;
#endif // ! HAS_SPECULAR_GLOSSINESS_MAP

#ifdef HAS_DIFFUSE_MAP
    baseColor = sRGBToLinear(texture2D(_DiffuseSampler, getDiffuseUV())) * _DiffuseFactor;
#else
    baseColor = _DiffuseFactor;
#endif // !HAS_DIFFUSE_MAP

    baseColor *= getVertexColor();

    // f0 = specular
    specularColor = f0;
    reflectivity = max(max(f0.r, f0.g), f0.b);
    float oneMinusSpecularStrength = 1.0 - reflectivity;
    diffuseColor = baseColor.rgb * oneMinusSpecularStrength;

#ifdef DEBUG_METALLIC
    // do conversion between metallic M-R and S-G metallic
    metallic = solveMetallic(baseColor.rgb, specularColor, oneMinusSpecularStrength);
#endif // ! DEBUG_METALLIC

#endif // ! MATERIAL_SPECULARGLOSSINESS

#ifdef MATERIAL_METALLICROUGHNESS

#ifdef HAS_METALLIC_ROUGHNESS_MAP
    // Roughness is stored in the 'g' channel, metallic is stored in the 'b' channel.
    // This layout intentionally reserves the 'r' channel for (optional) occlusion map data
    vec4 mrSample = texture2D(_MetallicRoughnessSampler, getMetallicRoughnessUV());
    perceptualRoughness = mrSample.g * _RoughnessFactor;
    metallic = mrSample.b * _MetallicFactor;
#else
    metallic = _MetallicFactor;
    perceptualRoughness = _RoughnessFactor;
#endif

    // The albedo may be defined from a base texture or a flat color
#ifdef HAS_BASE_COLOR_MAP
    baseColor = sRGBToLinear(texture2D(_BaseColorSampler, getBaseColorUV())) * _BaseColorFactor;
#elif defined(MATERIAL_UNLIT)
    baseColor = sRGBToLinear(_BaseColorFactor);
#else
    baseColor = _BaseColorFactor;
#endif

    baseColor *= getVertexColor();

    metallic = clamp(metallic, 0.0, 1.0);
    float oneMinusReflectivity = 0.96 - metallic * 0.96;
    reflectivity = 1.0 - oneMinusReflectivity;
    diffuseColor = baseColor.rgb * oneMinusReflectivity;
    specularColor = mix(f0, baseColor.rgb, metallic);

#endif // ! MATERIAL_METALLICROUGHNESS

#ifdef ALPHAMODE_MASK
    if(baseColor.a < _AlphaCutoff)
    {
        discard;
    }
    baseColor.a = 1.0;
#endif

#ifdef ALPHAMODE_OPAQUE
    baseColor.a = 1.0;
#endif

#ifdef MATERIAL_UNLIT
    #ifndef DEBUG_OUTPUT // no debug
        #ifdef ADD_FOG
            vec3 mixColor = getMixFogColor(baseColor.rgb);
            vec4 fragColorUnlit = vec4(linearToOutput(mixColor) * baseColor.a, baseColor.a);
        #else
            vec4 fragColorUnlit = vec4(linearToOutput(baseColor.rgb) * baseColor.a, baseColor.a);
        #endif
        gl_FragColor = fragColorUnlit;
    #else
        #ifdef DEBUG_UV
            gl_FragColor.rgb = vec3(getDebugUVColor(getBaseColorUV(), getNormal()));
        #endif

        #ifdef DEBUG_METALLIC
            gl_FragColor.rgb = vec3(metallic);
        #endif

        #ifdef DEBUG_ROUGHNESS
            gl_FragColor.rgb = vec3(perceptualRoughness);
        #endif

        #ifdef DEBUG_NORMAL
            gl_FragColor.rgb = getNormal() * 0.5 + 0.5;
        #endif

        #ifdef DEBUG_BASECOLOR
            gl_FragColor.rgb = linearToSRGB(baseColor.rgb);
        #endif

        #ifdef DEBUG_OCCLUSION
            gl_FragColor.rgb = vec3(1.0);
        #endif

        #ifdef DEBUG_EMISSIVE
            gl_FragColor.rgb = vec3(0.0);
        #endif

        #ifdef DEBUG_ALPHA
            gl_FragColor.rgb = vec3(baseColor.a);
        #endif

        gl_FragColor.rgb = sRGBToOutput(gl_FragColor.rgb);
        gl_FragColor.a = 1.0;
    #endif
    return;
#endif

    vec3 normal = getNormal();
#ifdef USE_SPECULAR_AA
    perceptualRoughness += getAARoughnessFactor(normal);
#endif
    perceptualRoughness = clamp(perceptualRoughness, 0.0, 1.0);

    float ao = 1.0;
#ifdef HAS_OCCLUSION_MAP
    ao = min(1.0, mix(1.0, texture2D(_OcclusionSampler, getOcclusionUV()).r, _OcclusionStrength));
#endif

    MaterialInfo materialInfo = getMaterialInfo(diffuseColor, specularColor, reflectivity, perceptualRoughness);
    vec3 view = safeNormalize(_Camera - v_Position);
    vec3 color = getLighting(materialInfo, normal, view, ao);

    vec3 emissive = vec3(0.0);
#ifdef HAS_EMISSIVE
    emissive += _EmissiveFactor.rgb * _EmissiveIntensity;
#endif
#ifdef HAS_EMISSIVE_MAP
    emissive += sRGBToLinear(texture2D(_EmissiveSampler, getEmissiveUV())).rgb * _EmissiveFactor.rgb * _EmissiveIntensity;
#endif

#ifndef DEBUG_OUTPUT
    color += emissive;
#ifndef GL_FRAGMENT_PRECISION_HIGH
    color = min(color, vec3(65504.0));
#endif
#ifdef ADD_FOG
    color = getMixFogColor(color);
#endif
    gl_FragColor = vec4(linearToOutput(color) * baseColor.a, baseColor.a);
#else // debug output

    #ifdef DEBUG_UV
        gl_FragColor.rgb = vec3(getDebugUVColor(getBaseColorUV(), normal));
    #endif

    #ifdef DEBUG_METALLIC
        gl_FragColor.rgb = vec3(metallic);
    #endif

    #ifdef DEBUG_ROUGHNESS
        gl_FragColor.rgb = vec3(perceptualRoughness);
    #endif

    #ifdef DEBUG_NORMAL
        gl_FragColor.rgb = normal * 0.5 + 0.5;
    #endif

    #ifdef DEBUG_BASECOLOR
        gl_FragColor.rgb = linearToSRGB(baseColor.rgb);
    #endif

    #ifdef DEBUG_OCCLUSION
        gl_FragColor.rgb = vec3(ao);
    #endif

    #ifdef DEBUG_EMISSIVE
        // fetch emissive data
        #ifdef HAS_EMISSIVE
            emissive = _EmissiveFactor.rgb * _EmissiveIntensity;
        #endif

        #ifdef HAS_EMISSIVE_MAP
            emissive = sRGBToLinear(texture2D(_EmissiveSampler, getEmissiveUV())).rgb * _EmissiveFactor.rgb * _EmissiveIntensity;
        #endif

        gl_FragColor.rgb = linearToSRGB(emissive);
    #endif

    #ifdef DEBUG_F0
        gl_FragColor.rgb = vec3(f0);
    #endif

    #ifdef DEBUG_ALPHA
        gl_FragColor.rgb = vec3(baseColor.a);
    #endif

    #ifdef DEBUG_DIFFUSE
        MaterialInfo diffuseMaterial = getMaterialInfo(vec3(0.35), vec3(0.0), 0.0, 1.0);
        gl_FragColor.rgb = linearToSRGB(getLighting(diffuseMaterial, normal, view, ao));
    #endif

    gl_FragColor.rgb = sRGBToOutput(gl_FragColor.rgb);
    gl_FragColor.a = 1.0;

#endif // !DEBUG_OUTPUT
}
