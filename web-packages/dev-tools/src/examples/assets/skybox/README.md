# Default sky environment

The environment is **[Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)** by Greg Zaal and Jarod Guest, distributed under [CC0](https://polyhaven.com/license).

Source: [2K Radiance HDR](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloofendal_48d_partly_cloudy_puresky_2k.hdr), MD5 `2eba3a4d7eeb23cbfbeca364c97e7980`.

`kloofendal-environment.bin` concatenates the 60 PNG payloads. `kloofendal-environment.json` references this single file through `bins` and defines one cubemap in `textures`. Each mip face uses the existing binary pointer `[20, [binIndex, byteOffset, byteLength]]`, in +X, -X, +Y, -Y, +Z, -Z order. The skybox component references that single environment texture. No separate image entries are required.

The resource was generated with the local Babylon.js 9.22.1 implementation: `HDRCubeTexture(source, scene, 512, false, true, false, true)` followed by `CreateEnvTextureAsync(texture)`. Irradiance comes from spherical polynomial coefficients; reflections use the 10 GGX-prefiltered mip levels, with `lodGenerationScale = 0.8` and offset 0. The PNGs and coefficients are extracted without reprocessing the exported texels.

Each PNG stores RGBD: RGB has gamma 2.2 encoding, alpha is the shared divisor. Decode with `pow(rgb, 2.2) / alpha`. The encoding represents radiance up to 255; it is not an opacity channel. No exposure or tone curve is baked into the resource. The lower hemisphere is retained.

The background uses ordinary cubemap sampling with automatic mip selection. Reflections use `log2(size * (roughness² + 0.0005)) * lodGenerationScale + lodGenerationOffset`. On compatible WebGL 2 devices, RGBD is expanded once on the GPU into an RGBA16F cubemap (RGBA32F when needed), allowing filtering in linear light. Otherwise shaders decode RGBD samples.

Background exposure is 1.3459482193. Preview materials use the same exposure and unit environment intensities. When post-processing tone mapping is enabled, materials defer the curve to that pass; otherwise they apply the material tone curve. The BRDF lookup is needed only for model lighting, not background rendering.

To regenerate, export the environment with the settings above, then run `node scripts/pack-environment.mjs input.env output-directory kloofendal-environment` in the runtime repository. Copy the generated JSON and bin to both demo asset directories.
