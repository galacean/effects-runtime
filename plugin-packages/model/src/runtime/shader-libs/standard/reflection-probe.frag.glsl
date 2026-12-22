#if defined(USE_REFLECTION_PROBES) || defined(USE_IBL)
#define MAX_SPECULAR_MIP 6.0
#ifdef WEBGL2
#define PROBE_HALF mediump
#else
#define PROBE_HALF
#endif

PROBE_HALF vec4 sampleReflectionCube(samplerCube cube, PROBE_HALF vec3 direction, PROBE_HALF float mip)
{
#ifdef USE_TEX_LOD
    return textureCubeLodEXT(cube, direction, mip);
#else
    return textureCube(cube, direction, mip);
#endif
}

PROBE_HALF vec3 environmentReflection(PROBE_HALF vec3 direction, PROBE_HALF float mip)
{
#ifdef USE_IBL
    PROBE_HALF vec4 color = sampleReflectionCube(_GlossyEnvironmentCubeMap, direction, mip);
#ifdef REFLECTION_RGBD
    color.rgb = pow(color.rgb, vec3(2.2)) / color.a;
#elif defined(REFLECTION_GAMMA)
    color.rgb = sRGBToLinear(color.rgb);
#endif
    return color.rgb * _GlossyEnvironmentCubeMap_HDR.x;
#else
    return vec3(0.0);
#endif
}

#ifdef USE_REFLECTION_PROBES
uniform samplerCube _SpecCube0;
uniform vec4 _SpecCube0BoxMin;
uniform vec4 _SpecCube0BoxMax;
uniform vec4 _SpecCube0Position;
uniform vec4 _SpecCube0Rotation;
uniform PROBE_HALF vec4 _SpecCube0Hdr;

#ifdef SECOND_REFLECTION_PROBE
uniform samplerCube _SpecCube1;
uniform vec4 _SpecCube1BoxMin;
uniform vec4 _SpecCube1BoxMax;
uniform vec4 _SpecCube1Position;
uniform vec4 _SpecCube1Rotation;
uniform PROBE_HALF vec4 _SpecCube1Hdr;
#endif

