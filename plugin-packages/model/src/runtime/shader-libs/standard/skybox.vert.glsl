precision highp float;
attribute vec3 aPos;
uniform mat4 _InvViewProjectionMatrix;
varying vec3 v_CameraDir;

void main() {
    vec4 farPoint = vec4(aPos.xy, 1.0, 1.0);
    v_CameraDir = (_InvViewProjectionMatrix * farPoint).xyz;
    gl_Position = farPoint;
}
