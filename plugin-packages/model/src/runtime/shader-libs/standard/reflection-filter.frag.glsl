#ifdef USE_TEX_LOD
#extension GL_EXT_shader_texture_lod : enable
#endif

#if defined(USE_TEX_LOD) && defined(PROBE_BLUR)
precision mediump float;
#else
precision highp float;
#endif

#ifdef USE_TEX_LOD
uniform mediump samplerCube _MainTex;
uniform float _Level;
#else
uniform highp samplerCube _MainTex;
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

#ifndef USE_TEX_LOD
mediump vec4 samplePair(vec3 a, vec3 b)
{
    return max(sampleLevel(a), vec4(0.0)) + max(sampleLevel(b), vec4(0.0));
}

void addRow(inout mediump vec4 sum, inout mediump float total, mediump vec3 weights,
            mediump vec4 inner, mediump vec4 middle, mediump vec4 outer)
{
    total += dot(weights, vec3(2.0));
    sum += weights.z * outer;
    sum += weights.x * inner + weights.y * middle;
}

void outerRow(inout mediump vec4 sum, inout mediump float total, mediump vec3 weights,
              vec3 row, vec3 u, vec3 face)
{
    vec3 center = foldTap(row, face);
    addRow(sum, total, weights,
        samplePair(center - 0.5 * u, center + 0.5 * u),
        samplePair(foldTap(row - 1.5 * u, face), foldTap(row + 1.5 * u, face)),
        samplePair(foldTap(row - 2.5 * u, face), foldTap(row + 2.5 * u, face)));
}
#endif
#elif !defined(USE_TEX_LOD)
uniform highp samplerCube _NextLevel;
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
#ifdef USE_TEX_LOD
    float w = 1.0 / sqrt(1.0 + dot(coord, coord));
#else
    mediump float w = inversesqrt(1.0 + dot(coord, coord));
#endif
    mediump vec3 d = vec3(1.0, 3.0, 5.0) * (w * w * w);
    mediump vec3 c = exp(-d * d);
#ifdef USE_TEX_LOD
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
    mediump vec4 sum = vec4(0.0);
    mediump float total = 0.0;

    outerRow(sum, total, c * c.z, ray - 2.5 * v, u, face);
    outerRow(sum, total, c * c.y, ray - 1.5 * v, u, face);
    // Fold the columns before applying the half-texel offsets of the central rows.
    vec3 left = foldTap(ray - 1.5 * u, face);
    vec3 right = foldTap(ray + 1.5 * u, face);
    vec3 farLeft = foldTap(ray - 2.5 * u, face);
    vec3 farRight = foldTap(ray + 2.5 * u, face);
    vec3 halfV = 0.5 * v;
    addRow(sum, total, c * c.x,
        samplePair(ray - 0.5 * u - halfV, ray + 0.5 * u - halfV),
        samplePair(left - halfV, right - halfV), samplePair(farLeft - halfV, farRight - halfV));
    addRow(sum, total, c * c.x,
        samplePair(ray - 0.5 * u + halfV, ray + 0.5 * u + halfV),
        samplePair(left + halfV, right + halfV), samplePair(farLeft + halfV, farRight + halfV));
    outerRow(sum, total, c * c.y, ray + 1.5 * v, u, face);
    outerRow(sum, total, c * c.z, ray + 2.5 * v, u, face);
    gl_FragColor = sum / total;
#endif
#else
    vec4 color = sampleLevel(ray);
#ifdef USE_TEX_LOD
    gl_FragColor = vec4(color.rgb, 1.0);
#else
    if (_Fraction > 0.0) {
        color = mix(color, textureCube(_NextLevel, ray), _Fraction);
    }
    gl_FragColor = color;
#endif
#endif
}
