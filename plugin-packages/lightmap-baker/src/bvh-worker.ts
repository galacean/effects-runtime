import { buildBVH, type BVHInput } from './bvh';

self.onmessage = (event: MessageEvent<BVHInput>) => {
  const input = event.data;
  const bvh = buildBVH(input);

  self.postMessage({ input, bvh }, { transfer: [
    input.vertices.buffer, input.indices.buffer, input.materialIndices.buffer, input.sliceIndices.buffer,
    bvh.nodes.buffer, bvh.triangles.buffer,
  ] });
};
