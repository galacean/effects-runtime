struct Vertex {
  position: vec4f,
  normal: vec4f,
}

struct Triangle {
  a: vec3f,
  index: u32,
  ab: vec3f,
  material: u32,
  ac: vec3f,
  slice: u32,
}

struct Box {
  lo: array<f32, 3>,
  hi: array<f32, 3>,
}

struct Node {
  left: Box,
  right: Box,
  offset: u32,
  split: u32,
  padding: vec2u,
}

struct Hit {
  bary: vec3f,
  side: f32,
  triangle: vec3u,
}

@group(0) @binding(0) var<storage, read> nodes: array<Node>;
@group(0) @binding(1) var<storage, read> triangles: array<Triangle>;
@group(0) @binding(2) var<storage, read> vertices: array<Vertex>;
@group(0) @binding(10) var<storage, read> indices: array<u32>;

const far = 3.40282346e38;
const stackSize = 60u;

fn intersects(box: Box, origin: vec3f, inv: vec3f, parallel: vec3<bool>, limit: f32) -> bool {
  let lo = vec3f(box.lo[0], box.lo[1], box.lo[2]);
  let hi = vec3f(box.hi[0], box.hi[1], box.hi[2]);
  if (any(parallel & ((origin < lo) | (origin > hi)))) {
    return false;
  }
  let a = (lo - origin) * inv;
  let b = (hi - origin) * inv;
  let near = select(min(a, b), vec3f(-far), parallel);
  let end = select(max(a, b), vec3f(far), parallel);
  let entry = max(0.0, max(near.x, max(near.y, near.z)));
  return entry < limit && entry <= min(end.x, min(end.y, end.z));
}

// Stack-based traversal adapted from three-mesh-bvh 0.9.18 for the nodes packed by buildBVH.
fn trace(origin: vec3f, direction: vec3f, reach: f32, shadow: bool) -> Hit {
  let parallel = direction == vec3f(0.0);
  let inv = 1.0 / select(direction, vec3f(1.0), parallel);
  var limit = reach;
  var hit: Hit;
  var stack: array<u32, stackSize>;
  var depth = 1u;
  stack[0] = 0u;
  while (depth > 0u) {
    depth--;
    let id = stack[depth];
    let node = nodes[id];
    if (node.split < 3u) {
      let left = intersects(node.left, origin, inv, parallel, limit);
      let right = intersects(node.right, origin, inv, parallel, limit);
      let firstLeft = !shadow && direction[node.split] >= 0.0;
      if (select(left, right, firstLeft)) {
        stack[depth] = id + select(1u, node.offset, firstLeft);
        depth++;
      }
      if (select(right, left, firstLeft)) {
        stack[depth] = id + select(node.offset, 1u, firstLeft);
        depth++;
      }
      continue;
    }
    let end = node.offset + (node.split & 0xffffu);
    for (var j = node.offset; j < end; j++) {
      let triangle = triangles[j];
      let a = triangle.a;
      let ab = triangle.ab;
      let ac = triangle.ac;
      let normal = cross(ab, ac);
      let det = -dot(direction, normal);
      let valid = abs(det) >= 1e-15;
      let inverse = 1.0 / select(1.0, det, valid);
      let ao = origin - a;
      let dao = cross(ao, direction);
      let u = dot(ac, dao) * inverse;
      let v = -dot(ab, dao) * inverse;
      let distance = dot(ao, normal) * inverse;
      if (valid & (u >= 0.0) & (u <= 1.0) & (v >= 0.0) & (u + v <= 1.0) & (distance >= 0.0) & (distance < limit)) {
        limit = distance;
        hit.side = sign(det);
        if (shadow) {
          return hit;
        }
        hit.triangle = vec3u(triangle.index, triangle.material, triangle.slice);
        hit.bary = vec3f(1.0 - u - v, u, v);
      }
    }
  }
  return hit;
}

fn visible(origin: vec3f, direction: vec3f, distance: f32) -> f32 {
  return select(0.0, 1.0, trace(origin, direction, distance, true).side == 0.0);
}

fn coord(i: u32) -> vec2f {
  let vertex = vertices[indices[i]];
  return vec2f(vertex.position.w, vertex.normal.w);
}
