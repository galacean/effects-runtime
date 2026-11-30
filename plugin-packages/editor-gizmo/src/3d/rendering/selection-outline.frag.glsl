precision highp float;

varying vec2 vTex;

uniform highp sampler2D _MainTex;
uniform highp sampler2D u_SelectionDepth;
uniform highp sampler2D u_SceneDepth;
uniform vec2 u_PixelSize;
uniform vec3 u_OutlineColor;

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
        float selectedDepth = texture2D(u_SelectionDepth, uv).r;
        float sceneDepth = texture2D(u_SceneDepth, uv).r;
        // Allow two depth-24 quantization steps on matching scene surfaces.
        float depthBias = 2.0 / 16777216.0;
        pixel.visible = 1.0 - smoothstep(depthBias, depthBias * 2.0, selectedDepth - sceneDepth);
    }
    return pixel;
}

float objectCoverage(SelectionPixel pixel, vec3 id) {
    return all(equal(pixel.id, id)) ? pixel.coverage : 0.0;
}

void main() {
    SelectionPixel a = readSelection(vTex + vec2(1.0, 1.0) * u_PixelSize);
    SelectionPixel b = readSelection(vTex + vec2(-1.0, -1.0) * u_PixelSize);
    SelectionPixel c = readSelection(vTex + vec2(1.0, -1.0) * u_PixelSize);
    SelectionPixel d = readSelection(vTex + vec2(-1.0, 1.0) * u_PixelSize);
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
    if (edge <= 0.0) { discard; }

    float visible = max(max(a.visible, b.visible), max(c.visible, d.visible));
    float pattern = mod(floor(gl_FragCoord.x * 0.5) + floor(gl_FragCoord.y * 0.5), 2.0) * 0.6;
    float occludedAlpha = mix(0.2, 1.0, pattern);
    gl_FragColor = vec4(u_OutlineColor, edge * mix(occludedAlpha, 1.0, visible));
}
