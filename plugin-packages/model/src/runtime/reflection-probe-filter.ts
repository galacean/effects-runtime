export const maxSpecularMip = 6;

const roughnessStep = Math.fround(1 / maxSpecularMip);
const exponent = Math.fround(1.9);

/** Fractional source level for the realtime copy pass. The sampler clamps the result. */
export function getProbeCopyLevel (resolution: number, mip: number): number {
  if ((resolution >> mip) === 1) {
    return 7;
  }

  // The source advances roughness by repeated single-precision addition.
  let roughness = roughnessStep;

  for (let i = 1; i < mip; i++) {
    roughness = Math.fround(roughness + roughnessStep);
  }
  const width = Math.fround(2 * resolution * Math.fround(Math.pow(roughness, exponent)));
  let level = 8;

  while ((1 << level) > width) {
    level--;
  }
  const lower = 1 << level;

  return Math.fround(level - 1 + Math.fround((width - lower) / lower));
}
