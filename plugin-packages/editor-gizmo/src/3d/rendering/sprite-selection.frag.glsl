precision highp float;

varying vec4 vColor;
varying vec2 vTexCoord;
varying vec3 vParams;

uniform sampler2D _MainTex;
uniform vec3 u_SelectionId;

void main() {
    vec4 texel;
#ifdef TRANSPARENT_VIDEO
    texel = texture2D(_MainTex, vec2(vTexCoord.x * 0.5, vTexCoord.y));
    texel.a = texture2D(_MainTex, vec2(vTexCoord.x * 0.5 + 0.5, vTexCoord.y)).r;
    texel.rgb /= max(texel.a, 1e-5);
#else
    texel = texture2D(_MainTex, vTexCoord);
#endif
    float alpha = texel.a * vColor.a;
    float mode = floor(vParams.y + 0.5);
    if (mode == 2.0) {
        alpha = dot(texel.rgb * vColor.rgb * alpha, vec3(0.33333333));
    } else if (mode == 3.0) {
        alpha *= texel.r;
    }
    if (alpha < 0.04) { discard; }
    gl_FragColor = vec4(u_SelectionId, 1.0);
}
