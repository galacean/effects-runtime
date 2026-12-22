vec3 linearToSRGB(vec3 color) {
    return pow(color, vec3(1.0 / 2.2));
}

vec3 sRGBToLinear(vec3 color) {
    return pow(color, vec3(2.2));
}

vec4 sRGBToLinear(vec4 color) {
    return vec4(sRGBToLinear(color.rgb), color.a);
}

vec3 linearToOutput(vec3 color) {
#ifdef OUTPUT_LINEAR_SPACE
    return color;
#else
    return linearToSRGB(color);
#endif
}

vec3 sRGBToOutput(vec3 color) {
#ifdef OUTPUT_LINEAR_SPACE
    return sRGBToLinear(color);
#else
    return color;
#endif
}
