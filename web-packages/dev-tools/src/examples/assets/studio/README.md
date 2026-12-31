# Material Court

This editable scene opens in 3D with the grid hidden. Two rows of equal-size spheres show how ten surface finishes respond to the same daylight. The front row includes a translucent reeded shell around a graphite core. The floor, walls and eaves have single-sided surfaces facing the court, so the view stays open when the camera moves outside. The eaves cast shadows from both sides.

The starter project resolves the 30 images in `maps/`, the lightmap in `lighting.bin` and the shared [sky environment](../skybox/README.md) when it loads `scene.json`. The viewport Grid toggle remains available.

## Lighting

The starter project applies the PC quality preset when creating this scene. Select the scene root and use **Rendering → Quality Preset** to switch between PC and Mobile. The PC preset uses four shadow cascades, a 2048 × 2048 atlas and high-quality soft shadows. Mobile uses a single 1024 × 1024 shadow map and hard shadows. Both presets enable probe blending and box projection. DevTools renders the scene viewport at full resolution for PC and 80% on each axis for Mobile. This preview scale leaves the editor UI and standalone player sizing unchanged.

A rectangular skylight contributes baked illumination. The reflection probe captures the court at startup. The spheres receive real-time lighting and contribute to the baked occlusion of the surrounding surfaces.

Eight architectural meshes have UV2 and share a 512 × 512 RGB16F lightmap. To reproduce the bake in DevTools, use Production quality with 2.05 texel scale, 1024 rays per texel, 16 bounces, a 256 cache size, 64 cache samples, denoising and bicubic filtering. Directional lightmaps are off. Rebuild lighting after moving objects to refresh indirect light and contact shading.

Keep the mesh UV2 data, LightmapGIData paths, atlas offsets and binary together when replacing the bake. Update the studio revision in `initialize-example-assets.ts` to refresh untouched examples. Saved edits and deletions take precedence.

## Material maps

Fourteen PBR materials share ten texture sets. The JPEGs contain sRGB base color. Linear PNGs contain tangent-space normals and packed occlusion (R), roughness (G) and metallic (B). The occlusion and metallic-roughness samplers share a texture.

The ambientCG stone and metal sets combine source normals with slopes and local occlusion derived from height data. The ceramic finishes use a fine grain tinted by the material. Vertical flutes are encoded in the glass normal map. The shell uses alpha blending without refraction.

| Maps | Source |
| --- | --- |
| cast | [Concrete Wall 009](https://polyhaven.com/a/concrete_wall_009) by Charlotte Baglioni |
| oak | [Oak Veneer 01](https://polyhaven.com/a/oak_veneer_01) by Jenelle van Heerden |
| walnut | [Natural Walnut Veneer](https://polyhaven.com/a/natural_walnut_veneer) by Jenelle van Heerden |
| sand, calcite | [Travertine 009](https://ambientcg.com/view?id=Travertine009), [Marble 012](https://ambientcg.com/view?id=Marble012) |
| silver, satin, carbon | [Metal 012](https://ambientcg.com/view?id=Metal012), [Metal 009](https://ambientcg.com/view?id=Metal009), [Metal 027](https://ambientcg.com/view?id=Metal027) |
| glass and metal surface wear | [Scratches 002](https://ambientcg.com/view?id=Scratches002) |
| frost grain | [White Plaster 02](https://polyhaven.com/a/white_plaster_02) by Rob Tuytel |

The source materials from [ambientCG](https://docs.ambientcg.com/license/) and [Poly Haven](https://polyhaven.com/license) are distributed under CC0.
