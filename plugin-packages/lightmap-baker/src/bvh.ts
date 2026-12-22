const floatEpsilon = 2 ** -24;
const nodeStride = 16;
const leafMask = 0xffff0000;

export interface BVHInput {
  vertices: Float32Array,
  indices: Uint32Array,
  materialIndices: Uint32Array,
  sliceIndices: Uint32Array,
}

export interface BVH {
  nodes: Uint32Array,
  triangles: Uint32Array,
}

// BVH construction is adapted from three-mesh-bvh 0.9.18.
// Each triangle keeps its raster vertex offset and material when partitioned.
export function buildBVH ({ vertices, indices, materialIndices, sliceIndices }: BVHInput): BVH {
  const count = materialIndices.length;
  const centers = new Float32Array(count * 6);
  const order = new Uint32Array(count);
  const nodes = new Uint32Array((2 * count - 1) * nodeStride);
  const boxes = new Float32Array(nodes.buffer);
  let nodeCount = 0;

  for (let i = 0; i < count; i++) {
    const a = indices[i * 3] * 8;
    const b = indices[i * 3 + 1] * 8;
    const c = indices[i * 3 + 2] * 8;

    order[i] = i;
    for (let axis = 0; axis < 3; axis++) {
      const min = Math.min(vertices[a + axis], vertices[b + axis], vertices[c + axis]);
      const max = Math.max(vertices[a + axis], vertices[b + axis], vertices[c + axis]);
      const half = (max - min) * 0.5;

      centers[6 * i + 2 * axis] = min + half;
      centers[6 * i + 2 * axis + 1] = half + (Math.abs(min) + half) * floatEpsilon;
    }
  }

  // Internal nodes store both child bounds together. A leaf stores a contiguous
  // range of triangles. The left child immediately follows its parent.
  function build (start: number, end: number, depth: number, box: number): void {
    const index = nodeCount++;
    const base = index * nodeStride;
    let axis = 0;
    let longest = -Infinity;
    let split = 0;

    for (let a = 0; a < 3; a++) {
      let min = Infinity;
      let max = -Infinity;
      let lo = Infinity;
      let hi = -Infinity;

      for (let i = start; i < end; i++) {
        const k = order[i] * 6 + a * 2;
        const center = centers[k];
        const extent = centers[k + 1];

        min = Math.min(min, center - extent);
        max = Math.max(max, center + extent);
        lo = Math.min(lo, center);
        hi = Math.max(hi, center);
      }
      if (box >= 0) {
        boxes[box + a] = min;
        boxes[box + a + 3] = max;
      }
      if (hi - lo > longest) {
        longest = hi - lo;
        axis = a;
        split = (lo + hi) * 0.5;
      }
    }

    let left = start;
    let right = end - 1;

    if (end - start > 10 && depth < 40 && longest > 0) {
      while (left <= right) {
        while (left <= right && centers[order[left] * 6 + axis * 2] < split) {
          left++;
        }
        while (left <= right && centers[order[right] * 6 + axis * 2] >= split) {
          right--;
        }
        if (left < right) {
          const temp = order[left];

          order[left++] = order[right];
          order[right--] = temp;
        }
      }
    }
    if (left === start || left === end) {
      nodes[base + 12] = start;
      nodes[base + 13] = leafMask | (end - start);

      return;
    }
    build(start, left, depth + 1, base);
    nodes[base + 12] = nodeCount - index;
    nodes[base + 13] = axis;
    build(left, end, depth + 1, base + 6);
  }

  build(0, count, 0, -1);
  // Keep the ray intersection inputs contiguous within each leaf. Edges are
  // differences of the same Float32 positions used by the raster pass.
  const triangles = new Uint32Array(count * 12);
  const geometry = new Float32Array(triangles.buffer);

  for (let i = 0; i < count; i++) {
    const triangle = order[i];
    const a = indices[triangle * 3] * 8;
    const b = indices[triangle * 3 + 1] * 8;
    const c = indices[triangle * 3 + 2] * 8;
    const dest = i * 12;

    for (let axis = 0; axis < 3; axis++) {
      const corner = vertices[a + axis];

      geometry[dest + axis] = corner;
      geometry[dest + axis + 4] = vertices[b + axis] - corner;
      geometry[dest + axis + 8] = vertices[c + axis] - corner;
    }
    triangles[dest + 3] = triangle;
    triangles[dest + 7] = materialIndices[triangle];
    triangles[dest + 11] = sliceIndices[triangle];
  }

  return { nodes: nodes.subarray(0, nodeCount * nodeStride), triangles };
}
