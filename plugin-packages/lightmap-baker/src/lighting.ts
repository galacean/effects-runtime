import type { VFXItem } from '@galacean/effects';
import { Geometry, glContext, Texture, Texture2DArray, TextureSourceType } from '@galacean/effects';
import type { LightmapUserData, MeshComponent } from '@galacean/effects-plugin-model';
import { LightmapGI, LightmapGIData } from '@galacean/effects-plugin-model';
import type { BakedMesh } from './atlas';
import type { BakeStatus } from './index';
import { lightmapPath } from './scene';

export function layersPerPage (directional: boolean): number {
  return directional ? 4 : 1;
}

export interface AppliedLighting {
  bake: LightingBake,
  readonly lightmap: LightmapGI,
  originals: ReadonlyMap<MeshComponent, Geometry>,
  /** Update the texture in place when the new result uses the same atlas layout, layer count and owner. */
  update (bake: LightingBake): boolean,
  refreshUsers (): void,
  dispose (): void,
}

export class LightingBake {
  constructor (
    readonly owner: VFXItem,
    readonly meshes: BakedMesh[],
    readonly pixels: Uint16Array,
    readonly status: BakeStatus,
  ) {}

  get layerCount (): number {
    return this.status.pages * layersPerPage(this.status.directional);
  }

  /** A view of one RGB16F layer. Directional layers are ordered L0, L1.y, L1.z, L1.x. */
  getLayer (index: number): Uint16Array {
    const length = this.status.width * this.status.height * 3;

    return this.pixels.subarray(index * length, (index + 1) * length);
  }

  get byteLength (): number {
    let bytes = this.pixels.byteLength;

    for (const { geometry } of this.meshes) {
      bytes += geometry.indices.data.byteLength;
      for (const name in geometry.attributes) {
        bytes += geometry.attributes[name].data.byteLength;
      }
    }

    return bytes;
  }

  getPage (slice: number): Uint16Array {
    const size = this.status.width * this.status.height * 3 * layersPerPage(this.status.directional);

    return this.pixels.subarray(slice * size, (slice + 1) * size);
  }

  getUser (mesh: BakedMesh): LightmapUserData {
    return { ...mesh.user, path: lightmapPath(this.owner, mesh.component.item) };
  }

  /** Apply only to the scene that was sampled. Dispose to restore its original assets. */
  apply (): AppliedLighting {
    const { owner, status, meshes } = this;
    const { width, height, directional } = status;
    const pageLayers = layersPerPage(directional);
    const { engine } = owner;
    const images: Texture[] = [];

    for (let i = 0; i < this.layerCount; i++) {
      images.push(new Texture(engine, {
        sourceType: TextureSourceType.data,
        data: { data: this.getLayer(i), width, height },
        type: glContext.HALF_FLOAT, format: glContext.RGB, target: glContext.TEXTURE_2D,
        minFilter: glContext.LINEAR, magFilter: glContext.LINEAR,
        wrapS: glContext.CLAMP_TO_EDGE, wrapT: glContext.CLAMP_TO_EDGE,
        flipY: false, generateMipmap: false,
      }));
    }
    const texture = new Texture2DArray(engine);
    const data = new LightmapGIData(engine);

    texture.images = images;
    data.usesSphericalHarmonics = directional;
    data.lightmap.bicubicFilter = status.bicubicFilter;
    data.lightmapTextures = [texture];
    const originals = new Map<MeshComponent, Geometry>();
    const geometries: Geometry[] = [];

    for (const { component, geometry } of meshes) {
      const replacement = Geometry.create(engine, geometry);

      replacement.subMeshes = geometry.subMeshes;
      geometries.push(replacement);
      originals.set(component, component.geometry!);
      component.geometry = replacement;
    }
    const existing = owner.getComponents(LightmapGI).find(component => component.enabled);
    const lightmap = existing ?? owner.addComponent(LightmapGI);
    const previous = lightmap.lightData;

    if (!existing) {
      // This temporary component belongs to the displayed bake, outside the editable scene.
      lightmap.isVisualizationComponent = true;
    }
    const refreshUsers = () => {
      data.clearUsers();
      for (const mesh of meshes) {
        // Detached items keep their geometry for undo, but have no scene path.
        if (!owner.composition || mesh.component.item.composition !== owner.composition) {
          continue;
        }
        data.addUser(lightmapPath(owner, mesh.component.item), mesh.user.uvScale, mesh.user.sliceIndex);
      }
    };

    refreshUsers();
    lightmap.lightData = data;

    return {
      bake: this,
      lightmap,
      originals,
      refreshUsers,
      update (bake) {
        if (bake.meshes !== meshes || bake.owner !== owner || bake.status.directional !== directional) {
          return false;
        }
        this.bake = bake;
        data.lightmap.bicubicFilter = bake.status.bicubicFilter;
        for (let i = 0; i < images.length; i++) {
          images[i].updateSource({ data: { data: bake.getLayer(i), width, height } });
        }
        texture.images = images;

        return true;
      },
      dispose () {
        if (lightmap.isRegistered) {
          if (existing) {
            lightmap.lightData = previous;
          } else {
            lightmap.dispose();
          }
        }
        for (const [component, original] of originals) {
          if (component.isRegistered) {
            for (const material of component.materials) {
              if (material.getTexture('_LightmapTextures') === texture) {
                material.removeTexture('_LightmapTextures');
              }
              for (let i = 0; i < pageLayers; i++) {
                const name = `_LightmapLayers[${i}]`;
                const layer = material.getTexture(name);

                if (layer && images.includes(layer)) {
                  material.removeTexture(name);
                }
              }
            }
            component.geometry = original;
          }
        }
        for (const geometry of geometries) {
          geometry.dispose();
        }
        data.dispose();
        texture.dispose();
        for (const image of images) {
          image.dispose();
        }
      },
    };
  }
}
