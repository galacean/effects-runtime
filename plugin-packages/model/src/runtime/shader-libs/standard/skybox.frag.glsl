precision highp float;

#include "../../../../../../packages/effects-core/src/shader/color-space.glsl"

uniform mediump samplerCube _SkyCubemap;
uniform float _BackgroundIntensity;

varying vec3 v_CameraDir;

void main()
{
    vec4 sampleColor = textureCube(_SkyCubemap, normalize(v_CameraDir));

#ifdef SKY_RGBD
    vec3 color = pow(sampleColor.rgb, vec3(2.2)) / sampleColor.a;
#elif defined(SKY_GAMMA)
    vec3 color = sRGBToLinear(sampleColor.rgb);
#else
    vec3 color = sampleColor.rgb;
#endif

    color = linearToOutput(color * _BackgroundIntensity);
    gl_FragColor = vec4(color, 1.0);
}
