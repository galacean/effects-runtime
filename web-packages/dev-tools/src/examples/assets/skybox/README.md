# Default sky environment

The environment is **[Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)** by Greg Zaal and Jarod Guest, distributed under [CC0](https://polyhaven.com/license).

Source: [2K Radiance HDR](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloofendal_48d_partly_cloudy_puresky_2k.hdr), MD5 `2eba3a4d7eeb23cbfbeca364c97e7980`.

`kloofendal-environment.bin` concatenates the 60 PNG payloads. `kloofendal-environment.json` references this single file through `bins` and defines one cubemap in `textures`. Each mip face uses the existing binary pointer `[20, [binIndex, byteOffset, byteLength]]`, in +X, -X, +Y, -Y, +Z, -Z order. The skybox component references that single environment texture. No separate image entries are required.

The source HDR is converted to a 512 × 512 cubemap and exported as an `.env` archive containing RGBD PNG faces. Irradiance comes from spherical polynomial coefficients. Reflections use the 10 GGX-prefiltered mip levels. The PNGs and coefficients are extracted without reprocessing the exported texels.

Each PNG stores RGBD: RGB has gamma 2.2 encoding, alpha is the shared divisor. Decode with `pow(rgb, 2.2) / alpha`. The encoding represents radiance up to 255; it is not an opacity channel. No exposure or tone curve is baked into the resource. The lower hemisphere is retained.

The background uses ordinary cubemap sampling with automatic mip selection. For reflections, the material shader computes `6 * r * (1.7 - 0.7 * r)`, where `r` is perceptual roughness. It uses this value as the explicit mip level when supported. On WebGL 1 without explicit LOD, the shader adds it as a bias to the automatically selected mip level. The shader computes the environment BRDF directly.

On compatible WebGL 2 devices, RGBD is expanded once on the GPU into an RGBA16F cubemap (RGBA32F when needed), allowing filtering in linear light. Otherwise shaders decode RGBD samples.

Background intensity is 1 and preview materials use unit environment intensities. Without post-processing, scene shaders output display-encoded color without tone mapping. With post-processing, scene shaders output linear HDR, and the final pass applies optional ACES and display encoding.

To regenerate, export the environment with the settings above, then run `node plugin-packages/model/scripts/pack-environment.mjs input.env output-directory kloofendal-environment` in the runtime repository. Copy the generated JSON and bin to both demo asset directories.
