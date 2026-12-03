precision highp float;

attribute vec3 a_Position;
#ifdef GIZMO_ICON
attribute vec2 a_UV1;
varying vec2 v_UV;
#endif

uniform mat4 effects_ObjectToWorld;
uniform mat4 effects_MatrixVP;
uniform vec4 _EditorTransform;

void main() {
    vec4 position = effects_MatrixVP * effects_ObjectToWorld * vec4(a_Position, 1.0);
    position.xy = position.xy * _EditorTransform.xy + _EditorTransform.zw * position.w;
    gl_Position = position;
#ifdef GIZMO_ICON
    v_UV = vec2(a_UV1.x, 1.0 - a_UV1.y);
#endif
}
