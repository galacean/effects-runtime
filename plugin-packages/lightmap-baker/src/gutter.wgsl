@group(0) @binding(0) var above: texture_2d<f32>;
@group(0) @binding(1) var result: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var below: texture_2d<f32>;
@group(0) @binding(3) var bilinear: sampler;

fn average(p: vec2u) -> vec4f {
  let size = textureDimensions(result);
  let sourceSize = textureDimensions(above);
  let start = p * sourceSize / size;
  let end = (p + 1u) * sourceSize / size;
  var sum = vec4f(0.0);
  for (var y = start.y; y < end.y; y++) {
    for (var x = start.x; x < end.x; x++) {
      let value = textureLoad(above, vec2u(x, y), 0);
      if (value.a > 0.0) {
        sum += vec4f(value.rgb, 1.0);
      }
    }
  }
  return sum / max(1.0, sum.a);
}

@compute @workgroup_size(8, 8)
fn push(@builtin(global_invocation_id) id: vec3u) {
  if (all(id.xy < textureDimensions(result))) {
    textureStore(result, id.xy, average(id.xy));
  }
}

@compute @workgroup_size(8, 8)
fn pull(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(result);
  if (all(id.xy < size)) {
    var value = average(id.xy);
    if (value.a == 0.0) {
      let center = vec2f(id.xy) + 0.5;
      if (all(size == textureDimensions(above))) {
        value = vec4f(textureSampleLevel(below, bilinear, center / vec2f(size), 0.0).rgb, 0.0);
      } else {
        let extent = vec2i(textureDimensions(below));
        let pos = center * (vec2f(extent) / vec2f(size)) - 0.5;
        let base = vec2i(floor(pos));
        let f = fract(pos);
        let lo = clamp(base, vec2i(0), extent - 1);
        let hi = clamp(base + 1, vec2i(0), extent - 1);
        let a = mix(textureLoad(below, lo, 0), textureLoad(below, vec2i(hi.x, lo.y), 0), f.x);
        let b = mix(textureLoad(below, vec2i(lo.x, hi.y), 0), textureLoad(below, hi, 0), f.x);
        value = vec4f(mix(a.rgb, b.rgb, f.y), 0.0);
      }
    }
    textureStore(result, id.xy, value);
  }
}
