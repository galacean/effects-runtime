precision highp float;

attribute vec2 a_Position;
uniform mat4 _InverseViewProjection;

varying vec3 v_NearPoint;
varying vec3 v_FarPoint;

void main() {
    vec4 nearPoint = _InverseViewProjection * vec4(a_Position, -1.0, 1.0);
    vec4 farPoint = _InverseViewProjection * vec4(a_Position, 1.0, 1.0);

    v_NearPoint = nearPoint.xyz / nearPoint.w;
    v_FarPoint = farPoint.xyz / farPoint.w;
    gl_Position = vec4(a_Position, 0.0, 1.0);
}
