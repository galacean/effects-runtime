precision highp float;

varying vec2 vTex;

uniform highp sampler2D _MainTex;
uniform highp sampler2D _SceneColor;
uniform highp sampler2D _SelectionDepth;
uniform highp sampler2D _SceneDepth;
uniform vec2 _PixelSize;
uniform vec3 _OutlineColor;

struct SelectionPixel {
    vec3 id;
    float coverage;
    float visible;
};

SelectionPixel readSelection(vec2 uv) {
    SelectionPixel pixel;
    pixel.id = vec3(0.0);
    pixel.coverage = 0.0;
    pixel.visible = 0.0;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) {
        return pixel;
    }
    vec4 selection = texture2D(_MainTex, uv);
    pixel.coverage = selection.a;
    if (selection.a > 0.0) {
        pixel.id = floor(selection.rgb / selection.a * 255.0 + 0.5);
        float selectedDepth = texture2D(_SelectionDepth, uv).r;
        float sceneDepth = texture2D(_SceneDepth, uv).r;
        // Allow two depth-24 quantization steps on matching scene surfaces.
        float depthBias = 2.0 / 16777216.0;
        pixel.visible = 1.0 - smoothstep(depthBias, depthBias * 2.0, selectedDepth - sceneDepth);
    }
    return pixel;
}

float objectCoverage(SelectionPixel pixel, vec3 id) {
    return all(equal(pixel.id, id)) ? pixel.coverage : 0.0;
}

vec3 srgbToLinear(vec3 color) {
    vec3 low = color / 12.92;
    vec3 high = pow((color + 0.055) / 1.055, vec3(2.4));
    return mix(low, high, step(vec3(0.04045), color));
}

vec3 linearToSrgb(vec3 color) {
    return min(color * 12.92,
        pow(max(color, vec3(0.00313067)), vec3(1.0 / 2.4)) * 1.055 - 0.055);
}

void main() {
    vec4 scene = texture2D(_SceneColor, vTex);
    SelectionPixel a = readSelection(vTex + vec2(1.0, 1.0) * _PixelSize);
    SelectionPixel b = readSelection(vTex + vec2(-1.0, -1.0) * _PixelSize);
    SelectionPixel c = readSelection(vTex + vec2(1.0, -1.0) * _PixelSize);
    SelectionPixel d = readSelection(vTex + vec2(-1.0, 1.0) * _PixelSize);
    SelectionPixel reference = a;
    if (b.coverage > reference.coverage) { reference = b; }
    if (c.coverage > reference.coverage) { reference = c; }
    if (d.coverage > reference.coverage) { reference = d; }
    vec4 coverage = vec4(
        objectCoverage(a, reference.id), objectCoverage(b, reference.id),
        objectCoverage(c, reference.id), objectCoverage(d, reference.id)
    );
    float edge = max(max(coverage.x, coverage.y), max(coverage.z, coverage.w))
        - min(min(coverage.x, coverage.y), min(coverage.z, coverage.w));
    if (edge <= 0.0) {
        gl_FragColor = scene;
        return;
    }

    float visible = step(0.5, max(max(a.visible, b.visible), max(c.visible, d.visible)));
    float pattern = mod(floor(gl_FragCoord.x * 0.5) + floor(gl_FragCoord.y * 0.5), 2.0) * 0.6;
    float occludedAlpha = mix(0.2, 1.0, pattern);
    float occlusion = mix(occludedAlpha, 1.0, visible);
    float outlineAlpha = edge * occlusion;

    vec3 sceneLinear = vec3(0.0);
    // Framebuffer colors are premultiplied; decode before compositing in linear light.
    if (scene.a > 0.0) {
        sceneLinear = srgbToLinear(scene.rgb / scene.a) * scene.a;
    }
    // Geometric coverage changes opacity only. Occlusion also dims the outline color.
    float alpha = outlineAlpha + scene.a * (1.0 - outlineAlpha);
    vec3 color = mix(sceneLinear, _OutlineColor * occlusion, outlineAlpha);
    gl_FragColor = vec4(linearToSrgb(color / alpha) * alpha, alpha);
}
