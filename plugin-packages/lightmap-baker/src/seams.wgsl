const taps = filterWidth * filterWidth;
const cornersPerConstraint = 2u * taps;

struct Texel {
  pixel: u32,
  start: u32,
  count: u32,
}

struct Constraint {
  corners: array<u32, cornersPerConstraint>,
  fraction: vec4f,
  weight: f32,
}

struct Value {
  initial: vec3f,
  weight: f32,
  low: vec3f,
  scale: f32,
  high: vec3f,
}

@group(0) @binding(0) var<storage, read> texels: array<Texel>;
@group(0) @binding(1) var<storage, read> constraints: array<Constraint>;
@group(0) @binding(2) var<storage, read> entries: array<u32>;
@group(0) @binding(3) var<storage, read_write> colors: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> residuals: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> values: array<Value>;
@group(0) @binding(6) var source: texture_2d<f32>;
@group(0) @binding(7) var outputMap: texture_storage_2d<rgba16float, write>;

fn coefficient(f: vec4f, k: u32) -> f32 {
  let uv = select(f.xy, f.zw, k >= taps);
  if (filterWidth == 2u) {
    return select(1.0 - uv.x, uv.x, (k & 1u) != 0u) * select(1.0 - uv.y, uv.y, (k & 2u) != 0u);
  }
  // Expand the four bilinear reads in sampleLightmap into their B-spline weights.
  let inv = 1.0 - uv;
  let w0 = inv * inv * inv / 6.0;
  let w1 = (uv * uv * (3.0 * uv - 6.0) + 4.0) / 6.0;
  let w3 = uv * uv * uv / 6.0;
  let w2 = 1.0 - w0 - w1 - w3;
  let x = vec4f(w0.x, w1.x, w2.x, w3.x);
  let y = vec4f(w0.y, w1.y, w2.y, w3.y);
  return x[k & 3u] * y[(k >> 2u) & 3u];
}

fn loadTexel(index: u32) -> vec4f {
  let p = texels[index].pixel;
  let size = textureDimensions(source).x;
  return textureLoad(source, vec2u(p % size, p / size), 0);
}

// Only covered corners constrain the color range. Empty corners can contain
// black irradiance or the neutral encoding of a direction coefficient.
fn coveredSample(i: u32, side: u32) -> vec4f {
  var sum = vec4f(0.0);
  for (var j = 0u; j < taps; j++) {
    let k = side * taps + j;
    let color = loadTexel(constraints[i].corners[k]);
    sum += vec4f(color.rgb, 1.0) * color.a * coefficient(constraints[i].fraction, k);
  }
  return sum;
}

// Compute the covered range once per sample instead of once per corner.
@compute @workgroup_size(64)
fn gather(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i < arrayLength(&constraints)) {
    residuals[2u * i] = coveredSample(i, 0u);
    residuals[2u * i + 1u] = coveredSample(i, 1u);
  }
}

@compute @workgroup_size(64)
fn initialize(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&texels)) {
    return;
  }
  let t = texels[id.x];
  let texel = loadTexel(id.x);
  // The wider footprint also reaches lit texels inside the chart. Keep them
  // closer to their measured values and let the gutter absorb more correction.
  let coveredWeight = select(0.02, 0.2, filterWidth == 4u);
  let weight = select(0.002, coveredWeight, texel.a > 0.0);
  var diagonal = weight;
  var low = vec3f(1e30);
  var high = vec3f(0.0);
  var covered = false;
  for (var j = t.start; j < t.start + t.count; j++) {
    let i = entries[j] / cornersPerConstraint;
    let k = entries[j] % cornersPerConstraint;
    diagonal += coefficient(constraints[i].fraction, k) * constraints[i].weight * 2.0;
    for (var side = 0u; side < 2u; side++) {
      let sample = residuals[2u * i + side];
      if (sample.a > 0.0) {
        let color = sample.rgb / sample.a;
        low = min(low, color);
        high = max(high, color);
        covered = true;
      }
    }
  }
  if (filterWidth == 4u && texel.a > 0.0) {
    low = min(low, texel.rgb);
    high = max(high, texel.rgb);
  }
  if (!covered) {
    low = texel.rgb;
    high = texel.rgb;
  }
  let initial = select((low + high) * 0.5, texel.rgb, texel.a > 0.0);
  values[id.x] = Value(initial, weight, low, 0.8 / diagonal, high);
  colors[id.x] = vec4f(initial, select(0.0, 1.0, covered));
}

fn sampleSide(i: u32, side: u32) -> vec3f {
  var sum = vec3f(0.0);
  for (var j = 0u; j < taps; j++) {
    let k = side * taps + j;
    let index = constraints[i].corners[k];
    sum += colors[index].rgb * coefficient(constraints[i].fraction, k);
  }
  return sum;
}

@compute @workgroup_size(64)
fn residual(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i < arrayLength(&constraints)) {
    residuals[i] = vec4f((sampleSide(i, 0u) - sampleSide(i, 1u)) * constraints[i].weight, 0.0);
  }
}

@compute @workgroup_size(64)
fn solve(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&texels)) {
    return;
  }
  let t = texels[id.x];
  let v = values[id.x];
  let color = colors[id.x];
  var gradient = (color.rgb - v.initial) * v.weight;
  for (var j = t.start; j < t.start + t.count; j++) {
    let i = entries[j] / cornersPerConstraint;
    let k = entries[j] % cornersPerConstraint;
    let c = coefficient(constraints[i].fraction, k) * select(1.0, -1.0, k >= taps);
    gradient += residuals[i].rgb * c;
  }
  let result = clamp(color.rgb - gradient * v.scale, v.low, v.high);
  colors[id.x] = vec4f(result, color.a);
}

@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&texels) && colors[id.x].a > 0.0) {
    let p = texels[id.x].pixel;
    let size = textureDimensions(outputMap).x;
    textureStore(outputMap, vec2u(p % size, p / size), colors[id.x]);
  }
}
