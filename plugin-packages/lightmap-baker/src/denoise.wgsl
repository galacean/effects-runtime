struct Guide {
  @builtin(position) pixel: vec4f,
  @location(0) world: vec4f,
  @location(1) normal: vec3f,
}

struct GuideOutput {
  @location(0) world: vec4f,
  @location(1) normal: vec4f,
}

@group(0) @binding(0) var<uniform> _jitter: vec2f;

@vertex
fn guide(@location(0) pos: vec4f, @location(1) n: vec4f, @location(2) chart: f32) -> Guide {
  let uv = vec2f(pos.w, 1.0 - n.w);
  return Guide(vec4f(uv * 2.0 - 1.0 + _jitter, 0.0, 1.0), vec4f(pos.xyz, chart), n.xyz);
}

@fragment
fn writeGuide(input: Guide) -> GuideOutput {
  return GuideOutput(vec4f(input.world.xyz, round(input.world.w)), vec4f(normalize(input.normal), 1.0));
}

struct DirectionalGuide {
  @location(0) position: vec4f,
  @location(1) normal: vec4f,
  @location(2) face: vec4f,
}

@vertex
fn guideDirectional(@location(0) pos: vec4f, @location(1) n: vec4f, @builtin(instance_index) material: u32) -> Guide {
  let uv = vec2f(pos.w, 1.0 - n.w);
  return Guide(vec4f(uv * 2.0 - 1.0 + _jitter, 0.0, 1.0), vec4f(pos.xyz, f32(material)), n.xyz);
}

@fragment
fn writeDirectionalGuide(input: Guide) -> DirectionalGuide {
  let dx = dpdx(input.world.xyz);
  let dy = dpdy(input.world.xyz);
  let delta = max(abs(dx), abs(dy));
  let texelSize = max(max(delta.x, delta.y), delta.z) * sqrt(2.0);
  let normal = normalize(input.normal);
  let face = normalize(cross(dx, dy));
  let oriented = select(face, -face, dot(face, normal) < 0.0);
  return DirectionalGuide(input.world, vec4f(normal, 1.0), vec4f(oriented, texelSize));
}

@group(0) @binding(1) var inputMap: texture_2d<f32>;
@group(0) @binding(2) var outputMap: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var positions: texture_2d<f32>;
@group(0) @binding(4) var normals: texture_2d<f32>;
@group(0) @binding(5) var variance: texture_2d<f32>;
@group(0) @binding(6) var<uniform> _step: i32;

fn luminance(color: vec3f) -> f32 {
  return dot(color, vec3f(0.2126, 0.7152, 0.0722));
}

@compute @workgroup_size(8, 8)
fn prepare(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(textureDimensions(inputMap));
  let p = vec2i(id.xy);
  if (any(p >= size)) {
    return;
  }
  let color = textureLoad(inputMap, p, 0);
  var deviation = -1.0;
  if (color.a > 0.0) {
    if (textureDimensions(variance).x == 1u) {
      deviation = 0.05 * luminance(color.rgb);
    } else if (textureLoad(variance, p, 0).x >= 0.0) {
      let chart = textureLoad(positions, p, 0).w;
      var sum = vec2f(0.0);
      for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
          let q = clamp(p + vec2i(x,y), vec2i(0), size - 1);
          let v = textureLoad(variance, q, 0).x;
          if (v >= 0.0 && textureLoad(positions, q, 0).w == chart) {
            sum += vec2f(v, 1.0) * f32((2 - abs(x)) * (2 - abs(y)));
          }
        }
      }
      deviation = sqrt(sum.x / max(sum.y, 1e-6));
    }
  }
  textureStore(outputMap, p, vec4f(color.rgb, deviation));
}

// Weighted local plane fit with a regularizer on both slopes. Propagate
// variance using the squared coefficients of the same fit.
@compute @workgroup_size(8, 8)
fn fitPlane(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(textureDimensions(inputMap));
  let p = vec2i(id.xy);
  if (any(p >= size)) {
    return;
  }
  let center = textureLoad(inputMap, p, 0);
  let surface = textureLoad(positions, p, 0);
  if (center.a < 0.0 || surface.w <= 0.0) {
    textureStore(outputMap, p, center);
    return;
  }
  let n = textureLoad(normals, p, 0).xyz;
  let luma = luminance(center.rgb);
  let scale = 1.0 / (3.0 * center.a + 1e-6);
  var moments = vec3f(0.0);
  var spread = vec3f(0.0);
  var noise = vec3f(0.0);
  var noiseSpread = vec3f(0.0);
  var sum = vec3f(0.0);
  var sumX = vec3f(0.0);
  var sumY = vec3f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let q = p + vec2i(x,y) * _step;
      if (any(q < vec2i(0)) || any(q >= size)) {
        continue;
      }
      let other = textureLoad(positions, q, 0);
      let value = textureLoad(inputMap, q, 0);
      if (other.w != surface.w || value.a < 0.0) {
        continue;
      }
      let offset = other.xyz - surface.xyz;
      let plane = abs(dot(n, offset)) / (length(offset) + 1e-9);
      let similarity = pow(max(dot(n, textureLoad(normals, q, 0).xyz), 0.0), 64.0);
      let difference = abs(luminance(value.rgb) - luma) * scale;
      let kernel = f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
      let weight = similarity * exp(-(plane / 0.2 + difference)) * kernel;
      let v = weight * weight * (value.a * value.a);
      let first = vec3f(1.0, f32(x), f32(y));
      let second = first.yyz * first.yzz;
      moments += weight * first;
      spread += weight * second;
      noise += v * first;
      noiseSpread += v * second;
      sum += value.rgb * weight;
      sumX += value.rgb * (weight * first.y);
      sumY += value.rgb * (weight * first.z);
    }
  }
  let ridge = moments.x * 0.1;
  let b = moments.y;
  let c = moments.z;
  let d = spread.x + ridge;
  let e = spread.y;
  let f = spread.z + ridge;
  let cofactors = vec3f(d * f - e * e, c * e - b * f, b * e - c * d);
  let row = cofactors / dot(moments, cofactors);
  let color = max(sum * row.x + sumX * row.y + sumY * row.z, vec3f(0.0));
  let v = dot(row * row, vec3f(noise.x, noiseSpread.xz))
    + 2.0 * dot(row.xxy * row.yzz, vec3f(noise.yz, noiseSpread.y));
  textureStore(outputMap, p, vec4f(color, sqrt(max(v, 0.0))));
}

@compute @workgroup_size(8, 8)
fn resolve(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(textureDimensions(inputMap));
  let p = vec2i(id.xy);
  if (any(p >= size)) {
    return;
  }
  let center = textureLoad(inputMap, p, 0);
  if (center.a >= 0.0) {
    textureStore(outputMap, p, vec4f(center.rgb, 1.0));
    return;
  }
  var sum = vec4f(0.0);
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let value = textureLoad(inputMap, clamp(p + vec2i(x, y), vec2i(0), size - 1), 0);
      if (value.a >= 0.0) {
        sum += vec4f(value.rgb, 1.0);
      }
    }
  }
  textureStore(outputMap, p, vec4f(select(center.rgb, sum.rgb / sum.a, sum.a > 0.0), 0.0));
}
