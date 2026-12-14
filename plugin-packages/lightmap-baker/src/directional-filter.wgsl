@group(0) @binding(0) var source: texture_2d_array<f32>;
@group(0) @binding(1) var outputMap: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn dilate(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(textureDimensions(source));
  let p = vec2i(id.xy);
  if (any(p >= size)) {
    return;
  }
  let directions = array(vec2i(-1, 0), vec2i(0, 1), vec2i(1, 0), vec2i(0, -1),
                         vec2i(-1, -1), vec2i(-1, 1), vec2i(1, -1), vec2i(1, 1));
  var sourcePixel = p;
  for (var radius = 1; radius <= 4; radius++) {
    for (var i = 0; i < 8; i++) {
      let q = p + directions[i] * radius;
      if (all(q >= vec2i(0)) && all(q < size) && textureLoad(source, q, 0, 0).a > 0.5) {
        sourcePixel = q;
        break;
      }
    }
    if (textureLoad(source, sourcePixel, 0, 0).a > 0.5) {
      break;
    }
  }
  for (var layer = 0; layer < 4; layer++) {
    textureStore(outputMap, p, layer, textureLoad(source, sourcePixel, layer, 0));
  }
}

@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var<storage, read> edges: array<vec4f>;

struct Fragment {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) blend: f32,
}

struct Layers {
  @location(0) l0: vec4f,
  @location(1) l1y: vec4f,
  @location(2) l1z: vec4f,
  @location(3) l1x: vec4f,
}

fn raster(uv: vec2f, sampleUV: vec2f, offset: vec3f) -> Fragment {
  let pos = uv + (offset.xy - vec2f(0.5)) / vec2f(textureDimensions(source));
  return Fragment(vec4f(vec2f(pos.x, 1.0 - pos.y) * 2.0 - 1.0, 0.0001, 1.0), sampleUV, offset.z);
}

@vertex
fn interior(@location(0) pos: vec4f, @location(1) normal: vec4f) -> Fragment {
  let uv = vec2f(pos.w, normal.w);
  return raster(uv, uv, vec3f(0.0));
}

@vertex
fn seam(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Fragment {
  let offsets = array(vec3f(0, 0, 0.5), vec3f(0, 1, 0.2), vec3f(0, -1, 0.2), vec3f(1, 0, 0.2), vec3f(-1, 0, 0.2),
                      vec3f(-1, -1, 0.1), vec3f(1, -1, 0.1), vec3f(1, 1, 0.1), vec3f(-1, 1, 0.1));
  let dst = edges[vertex / 2u];
  let src = edges[(vertex / 2u) ^ 1u];
  let first = (vertex & 1u) == 0u;
  return raster(select(dst.zw, dst.xy, first), select(src.zw, src.xy, first), offsets[instance]);
}

@fragment
fn blendSeams(input: Fragment) -> Layers {
  if (input.blend == 0.0) {
    return Layers();
  }
  return Layers(
    vec4f(textureSampleLevel(source, linearSampler, input.uv, 0, 0.0).rgb, input.blend),
    vec4f(textureSampleLevel(source, linearSampler, input.uv, 1, 0.0).rgb, input.blend),
    vec4f(textureSampleLevel(source, linearSampler, input.uv, 2, 0.0).rgb, input.blend),
    vec4f(textureSampleLevel(source, linearSampler, input.uv, 3, 0.0).rgb, input.blend),
  );
}
