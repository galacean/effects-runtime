@group(0) @binding(0) var environment: texture_cube<f32>;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var<storage, read_write> sky: array<vec4f>;

const pi = 3.141592653589793;

fn latitude(y: u32) -> f32 {
  return sin((f32(y) / 64.0 - 0.5) * pi);
}

// Integrate each cell over solid angle, then prefix sum columns and rows.
@compute @workgroup_size(8, 8)
fn integrate(@builtin(global_invocation_id) id: vec3u) {
  let lower = latitude(id.y);
  let upper = latitude(id.y + 1u);
  var sum = 0.0;
  for (var i = 0u; i < 8u; i++) {
    let phi = ((f32(id.x) + (f32(i) + 0.5) / 8.0) / 128.0 - 0.5) * (2.0 * pi);
    for (var j = 0u; j < 8u; j++) {
      let y = mix(lower, upper, (f32(j) + 0.5) / 8.0);
      let r = sqrt(max(1.0 - y * y, 0.0));
      let d = vec3f(-r * cos(phi), y, r * sin(phi));
      let color = textureSampleLevel(environment, linearSampler, d, 0.0).rgb;
      sum += dot(color, vec3f(0.2126, 0.7152, 0.0722));
    }
  }
  sky[id.y * 128u + id.x].x = sum * ((upper - lower) * (2.0 * pi / 8192.0));
}

@compute @workgroup_size(64)
fn sumRows(@builtin(global_invocation_id) id: vec3u) {
  var sum = 0.0;
  for (var i = 0u; i < 128u; i++) {
    let index = id.x * 128u + i;
    let power = sky[index].x;
    let value = select(0.0, power, power > 0.0 && power < 1e30);
    sum += value;
    sky[index] = vec4f(value, sum, 0.0, 0.0);
  }
  sky[8192u + id.x].x = sum;
}

@compute @workgroup_size(1)
fn sumSky() {
  var total = 0.0;
  for (var i = 0u; i < 64u; i++) {
    total += sky[8192u + i].x;
    sky[8192u + i].y = total;
  }
  for (var i = 0u; i < 64u; i++) {
    let solidAngle = (latitude(i + 1u) - latitude(i)) * (2.0 * pi / 128.0);
    sky[8192u + i].z = select(0.0, 1.0 / (total * solidAngle), total > 0.0);
  }
}

@group(0) @binding(3) var faces: texture_2d_array<f32>;
@group(0) @binding(4) var cube: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn decodeRGBD(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(cube);
  if (any(id.xy >= size)) {
    return;
  }
  let pixel = textureLoad(faces, vec2u(id.x, size.y - 1u - id.y), id.z, 0);
  let color = pow(pixel.rgb, vec3f(2.2)) / max(pixel.a, 1e-6);
  textureStore(cube, id.xy, id.z, vec4f(min(color, vec3f(65504.0)), 1.0));
}

// Only the mirror level of the environment map is sampled by the baker.
fn sampleMirror(id: vec3u) -> vec4f {
  let uv = (vec2f(id.xy) + 0.5) * (2.0 / vec2f(textureDimensions(cube))) - 1.0;
  var d: vec3f;
  switch id.z {
    case 0u: {
      d = vec3f(1.0, -uv.y, -uv.x);
    }
    case 1u: {
      d = vec3f(-1.0, -uv.y, uv.x);
    }
    case 2u: {
      d = vec3f(uv.x, 1.0, uv.y);
    }
    case 3u: {
      d = vec3f(uv.x, -1.0, -uv.y);
    }
    case 4u: {
      d = vec3f(uv.x, -uv.y, 1.0);
    }
    default: {
      d = vec3f(-uv.x, -uv.y, -1.0);
    }
  }
  return textureSampleLevel(environment, linearSampler, d, 0.0);
}

@compute @workgroup_size(8, 8)
fn resample(@builtin(global_invocation_id) id: vec3u) {
  textureStore(cube, id.xy, id.z, sampleMirror(id));
}

@compute @workgroup_size(8, 8)
fn resampleGamma(@builtin(global_invocation_id) id: vec3u) {
  let color = sampleMirror(id);
  textureStore(cube, id.xy, id.z, vec4f(pow(color.rgb, vec3f(2.2)), color.a));
}
