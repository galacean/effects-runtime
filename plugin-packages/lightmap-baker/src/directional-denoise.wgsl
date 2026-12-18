@group(0) @binding(3) var<storage, read> materials: array<vec4f>;
@group(0) @binding(4) var positions: texture_2d<f32>;
@group(0) @binding(5) var faces: texture_2d<f32>;
@group(0) @binding(6) var guide: texture_storage_2d<rgba8unorm, write>;

// Joint non-local means adapted from MODE_DENOISE in modules/lightmapper_rd/lm_compute.glsl (Godot, 1c4f1d9768),
// based on YoctoImageDenoiser's libs/yocto_extension/yocto_extension.cpp (06e19489dd).
const searchRadius = 10;
const patchRadius = 3;

@compute @workgroup_size(8, 8)
fn albedoAndOcclusion(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(faces))) {
    return;
  }
  let face = textureLoad(faces, id.xy, 0);
  if (face.w == 0.0) {
    textureStore(guide, id.xy, vec4f(0.0));
    return;
  }
  let pos = textureLoad(positions, id.xy, 0);
  let origin = pos.xyz + face.xyz * 0.001;
  let axis = select(vec3f(0, 1, 0), vec3f(0, 0, 1), abs(face.z) < 0.999);
  let tangent = normalize(cross(axis, face.xyz));
  let bitangent = normalize(cross(tangent, face.xyz));
  let rays = array(tangent, bitangent, -tangent, -bitangent);
  var occlusion = 0.0;
  for (var i = 0; i < 4; i++) {
    if (trace(origin, rays[i], face.w * f32(searchRadius), false).side < 0.0) {
      occlusion = 1.0;
      break;
    }
  }
  textureStore(guide, id.xy, vec4f(materials[u32(round(pos.w)) * 2u].rgb, occlusion));
}

@group(0) @binding(0) var inputMap: texture_2d_array<f32>;
@group(0) @binding(1) var normals: texture_2d<f32>;
@group(0) @binding(2) var albedo: texture_2d<f32>;
@group(0) @binding(3) var outputMap: texture_storage_2d_array<rgba16float, write>;

@group(0) @binding(4) var<uniform> _region: vec2u;

// The search window and patch halo around an 8 x 4 group fit in 16 KiB.
const halo = searchRadius + patchRadius;
const tileWidth = 8 + 2 * halo;
const tileHeight = 4 + 2 * halo;
var<workgroup> tile: array<vec4f, tileWidth * tileHeight>;

const sigmaSpatial = 5.0;
const sigmaLight = 0.1;
const sigmaAlbedo = 1.0;
const sigmaNormal = 0.1;
const lightVariance = 2.0 * sigmaLight * sigmaLight;
const filterValue = 10.0 * sigmaLight;
const patchSize = 2 * patchRadius + 1;

fn patchDistance(center: i32, offset: i32) -> f32 {
  var distance = 0.0;
  for (var y = -patchRadius; y <= patchRadius; y++) {
    for (var x = -patchRadius; x <= patchRadius; x++) {
      let index = center + y * tileWidth + x;
      let delta = tile[index].rgb - tile[index + offset].rgb;
      distance += dot(delta, delta) - lightVariance;
    }
  }
  return max(0.0, distance / f32(3 * patchSize * patchSize));
}

@compute @workgroup_size(8, 4)
fn denoiseDirectional(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_id) local: vec3u,
                     @builtin(local_invocation_index) index: u32) {
  let size = vec2i(textureDimensions(inputMap));
  let p = vec2i(id.xy + _region);
  let base = p - vec2i(local.xy) - vec2i(halo);
  // The guide includes an extra center sample. Only the bake records actual coverage.
  for (var i = i32(index); i < tileWidth * tileHeight; i += 32) {
    let q = base + vec2i(i % tileWidth, i / tileWidth);
    if (all(q >= vec2i(0)) && all(q < size)) {
      tile[i] = textureLoad(inputMap, q, 0, 0) * vec4f(4, 4, 4, 1);
    }
  }
  workgroupBarrier();
  if (any(p >= size)) {
    return;
  }
  let center = (i32(local.y) + halo) * tileWidth + i32(local.x) + halo;
  let normal = textureLoad(normals, p, 0);
  let color = textureLoad(albedo, p, 0).rgb;
  var sum = mat4x3f();
  var total = 0.0;
  if (tile[center].a > 0.0) {
    for (var y = -searchRadius; y <= searchRadius; y++) {
      for (var x = -searchRadius; x <= searchRadius; x++) {
        let offset = y * tileWidth + x;
        if (tile[center + offset].a == 0.0) {
          continue;
        }
        let q = p + vec2i(x, y);
        let a = textureLoad(albedo, q, 0);
        if (a.a > 0.0) {
          continue;
        }
        let n = textureLoad(normals, q, 0);
        let dn = normal.xyz - n.xyz;
        let da = color - a.rgb;
        let distance = patchDistance(center, offset);
        let weight = exp(-f32(x * x + y * y) / (2.0 * sigmaSpatial * sigmaSpatial)
          - distance / (filterValue * filterValue * lightVariance)
          - dot(da, da) / (2.0 * sigmaAlbedo * sigmaAlbedo)
          - dot(dn, dn) / (2.0 * sigmaNormal * sigmaNormal));
        for (var i = 0; i < 4; i++) {
          sum[i] += weight * textureLoad(inputMap, q, i, 0).rgb;
        }
        total += weight;
      }
    }
  }
  for (var i = 0; i < 4; i++) {
    var value = textureLoad(inputMap, p, i, 0);
    if (total > 1e-6) {
      value = vec4f(sum[i] / total, value.a);
    }
    textureStore(outputMap, p, i, value);
  }
}
