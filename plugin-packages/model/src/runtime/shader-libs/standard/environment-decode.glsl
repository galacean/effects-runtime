PROBE_HALF vec3 decodeHDREnvironment(PROBE_HALF vec4 color, PROBE_HALF vec4 hdr)
{
    if (hdr.y > 0.0) {
        color.rgb = pow(color.rgb, vec3(2.2)) / color.a;
    } else if (hdr.z > 0.0) {
        color.rgb = sRGBToLinear(color.rgb);
    }
    return color.rgb * hdr.x;
}
