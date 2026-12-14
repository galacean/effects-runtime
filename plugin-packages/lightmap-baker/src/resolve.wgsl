@group(0) @binding(0) var accumulation: texture_2d<f32>;
@group(0) @binding(1) var result: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var moments: texture_2d<f32>;
@group(0) @binding(3) var variance: texture_storage_2d<r32float, write>;

fn resolve(p: vec2i) -> f32 {
  let size = vec2i(textureDimensions(accumulation));
  var value = textureLoad(accumulation, p, 0);
  let count = value.a;
  if (count == 0.0) {
    for (var x = -2; x <= 2; x++) {
      for (var y = -2; y <= 2; y++) {
        let q = clamp(p + vec2i(x, y), vec2i(0), size - 1);
        let neighbor = textureLoad(accumulation, q, 0);
        if (neighbor.a > 0.0) {
          value += vec4f(neighbor.rgb / neighbor.a, 1.0);
        }
      }
    }
  }
  textureStore(result, p, vec4f(value.rgb / max(value.a, 1e-4), select(0.0, 1.0, count > 0.0)));
  return count;
}

@compute @workgroup_size(8, 8)
fn normalizeColor(@builtin(global_invocation_id) id: vec3u) {
  if (all(id.xy < textureDimensions(accumulation))) {
    resolve(vec2i(id.xy));
  }
}

@compute @workgroup_size(8, 8)
fn estimateVariance(@builtin(global_invocation_id) id: vec3u) {
  if (all(id.xy < textureDimensions(accumulation))) {
    let count = resolve(vec2i(id.xy));
    let m = textureLoad(moments, id.xy, 0).rg / max(count, 1.0);
    let v = max(m.y - m.x * m.x, 0.0) / max(1.0, count - 1.0);
    textureStore(variance, id.xy, vec4f(select(-1.0, v, count > 0.0)));
  }
}
