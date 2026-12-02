precision highp float;

#include <tone-mapping.frag.glsl>

uniform samplerCube _SkyCubemap;

varying vec3 v_CameraDir;

void main()
{
    vec4 sampleColor = textureCube(_SkyCubemap, normalize(v_CameraDir));

#ifdef SKY_RGBD
    vec3 color = pow(sampleColor.rgb, vec3(2.2)) / sampleColor.a;
#else
    vec3 color = sampleColor.rgb;
#endif

    color = toneMap(color);
    gl_FragColor = vec4(color, 1.0);
}
