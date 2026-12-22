precision highp float;

uniform sampler2D _MainTex;

varying vec2 uv;

void main()
{
    vec4 rgbd = texture2D(_MainTex, uv);
    vec3 linearColor = pow(rgbd.rgb, vec3(2.2)) / rgbd.a;

    gl_FragColor = vec4(linearColor, 1.0);
}
