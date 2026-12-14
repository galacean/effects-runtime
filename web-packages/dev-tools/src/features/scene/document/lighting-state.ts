import type { VFXItem } from '@galacean/effects';
import { spec, StaticFlags } from '@galacean/effects';
import type { LightingBake } from '@galacean/effects-plugin-lightmap-baker';
import { BakeMode, LightComponent, MeshComponent, SkyboxComponent } from '@galacean/effects-plugin-model';
import type { SceneSerializer } from '../serialization/scene-serializer';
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

function meshInputs (mesh: MeshComponent, serializer: SceneSerializer): string {
  const geometry = serializer.lighting?.originals.get(mesh) ?? mesh.geometry;
  const values: (string | number | null | undefined)[] = [
    geometry && serializer.id(geometry), mesh.item.staticFlags & StaticFlags.Lightmap, ...mesh.transform.getWorldMatrix().elements,
  ];

  for (const material of mesh.materials) {
    const base = material.getColor('_BaseColorFactor');
    const emission = material.getColor('_EmissiveFactor');

    values.push(material.shader.shaderData?.id, material.stringTags.RenderFace,
      base?.r, base?.g, base?.b, material.getFloat('_MetallicFactor'),
      emission?.r, emission?.g, emission?.b, material.getFloat('_EmissiveIntensity'));
  }

  return JSON.stringify(values);
}

function captureInputs (serializer: SceneSerializer): Map<string, string> {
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
        if (!component.hide && !component.rootBone && !component.morph && !component.defaultMorphWeights) {
          inputs.set(serializer.id(component), meshInputs(component, serializer));
        }
      } else if (component instanceof SkyboxComponent && component.environmentTexture) {
        inputs.set(serializer.id(component), JSON.stringify([serializer.id(component.environmentTexture), component.intensity]));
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

  constructor (private readonly serializer: SceneSerializer, readonly bake?: LightingBake, changes: UnbuiltLightingObject[] = []) {
    this.baked = captureInputs(serializer);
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
      const current = captureInputs(this.serializer);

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
