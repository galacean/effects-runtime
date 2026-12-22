@group(0) @binding(0) var source: texture_2d_array<f32>;
@group(0) @binding(1) var outputMap: texture_storage_2d_array<rgba16float, write>;

// Both lightmap modes use the eight-direction search from modules/lightmapper_rd/lm_compute.glsl (Godot, 1c4f1d9768).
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
  for (var layer = 0u; layer < textureNumLayers(source); layer++) {
    textureStore(outputMap, p, layer, textureLoad(source, sourcePixel, layer, 0));
  }
}
