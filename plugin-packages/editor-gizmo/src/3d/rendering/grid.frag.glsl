#extension GL_OES_standard_derivatives : enable
#extension GL_EXT_frag_depth : enable

precision highp float;

uniform mat4 effects_MatrixVP;
uniform vec4 _GridColor;

varying vec3 v_NearPoint;
varying vec3 v_FarPoint;

float gridCoverage(vec2 position, float cellSize) {
    vec2 coordinates = position / cellSize;
    vec2 distanceToLine = abs(fract(coordinates - 0.5) - 0.5) / fwidth(coordinates);

    return 1.0 - min(min(distanceToLine.x, distanceToLine.y), 1.0);
}

void main() {
    vec3 direction = v_FarPoint - v_NearPoint;

    // A parallel ray cannot intersect the world-space floor.
    if (direction.y == 0.0) { discard; }
    float t = -v_NearPoint.y / direction.y;

    if (t <= 0.0 || t >= 1.0) { discard; }
    vec3 worldPosition = v_NearPoint + direction * t;
    vec2 floorPosition = worldPosition.xz;
    float pixelSize = max(length(dFdx(floorPosition)), length(dFdy(floorPosition)));
    float level = log(max(pixelSize * 8.0, 1.0)) / log(10.0);
    float cellSize = pow(10.0, floor(level));
    float fineGrid = gridCoverage(floorPosition, cellSize) * (1.0 - fract(level));
    float coarseGrid = gridCoverage(floorPosition, cellSize * 10.0);
    float horizonFade = smoothstep(0.0, 0.02, abs(direction.y) / length(direction));
    float alpha = max(fineGrid, coarseGrid) * horizonFade * _GridColor.a;
    vec4 clipPosition = effects_MatrixVP * vec4(worldPosition, 1.0);

    gl_FragDepthEXT = clipPosition.z / clipPosition.w * 0.5 + 0.5;
    gl_FragColor = vec4(_GridColor.rgb, alpha);
}
