struct View {
  viewProjection: mat4x4f,
  position: vec3f,
  nearPlane: f32,
}

struct Texel {
  @builtin(position) pixel: vec4f,
  @location(0) world: vec3f,
}

@group(0) @binding(3) var<uniform> _view: View;

@vertex
fn texelPosition(@location(0) position: vec4f, @location(1) normal: vec4f) -> Texel {
  let uv = vec2f(position.w, 1.0 - normal.w);
  return Texel(vec4f(uv * 2.0 - 1.0, 0.0, 1.0), position.xyz);
}

@fragment
fn markVisible(input: Texel) -> @location(0) f32 {
  let clip = _view.viewProjection * vec4f(input.world, 1.0);
  if (clip.w <= 0.0 || any(abs(clip.xyz) > vec3f(clip.w))) {
    return 0.0;
  }

  // Start at the near plane and stop just before the surface itself.
  let delta = input.world - _view.position;
  let start = _view.position + delta * (_view.nearPlane / clip.w);
  let reach = length(input.world - start);
  return visible(start, normalize(delta), reach - max(0.0001, reach * 0.00001));
}
