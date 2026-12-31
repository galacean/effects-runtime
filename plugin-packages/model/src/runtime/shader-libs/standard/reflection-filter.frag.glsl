#ifdef USE_TEX_LOD
#extension GL_EXT_shader_texture_lod : enable
#endif

#ifdef PROBE_BLUR
precision mediump float;
#else
precision highp float;
#endif

uniform mediump samplerCube _MainTex;
#ifdef USE_TEX_LOD
uniform float _Level;
#endif
uniform highp mat4 _FaceToWorld;
varying highp vec2 uv;

vec4 sampleLevel(vec3 direction)
{
#ifdef USE_TEX_LOD
    return textureCubeLodEXT(_MainTex, direction, _Level);
#else
    return textureCube(_MainTex, direction);
#endif
}

#ifdef PROBE_BLUR
uniform float _Texel;

// Continue a tap past a cube edge along the adjacent face.
vec3 foldTap(vec3 tap, vec3 face)
{
    vec3 edge = clamp(tap, -1.0, 1.0);
    vec3 excess = abs(tap - edge);
    return edge - face * max(max(excess.x, excess.y), excess.z);
}
#elif !defined(USE_TEX_LOD)
uniform mediump samplerCube _NextLevel;
uniform float _Fraction;
#endif

void main()
{
    mat3 basis = mat3(_FaceToWorld);
    vec2 coord = uv * 2.0 - 1.0;
    vec3 ray = basis * vec3(coord, -1.0);
#ifdef PROBE_BLUR
    vec3 face = -basis[2];
    vec3 u = face.zxy * _Texel;
    vec3 v = face.yzx * _Texel;
    float w = 1.0 / sqrt(1.0 + dot(coord, coord));
    mediump vec3 d = vec3(1.0, 3.0, 5.0) * (w * w * w);
    mediump vec3 c = exp(-d * d);
    mediump vec3 sum = vec3(0.0);
    mediump float total = 0.0;
    for (int y = 2; y >= 0; y--) {
        for (int iy = 0; iy < 2; iy++) {
            mediump float fy = (float(iy) * 2.0 - 1.0) * (float(y) + 0.5);
            mediump vec3 dy = fy * v;
            for (int x = 2; x >= 0; x--) {
                mediump vec3 dx = (float(x) + 0.5) * u;
                mediump vec3 rgb = sampleLevel(foldTap(ray - dx + dy, face)).rgb;
                rgb += sampleLevel(foldTap(ray + dx + dy, face)).rgb;
                mediump float weight = c[x] * c[y];
                sum += rgb * weight;
                total += weight * 2.0;
            }
        }
    }
    gl_FragColor = vec4(sum / total, 1.0);
#else
    vec4 color = sampleLevel(ray);
#ifndef USE_TEX_LOD
    if (_Fraction > 0.0) {
        color = mix(color, textureCube(_NextLevel, ray), _Fraction);
    }
#endif
    gl_FragColor = vec4(color.rgb, 1.0);
#endif
}
