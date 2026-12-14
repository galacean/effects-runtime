@group(0) @binding(0) var source: texture_2d_array<f32>;
@group(0) @binding(1) var outputMap: texture_storage_2d_array<rgba16float, write>;

fn gutterSource(p: vec2i, size: vec2i) -> vec2i {
  if (textureLoad(source, p, 0, 0).a > 0.5) {
    return p;
  }
  let directions = array(vec2i(-1, 0), vec2i(0, 1), vec2i(1, 0), vec2i(0, -1),
                         vec2i(-1, -1), vec2i(-1, 1), vec2i(1, -1), vec2i(1, 1));
  for (var radius = 1; radius <= 4; radius++) {
    for (var i = 0; i < 8; i++) {
      let q = p + directions[i] * radius;
      if (all(q >= vec2i(0)) && all(q < size) && textureLoad(source, q, 0, 0).a > 0.5) {
        return q;
      }
    }
  }
  return p;
}

@compute @workgroup_size(8, 8)
fn dilate(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(textureDimensions(source));
  let p = vec2i(id.xy);
  if (any(p >= size)) {
    return;
  }
  let sourcePixel = gutterSource(p, size);
  for (var layer = 0; layer < 4; layer++) {
    textureStore(outputMap, p, layer, textureLoad(source, sourcePixel, layer, 0));
  }
}

@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var<storage, read> edges: array<vec4f>;

struct Fragment {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) isSeam: u32,
}

struct Layers {
  @location(0) l0: vec4f,
  @location(1) l1y: vec4f,
  @location(2) l1z: vec4f,
  @location(3) l1x: vec4f,
}

// Use the same texel centers as the unjittered bake and guide passes.
fn raster(uv: vec2f) -> vec4f {
  return vec4f(vec2f(uv.x, 1.0 - uv.y) * 2.0 - 1.0, 0.0001, 1.0);
}

@vertex
fn interior(@location(0) pos: vec4f, @location(1) normal: vec4f) -> Fragment {
  let uv = vec2f(pos.w, normal.w);
  return Fragment(raster(uv), uv, 0u);
}

@vertex
fn seam(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Fragment {
  let offsets = array(vec2f(0, 0), vec2f(0, 1), vec2f(0, -1), vec2f(1, 0), vec2f(-1, 0),
                      vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, 1));
  let dst = edges[vertex / 2u];
  let src = edges[(vertex / 2u) ^ 1u];
  let first = (vertex & 1u) == 0u;
  let uv = select(dst.zw, dst.xy, first) + offsets[instance] / vec2f(textureDimensions(source));
  return Fragment(raster(uv), select(src.zw, src.xy, first), 1u);
}

fn sampleL1(uv: vec2f, layer: i32, coverage: f32) -> vec3f {
  // Empty texels encode a zero direction as 0.5 in each channel.
  let encoded = textureSampleLevel(source, linearSampler, uv, layer, 0.0).rgb;
  return saturate((encoded - vec3f(0.5)) / coverage + vec3f(0.5));
}

@fragment
fn blendSeams(input: Fragment) -> Layers {
  if (input.isSeam == 0u) {
    return Layers();
  }
  let l0 = textureSampleLevel(source, linearSampler, input.uv, 0, 0.0);
  if (l0.a == 0.0) {
    discard;
  }
  // Fully covered sides contribute equally. An empty side contributes no light or weight.
  let coverage = textureLoad(source, vec2i(input.position.xy), 0, 0).a;
  let blend = l0.a / (l0.a + coverage);
  return Layers(
    vec4f(l0.rgb / l0.a, blend),
    vec4f(sampleL1(input.uv, 1, l0.a), blend),
    vec4f(sampleL1(input.uv, 2, l0.a), blend),
    vec4f(sampleL1(input.uv, 3, l0.a), blend),
  );
}
