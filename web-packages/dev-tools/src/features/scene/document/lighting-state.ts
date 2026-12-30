import type { VFXItem } from '@galacean/effects';
import { spec, StaticFlags } from '@galacean/effects';
import type { LightingBake } from '@galacean/effects-plugin-lightmap-baker';
import { BakeMode, LightComponent, MeshComponent, SkyboxComponent } from '@galacean/effects-plugin-model';
import type { SceneDocument } from './scene-document';
import type { UnbuiltLightingObject } from './scene-types';

function lightInputs (light: LightComponent): string | undefined {
  const { lightType, lightBakeMode, intensity, color: { r, g, b } } = light;

  if (lightType === spec.LightType.ambient) {
    return intensity > 0 ? JSON.stringify([lightType, intensity, r, g, b]) : undefined;
  }
  if (lightBakeMode === BakeMode.Disabled || light.followCamera) {
    return;
  }
  const values = [lightType, lightBakeMode, intensity, r, g, b];

  if (lightType !== spec.LightType.directional) {
    values.push(...light.getWorldPosition().toArray(), light.range);
  }
  if (light.isAreaLight) {
    const { x, y } = light.areaSize;

    if (x <= 0 || y <= 0) {
      return;
    }
    values.push(x, y, ...light.transform.getWorldMatrix().getTransform().rotation.toArray());
  } else if (lightType !== spec.LightType.point) {
    values.push(...light.getWorldDirection().normalize().toArray());
    if (lightType === spec.LightType.spot) {
      values.push(light.innerConeAngle, light.outerConeAngle);
    }
  }

  return JSON.stringify(values);
}

function meshInputs (mesh: MeshComponent, document: SceneDocument): string {
  const { serializer } = document;
  const geometry = serializer.lighting?.originals.get(mesh) ?? mesh.geometry;
  const values: (string | number | boolean | null | undefined)[] = [
    geometry && serializer.id(geometry), mesh.item.staticFlags & StaticFlags.Lightmap, ...mesh.transform.getWorldMatrix().elements,
  ];

  if (mesh.item.staticFlags & StaticFlags.Lightmap) {
    values.push(mesh.lightmapTexelSize, document.lightmapTexelScale * mesh.lightmapTexelScale, document.lightmapSettings.bicubicFilter);
  }
  for (const material of mesh.materials) {
    const base = material.getColor('_BaseColorFactor');
    const emission = material.getColor('_EmissiveFactor');

    values.push(material.shader.shaderData?.id, material.stringTags.RenderFace,
      base?.r, base?.g, base?.b, material.getFloat('_MetallicFactor'),
      emission?.r, emission?.g, emission?.b, material.getFloat('_EmissiveIntensity'));
  }

  return JSON.stringify(values);
}

function captureInputs (document: SceneDocument): Map<string, string> {
  const { serializer } = document;
  const inputs = new Map<string, string>();

  function visit (item: VFXItem): void {
    if (!item.isActive || !item.isVisible) {
      return;
    }
    for (const component of item.components) {
      if (!component.enabled || component.isVisualizationComponent) {
        continue;
      }
      if (component instanceof LightComponent) {
        const values = lightInputs(component);

        if (values !== undefined) {
          inputs.set(serializer.id(component), values);
        }
      } else if (component instanceof MeshComponent) {
        if (!component.forceRenderingOff && !component.rootBone && !component.morph && !component.defaultMorphWeights) {
          inputs.set(serializer.id(component), meshInputs(component, document));
        }
      } else if (component instanceof SkyboxComponent && component.environmentTexture) {
        const texture = component.environmentTexture;

        inputs.set(serializer.id(component), JSON.stringify([
          serializer.id(texture), component.intensity, texture.gammaSpace, texture.useSRGBBuffer, !!texture.source.isRGBD,
        ]));
      }
    }
    for (const child of item.children) {
      visit(child);
    }
  }

  visit(serializer.composition.sceneRoot);

  return inputs;
}

/** Keep the build baseline independent of scene saves and temporary preview meshes. */
export class LightingState {
  private readonly baked: Map<string, string>;
  private revision?: number;
  private changes: UnbuiltLightingObject[] = [];

  constructor (private readonly document: SceneDocument, readonly bake?: LightingBake, changes: UnbuiltLightingObject[] = []) {
    this.baked = captureInputs(document);
    // The saved scene already contains all unchanged inputs. Restore only the differences.
    for (const { id, baked } of changes) {
      if (baked === null) {
        this.baked.delete(id);
      } else {
        this.baked.set(id, baked);
      }
    }
  }

  unbuiltObjects (revision: number): UnbuiltLightingObject[] {
    if (this.revision !== revision) {
      const current = captureInputs(this.document);

      this.changes = [];
      for (const [id, baked] of this.baked) {
        if (current.get(id) !== baked) {
          this.changes.push({ id, baked });
        }
        current.delete(id);
      }
      for (const id of current.keys()) {
        this.changes.push({ id, baked: null });
      }
      this.revision = revision;
    }

    return this.changes;
  }
}
