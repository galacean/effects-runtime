struct Settings {
  jitter: vec2f,
  weight: f32,
  skyIntensity: f32,
  firstRay: u32,
  rays: u32,
  lightCount: u32,
  emitterCount: u32,
  receivers: u32,
  solving: u32,
  region: u32,
  ambientColor: vec3f,
  worldToLightmap: mat4x4f,
  lightmapToWorld: mat4x4f,
}

struct Light {
  position: vec3f,
  width: f32,
  direction: vec3f,
  height: f32,
  color: vec4f,
  // Rectangle right axis and range, or attenuation coefficients for punctual lights.
  parameters: vec4f,
}

struct Emitter {
  corner: vec4f,
  edge1: vec4f,
  edge2: vec4f,
  emission: vec4f,
}

struct Fragment {
  @builtin(position) pixel: vec4f,
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
}

struct Surface {
  origin: vec3f,
  normal: vec3f,
  face: vec3f,
}

@group(0) @binding(3) var<storage, read> materials: array<vec4f>;
@group(0) @binding(4) var<storage, read> lights: array<Light>;
@group(0) @binding(5) var<storage, read> emitters: array<Emitter>;
@group(0) @binding(6) var<storage, read> sky: array<vec4f>;
@group(0) @binding(7) var bounceCache: texture_2d_array<f32>;
@group(0) @binding(8) var environment: texture_cube<f32>;
@group(0) @binding(9) var linearSampler: sampler;
@group(0) @binding(11) var visibility: texture_2d<f32>;
@group(1) @binding(0) var<uniform> _settings: Settings;

override useAmbient: bool;
override useSky: bool;
override useEmitters: bool;
override useCache: bool;
override useLights: bool;
override directional: bool;

const pi = 3.141592653589793;

@vertex
fn raster(@location(0) position: vec4f, @location(1) normal: vec4f) -> Fragment {
  let uv = vec2f(position.w, 1.0 - normal.w);
  return Fragment(vec4f(uv * 2.0 - 1.0 + _settings.jitter, 0.0, 1.0), position.xyz, normal.xyz);
}

fn hash(seed: u32) -> f32 {
  let state = seed * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return f32((word >> 22u) ^ word) * 2.3283064365386963e-10;
}

fn sequence2(index: u32) -> vec2f {
  return vec2f((vec2u(3242174889u, 2447445414u) * index) >> vec2u(8)) / 16777216.0;
}

fn mis(p: f32, q: f32) -> f32 {
  return p * p / max(p * p + q * q, 1e-20);
}

fn skyRadiance(d: vec3f) -> vec3f {
  return textureSampleLevel(environment, linearSampler, vec3f(-d.x, d.yz), 0.0).rgb * _settings.skyIntensity;
}

fn skyDensity(d: vec3f) -> f32 {
  let col = u32(clamp((atan2(d.z, d.x) / (2.0 * pi) + 0.5) * 128.0, 0.0, 127.0));
  let row = u32(clamp((asin(clamp(d.y, -1.0, 1.0)) / pi + 0.5) * 64.0, 0.0, 63.0));
  return sky[row * 128u + col].x * sky[8192u + row].z;
}

