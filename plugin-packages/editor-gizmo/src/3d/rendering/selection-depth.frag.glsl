precision highp float;

uniform vec3 _SelectionId;

void main() {
    gl_FragColor = vec4(_SelectionId, 1.0);
}
