precision mediump float;

uniform vec3 _Color;
#ifdef GIZMO_ICON
uniform sampler2D _Icon;
varying vec2 v_UV;
#endif

void main() {
    vec4 color = vec4(_Color, 1.0);
#ifdef GIZMO_ICON
    color *= texture2D(_Icon, v_UV);
    if (color.a < 0.3) { discard; }
#endif
    gl_FragColor = color;
}