fn searchSky(start: u32, count: u32, value: f32) -> u32 {
  var lo = 0u;
  var hi = count - 1u;
  while (lo < hi) {
    let mid = (lo + hi) >> 1u;
    if (sky[start + mid].y > value) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  return lo;
}

fn lightmapDirection(d: vec3f) -> vec3f {
  return normalize((_settings.worldToLightmap * vec4f(d, 0.0)).xyz);
}

// Direct and indirect SH projection follow modules/lightmapper_rd/lm_compute.glsl (Godot, 1c4f1d9768).
// Columns are L0, L1.y, L1.z, L1.x in the lightmap owner's frame.
fn project(color: vec3f, d: vec3f, l0: f32, l1: f32) -> mat4x3f {
  let direction = d * l1;
  return mat4x3f(color * l0, color * direction.y, color * direction.z, color * direction.x);
}

fn diffuse(color: vec3f) -> mat4x3f {
  var result: mat4x3f;
  result[0] = color;
  return result;
}

fn projectDirect(color: vec3f, normal: vec3f, d: vec3f) -> mat4x3f {
  if (!directional) {
    return diffuse(color);
  }
  // Direct lighting already includes the cosine. Only L0 retains that factor.
  let localNormal = normalize((vec4f(normal, 0.0) * _settings.lightmapToWorld).xyz);
  let direction = lightmapDirection(d);
  let attenuation = dot(localNormal, direction);
  if (attenuation <= 0.0001) {
    return mat4x3f();
  }
  let l0 = 1.0 / (1.0 + 4.0 * attenuation);
  return project(color, direction, l0, (1.0 - l0) / attenuation);
}

fn indirectLight(color: vec3f, d: vec3f) -> mat4x3f {
  if (!directional) {
    return diffuse(color);
  }
  return project(color, lightmapDirection(d), 0.25, 1.0);
}

fn sampleSky(s: Surface, v: vec3f) -> mat4x3f {
  let value = v.x * sky[8255].y;
  let row = searchSky(8192u, 64u, value);
  let rowItem = sky[8192u + row];
  let col = searchSky(row * 128u, 128u, value - (rowItem.y - rowItem.x));
  let density = rowItem.z * sky[row * 128u + col].x;
  let phi = ((f32(col) + v.y) / 128.0 - 0.5) * (2.0 * pi);
  let lo = sin((f32(row) / 64.0 - 0.5) * pi);
  let hi = sin((f32(row + 1u) / 64.0 - 0.5) * pi);
  let y = mix(lo, hi, v.z);
  let radius = sqrt(max(0.0, 1.0 - y * y));
  let d = normalize(vec3f(radius * cos(phi), y, radius * sin(phi)));
  let cosine = dot(s.normal, d);
  if (cosine <= 0.0 || density <= 0.0 || dot(d, s.face) <= 0.0) {
    return mat4x3f();
  }
  let radiance = skyRadiance(d) * (cosine * mis(density, cosine / pi) * visible(s.origin, d, far) / (density * pi));
  return indirectLight(radiance, d);
}

fn sampleEmitter(s: Surface, v: vec3f) -> mat4x3f {
  var lo = 0u;
  var hi = _settings.emitterCount - 1u;
  while (lo < hi) {
    let mid = (lo + hi) >> 1u;
    if (emitters[mid].corner.w < v.x) {
      lo = mid + 1u;
    } else {
      hi = mid;
    }
  }
  let e = emitters[lo];
  let radius = sqrt(v.y);
  let p = e.corner.xyz + e.edge1.xyz * (radius * (1.0 - v.z)) + e.edge2.xyz * (radius * v.z);
  let delta = p - s.origin;
  let squared = max(dot(delta, delta), 1e-8);
  let distance = sqrt(squared);
  let d = delta / distance;
  let cosine = dot(s.normal, d);
  let front = -dot(normalize(cross(e.edge1.xyz, e.edge2.xyz)), d);
  let light = select(select(front, -front, e.edge2.w == 1.0), abs(front), e.edge2.w == 2.0);
  if (cosine <= 0.0 || light <= 0.0 || dot(d, s.face) <= 0.0) {
    return mat4x3f();
  }
  let scale = cosine * light * e.edge1.w / squared / e.emission.w;
  return indirectLight(e.emission.rgb * scale * visible(s.origin, d, distance * 0.999), d);
}

// Sample a spherical rectangle uniformly in solid angle. The projected edge
// angles give the cumulative solid angle along the horizontal axis.
fn rectangleLight(s: Surface, light: Light, seed: u32) -> mat4x3f {
  let right = light.parameters.xyz;
  let range = light.parameters.w;
  let center = light.position - s.origin;
  let z = -dot(center, light.direction);
  if (z <= 0.0 || z > range) {
    return mat4x3f();
  }
  let up = cross(right, light.direction);
  let xBounds = dot(center, right) + vec2f(-0.5, 0.5) * light.width;
  let yBounds = dot(center, up) + vec2f(-0.5, 0.5) * light.height;
  let xSin = xBounds * inverseSqrt(xBounds * xBounds + z * z);
  let ySin = yBounds * inverseSqrt(yBounds * yBounds + z * z);
  // Near the light plane, inverseSqrt can round the sine products just outside [-1, 1].
  let arc = asin(clamp(xSin * ySin.y, vec2f(-1.0), vec2f(1.0)))
          - asin(clamp(xSin * ySin.x, vec2f(-1.0), vec2f(1.0)));
  let solidAngle = arc.y - arc.x;
  if (solidAngle < 0.00001) {
    return mat4x3f();
  }

  let shift = vec2f(hash(seed), hash(seed + 1u));
  var sum = 0.0;
  for (var i = 0u; i < _settings.rays; i++) {
    let uv = fract(shift + sequence2(_settings.firstRay + i));
    let angle = arc.x + uv.x * solidAngle;
    let sine = sin(angle);
    let edge = vec2f(ySin.y - ySin.x * cos(angle), ySin.x * sine);
    let sx = sine * inverseSqrt(dot(edge, edge));
    let x = clamp(z * sx * inverseSqrt(max(1.0 - sx * sx, 1e-12)), xBounds.x, xBounds.y);
    let d2 = x * x + z * z;
    let edges = yBounds * inverseSqrt(yBounds * yBounds + d2);
    let sy = mix(edges.x, edges.y, uv.y);
    let y = select(yBounds.y, sy * sqrt(d2 / (1.0 - sy * sy)), sy * sy < 0.9999);
    let delta = x * right + y * up - z * light.direction;
    let distance = length(delta);
    let d = delta / distance;
    let cosine = dot(s.normal, d);
    if (distance <= range && z >= 0.0001 * distance && cosine > 0.0 && dot(s.face, d) > 0.0) {
      sum += cosine * visible(s.origin, d, distance * 0.999);
    }
  }
  // The solid angle already accounts for distance and the emitter's projected area.
  let color = light.color.rgb * (solidAngle * sum / f32(_settings.rays));
  // The integral determines energy, the closest point determines direction.
  let closest = right * clamp(0.0, xBounds.x, xBounds.y) + up * clamp(0.0, yBounds.x, yBounds.y) - z * light.direction;
  return projectDirect(color, s.normal, normalize(closest));
}

fn directLight(s: Surface, light: Light) -> mat4x3f {
  let local = light.parameters.y > 0.0;
  let delta = light.position - s.origin;
  let distance = length(delta);
  let d = select(-light.direction, delta / max(distance, 1e-8), local);
  let cosine = dot(s.normal, d);
  if (cosine <= 0.0 || dot(d, s.face) <= 0.0) {
    return mat4x3f();
  }
  var attenuation = 1.0;
  var reach = far;
  if (local) {
    let distanceSqr = max(dot(delta, delta), 6.103515625e-5);
    let factor = distanceSqr * light.parameters.x;
    let cutoff = saturate(1.0 - factor * factor);
    let cone = saturate(dot(d, -light.direction) * light.parameters.z + light.parameters.w);
    attenuation = cutoff * cutoff * cone * cone / distanceSqr;
    reach = max(distance * 0.999, 1e-6);
  }
  let color = light.color.xyz * (cosine * attenuation);
  if (dot(color, vec3f(1.0)) > 0.0) {
    return projectDirect(color * visible(s.origin, d, reach), s.normal, d);
  }
  return mat4x3f();
}

// Indirect light gathering adapted from examples/jsm/lighting/RayTracedRadiosity.js (three.js, 9bf6d406a1).
fn gather(s: Surface, d: vec3f) -> vec3f {
  let hit = trace(s.origin, d, far, false);
  if (hit.side != 0.0) {
    if (useCache && hit.triangle.x < _settings.receivers) {
      let material = materials[hit.triangle.y * 2u];
      if (material.w == 2.0 || (material.w == 0.0) == (hit.side > 0.0)) {
        let i = hit.triangle.x * 3u;
        let uv = coord(i) * hit.bary.x + coord(i + 1u) * hit.bary.y + coord(i + 2u) * hit.bary.z;
        return material.rgb * textureSampleLevel(bounceCache, linearSampler, uv, i32(hit.triangle.z), 0.0).rgb;
      }
    }
    return vec3f(0.0);
  }
  // Only the sky texture is also sampled by importance. Ambient uses cosine-weighted rays alone.
  var radiance = _settings.ambientColor;
  if (useSky) {
    radiance += skyRadiance(d) * mis(dot(s.normal, d) / pi, skyDensity(d));
  }
  return radiance;
}

struct Coefficients {
  @location(0) l0: vec4f,
  @location(1) l1y: vec4f,
  @location(2) l1z: vec4f,
  @location(3) l1x: vec4f,
}

// The bounce cache stays diffuse even when the final atlas is directional.
fn diffuseLighting(input: Fragment) -> Coefficients {
  let n = select(vec3f(0, 1, 0), normalize(input.normal), length(input.normal) > 1e-8);
  let crossNormal = cross(dpdx(input.position), dpdy(input.position));
  // Finish all screen-space derivatives before skipping neighboring fragments.
  let pixel = vec2u(input.pixel.xy);
  if (_settings.region != 0u && (textureLoad(visibility, pixel, 0).r > 0.0) != (_settings.region == 1u)) {
    return Coefficients();
  }
  let flatNormal = select(n, normalize(crossNormal), length(crossNormal) > 1e-12);
  let face = select(flatNormal, -flatNormal, dot(flatNormal, n) < 0.0);
  let s = Surface(input.position + face * 0.001, n, face);
  let z = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (z + n.z);
  let b = n.x * n.y * a;
  let tangent = vec3f(1.0 + n.x * n.x * a * z, b * z, -n.x * z);
  let bitangent = vec3f(b, z + n.y * n.y * a, -n.y);
  let seed = min(u32(hash(pixel.x + pixel.y * 65536u) * 9.0), 8u) * 8u;
  let shift = vec2f(hash(seed), hash(seed + 1u));
  let emitterShift = vec3f(hash(seed + 2u), hash(seed + 3u), hash(seed + 4u));
  let skyShift = vec3f(hash(seed + 5u), hash(seed + 6u), hash(seed + 7u));
  var sum = mat4x3f();
  for (var i = 0u; i < _settings.rays; i++) {
    let index = _settings.firstRay + i;
    let r2 = sequence2(index);
    let r3 = vec3f((vec3u(3518319155u, 2882110345u, 2360945575u) * index) >> vec3u(8)) / 16777216.0;
    let u = fract(shift + r2);
    let radius = sqrt(u.x);
    let phi = u.y * (2.0 * pi);
    let d = tangent * (radius * cos(phi)) + bitangent * (radius * sin(phi)) + n * sqrt(max(0.0, 1.0 - u.x));
    if ((useCache || useSky || useAmbient) && dot(face, d) > 0.0) {
      sum += indirectLight(gather(s, d), d);
    }
    if (useEmitters) {
      sum += sampleEmitter(s, fract(emitterShift + r3));
    }
    if (useSky) {
      sum += sampleSky(s, fract(skyShift + r3));
    }
  }
  var result = sum * (1.0 / f32(_settings.rays));
  for (var i = 0u; useLights && i < _settings.lightCount; i++) {
    let light = lights[i];
    if (light.width > 0.0) {
      result += rectangleLight(s, light, seed + 72u + i * 2u);
    } else if (_settings.solving != 0u || light.color.w == 1.0) {
      result += directLight(s, light);
    }
  }
  return Coefficients(
    vec4f(result[0], 1.0) * _settings.weight, vec4f(result[1], 1.0) * _settings.weight,
    vec4f(result[2], 1.0) * _settings.weight, vec4f(result[3], 1.0) * _settings.weight,
  );
}

@fragment
fn bakeDirectional(input: Fragment) -> Coefficients {
  return diffuseLighting(input);
}

@fragment
fn bake(input: Fragment) -> @location(0) vec4f {
  return diffuseLighting(input).l0;
}

struct Moments {
  @location(0) color: vec4f,
  @location(1) moments: vec2f,
}

@fragment
fn bakeMoments(input: Fragment) -> Moments {
  let sampleColor = diffuseLighting(input).l0;
  let luma = dot(sampleColor.rgb, vec3f(0.2126, 0.7152, 0.0722));
  return Moments(sampleColor, vec2f(luma, luma * luma));
}
