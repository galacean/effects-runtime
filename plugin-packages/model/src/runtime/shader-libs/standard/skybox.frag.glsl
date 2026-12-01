precision highp float;
uniform samplerCube _SkyCubemap;
varying vec3 v_CameraDir;

void main() {
    gl_FragColor = vec4(textureCube(_SkyCubemap, normalize(v_CameraDir)).rgb, 1.0);
}
