struct Texel {
  pixel: u32,
  start: u32,
  count: u32,
}

struct Constraint {
  corners: array<u32, 8>,
  fraction: vec4f,
  weight: f32,
}

struct Value {
  initial: vec4f,
  color: vec4f,
  low: vec4f,
  high: vec4f,
}

@group(0) @binding(0) var<storage, read> texels: array<Texel>;
@group(0) @binding(1) var<storage, read> constraints: array<Constraint>;
@group(0) @binding(2) var<storage, read> entries: array<u32>;
@group(0) @binding(3) var<storage, read_write> values: array<Value>;
@group(0) @binding(4) var<storage, read_write> residuals: array<vec4f>;
@group(0) @binding(5) var source: texture_2d<f32>;
@group(0) @binding(6) var outputMap: texture_storage_2d<rgba16float, write>;

fn coefficient(f: vec4f, k: u32) -> f32 {
  let uv = select(f.xy, f.zw, k >= 4u);
  return select(1.0 - uv.x, uv.x, (k & 1u) != 0u) * select(1.0 - uv.y, uv.y, (k & 2u) != 0u);
}

fn bilinear(i: u32, side: u32) -> vec3f {
  var sum = vec3f(0.0);
  for (var j = 0u; j < 4u; j++) {
    let k = side * 4u + j;
    let index = constraints[i].corners[k];
    sum += values[index].color.rgb * coefficient(constraints[i].fraction, k);
  }
  return sum;
}

@compute @workgroup_size(64)
fn initialize(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&texels)) {
    return;
  }
  let p = texels[id.x].pixel;
  let size = textureDimensions(source).x;
  let color = textureLoad(source, vec2u(p % size, p / size), 0);
  let value = vec4f(color.rgb, select(0.002, 0.02, color.a > 0.0));
  values[id.x].initial = value;
  values[id.x].color = value;
}

@compute @workgroup_size(64)
fn limits(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&texels)) {
    return;
  }
  let t = texels[id.x];
  var low = vec3f(1e30);
  var high = vec3f(0.0);
  for (var j = t.start; j < t.start + t.count; j++) {
    let i = entries[j] >> 3u;
    let a = bilinear(i, 0u);
    let b = bilinear(i, 1u);
    low = min(low, min(a, b));
    high = max(high, max(a, b));
  }
  values[id.x].low = vec4f(low, 0.0);
  values[id.x].high = vec4f(high, 0.0);
}

@compute @workgroup_size(64)
fn residual(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i < arrayLength(&constraints)) {
    let weight = constraints[i].weight;
    let difference = bilinear(i, 0u) - bilinear(i, 1u);
    residuals[i] = vec4f(difference * weight, weight);
  }
}

@compute @workgroup_size(64)
fn solve(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&texels)) {
    return;
  }
  let t = texels[id.x];
  let v = values[id.x];
  var gradient = (v.color.rgb - v.initial.rgb) * v.initial.a;
  var diagonal = v.initial.a;
  for (var j = t.start; j < t.start + t.count; j++) {
    let i = entries[j] >> 3u;
    let k = entries[j] & 7u;
    let c = coefficient(constraints[i].fraction, k) * select(1.0, -1.0, k >= 4u);
    gradient += residuals[i].rgb * c;
    diagonal += abs(c) * residuals[i].a * 2.0;
  }
  let result = clamp(v.color.rgb - gradient * 0.8 / diagonal, v.low.rgb, v.high.rgb);
  values[id.x].color = vec4f(result, 1.0);
}

@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&texels)) {
    let p = texels[id.x].pixel;
    let size = textureDimensions(outputMap).x;
    textureStore(outputMap, vec2u(p % size, p / size), values[id.x].color);
  }
}
