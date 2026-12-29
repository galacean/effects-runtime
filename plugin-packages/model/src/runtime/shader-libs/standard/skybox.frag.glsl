precision highp float;

#include "../../../../../../packages/effects-core/src/shader/color-space.glsl"
#define PROBE_HALF highp
#include "./environment-decode.glsl"

uniform mediump samplerCube _SkyCubemap;
uniform vec4 _SkyCubemap_HDR;
uniform float _BackgroundIntensity;

varying vec3 v_CameraDir;

void main()
{
    vec4 sampleColor = textureCube(_SkyCubemap, normalize(v_CameraDir));
    vec3 color = decodeHDREnvironment(sampleColor, _SkyCubemap_HDR);

    color = linearToOutput(color * _BackgroundIntensity);
    gl_FragColor = vec4(color, 1.0);
}