vec3 rotateProbeVector(vec4 q, vec3 v)
{
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

vec3 probeSpacePosition(vec3 position, vec4 boxMin, vec4 boxMax, vec4 rotation)
{
#ifdef REFLECTION_PROBE_ROTATION
    vec3 center = boxMin.xyz + (boxMax.xyz - boxMin.xyz) * 0.5;
    return rotateProbeVector(rotation, position - center) + center;
#else
    return position;
#endif
}

PROBE_HALF vec3 boxProjectedDirection(PROBE_HALF vec3 ray, vec3 position, vec4 origin, vec4 boxMin, vec4 boxMax, vec4 rotation)
{
#ifdef REFLECTION_PROBE_BOX_PROJECTION
#ifndef WEBGL2
    if (origin.w <= 0.0) {
        return ray;
    }
#endif
#ifdef REFLECTION_PROBE_ROTATION
    ray = rotateProbeVector(rotation, ray);
#endif
#ifdef WEBGL2
    if (origin.w > 0.0) {
        vec3 face = mix(boxMin.xyz, boxMax.xyz, greaterThan(ray, vec3(0.0)));
        mediump vec3 toFace = face - position;
        mediump vec3 distances = toFace / ray;
        mediump float distanceToBox = min(min(distances.x, distances.y), distances.z);
        mediump vec3 offset = position - origin.xyz;
        ray = offset + ray * distanceToBox;
    }
#else
    // Unsigned distances keep parallel axes at positive infinity for rays inside the box.
    vec3 toFace = mix(position - boxMin.xyz, boxMax.xyz - position, step(vec3(0.0), ray));
    vec3 distances = toFace / abs(ray);
    float distanceToBox = min(distances.x, min(distances.y, distances.z));
    ray = position - origin.xyz + ray * distanceToBox;
#endif
#ifdef REFLECTION_PROBE_ROTATION
    ray = rotateProbeVector(vec4(-rotation.xyz, rotation.w), ray);
#endif
#endif
    return ray;
}

float probeWeight(vec3 position, vec4 boxMin, vec4 boxMax)
{
    vec3 weights = min(position - boxMin.xyz, boxMax.xyz - position) / boxMax.w;
    return clamp(min(weights.x, min(weights.y, weights.z)), 0.0, 1.0);
}

PROBE_HALF vec3 decodeProbe(PROBE_HALF vec4 color, PROBE_HALF vec4 hdr)
{
    if (hdr.y > 0.0) {
        color.rgb = pow(color.rgb, vec3(2.2)) / color.a;
    }
    return color.rgb * hdr.x;
}
#endif

PROBE_HALF vec3 glossyEnvironmentReflection(PROBE_HALF vec3 direction, vec3 position, PROBE_HALF float roughness)
{
    roughness = roughness * (1.7 - 0.7 * roughness);
    PROBE_HALF float mip = roughness * MAX_SPECULAR_MIP;
#ifndef USE_REFLECTION_PROBES
    return environmentReflection(direction, mip);
#else
    vec3 position0 = probeSpacePosition(position, _SpecCube0BoxMin, _SpecCube0BoxMax, _SpecCube0Rotation);
    float weight0 = 1.0;
    float weight1 = 0.0;
#ifdef REFLECTION_PROBE_BLENDING
    weight0 = probeWeight(position0, _SpecCube0BoxMin, _SpecCube0BoxMax);
#ifdef SECOND_REFLECTION_PROBE
    vec3 position1 = probeSpacePosition(position, _SpecCube1BoxMin, _SpecCube1BoxMax, _SpecCube1Rotation);
    weight1 = probeWeight(position1, _SpecCube1BoxMin, _SpecCube1BoxMax);
    PROBE_HALF vec3 size0 = _SpecCube0BoxMax.xyz - _SpecCube0BoxMin.xyz;
    PROBE_HALF vec3 size1 = _SpecCube1BoxMax.xyz - _SpecCube1BoxMin.xyz;
    PROBE_HALF float volume0 = dot(size0, size0);
    PROBE_HALF float volume1 = dot(size1, size1);
    PROBE_HALF float volumeDiff = volume0 - volume1;
    float importanceSign = _SpecCube1BoxMin.w;
    if (importanceSign > 0.0 || (importanceSign == 0.0 && volumeDiff < -0.0001)) {
        weight1 = min(weight1, 1.0 - weight0);
    } else if (importanceSign < 0.0 || (importanceSign == 0.0 && volumeDiff > 0.0001)) {
        weight0 = min(weight0, 1.0 - weight1);
    }
#endif
#endif
    float totalWeight = weight0 + weight1;
    weight0 /= max(totalWeight, 1.0);
    weight1 /= max(totalWeight, 1.0);
    PROBE_HALF vec3 result = vec3(0.0);
    if (weight0 > 0.01) {
        PROBE_HALF vec3 ray = boxProjectedDirection(direction, position0, _SpecCube0Position, _SpecCube0BoxMin, _SpecCube0BoxMax, _SpecCube0Rotation);
        PROBE_HALF vec4 color = sampleReflectionCube(_SpecCube0, ray, mip);
        result += weight0 * decodeProbe(color, _SpecCube0Hdr);
    }
#ifdef SECOND_REFLECTION_PROBE
    if (weight1 > 0.01) {
        PROBE_HALF vec3 ray = boxProjectedDirection(direction, position1, _SpecCube1Position, _SpecCube1BoxMin, _SpecCube1BoxMax, _SpecCube1Rotation);
        PROBE_HALF vec4 color = sampleReflectionCube(_SpecCube1, ray, mip);
        result += weight1 * decodeProbe(color, _SpecCube1Hdr);
    }
#endif
    if (totalWeight < 0.99) {
        result += (1.0 - totalWeight) * environmentReflection(direction, mip);
    }
    return result;
#endif
}
#endif
