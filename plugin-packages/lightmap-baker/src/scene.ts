import type { Composition, math, Texture, VFXItem } from '@galacean/effects';
import { spec, StaticFlags } from '@galacean/effects';
import { BakeMode, LightComponent, LightmapGI, MeshComponent, PLightType, SkyboxComponent } from '@galacean/effects-plugin-model';

export interface Receiver {
  component: MeshComponent,
  world: math.Matrix4,
}

export interface BakeScene {
  owner: VFXItem,
  receivers: Receiver[],
  lights: number[],
  occluders: Receiver[],
  sky?: Texture,
  skyIntensity: number,
}

function addLight (scene: BakeScene, light: LightComponent): void {
  if (light.lightBakeMode === BakeMode.Disabled || light.followCamera || light.lightType === spec.LightType.ambient) {
    return;
  }
  const position = light.getWorldPosition();
  const direction = light.getWorldDirection().normalize();
  const { r, g, b } = light.color;
  const outer = Math.max(1e-3, Math.min(Math.PI / 2, light.outerConeAngle));
  const inner = Math.max(0, Math.min(outer, light.innerConeAngle));

  scene.lights.push(
    position.x, position.y, position.z, light.range,
    direction.x, direction.y, direction.z, PLightType[light.lightType],
    light.intensity * r, light.intensity * g, light.intensity * b, light.lightBakeMode,
    Math.cos(outer), Math.cos(inner), 0, 0,
  );
}

export function collectScene (composition: Composition): BakeScene {
  const root = composition.sceneRoot;
  const scene: BakeScene = { owner: root, receivers: [], lights: [], occluders: [], skyIntensity: 0 };
  let lightmap: LightmapGI | undefined;

  function visit (item: VFXItem, nested: boolean): void {
    if (!item.isActive || !item.isVisible) {
      return;
    }
    for (const component of item.components) {
      if (!component.enabled || component.isVisualizationComponent) {
        continue;
      }
      if (component instanceof MeshComponent) {
        if (!component.hide && !component.rootBone && !component.morph && !component.defaultMorphWeights) {
          const list = item.staticFlags & StaticFlags.Lightmap ? scene.receivers : scene.occluders;

          list.push({ component, world: item.transform.getWorldMatrix() });
        }
      } else if (component instanceof LightComponent) {
        addLight(scene, component);
      } else if (component instanceof SkyboxComponent) {
        scene.sky = component.environmentTexture;
        scene.skyIntensity = component.intensity;
      } else if (component instanceof LightmapGI) {
        if (nested || lightmap) {
          throw new Error('A single atlas cannot replace multiple or nested LightmapGI components.');
        }
        lightmap = component;
        scene.owner = item;
      }
    }
    for (const child of item.children) {
      visit(child, nested || child.type === spec.ItemType.composition);
    }
  }

  visit(root, false);
  if (!scene.receivers.length) {
    throw new Error('The composition has no static meshes eligible for lightmap baking.');
  }

  return scene;
}

// Derive the path from the current hierarchy so renaming a mesh before saving keeps its binding.
export function lightmapPath (owner: VFXItem, target: VFXItem): string {
  const ancestors: VFXItem[] = [];
  const segments: string[] = [];

  for (let node: VFXItem | undefined = target; node; node = node.parent) {
    ancestors.push(node);
  }
  while (!ancestors.includes(owner)) {
    segments.push('..');
    owner = owner.parent!;
  }
  for (let i = ancestors.indexOf(owner) - 1; i >= 0; i--) {
    const { name } = ancestors[i];

    if (!name || name === '.' || name === '..' || name.includes('/')) {
      throw new Error(`Rename "${name}" before baking. Lightmap paths require a name without "/" and reserve "." and "..".`);
    }
    segments.push(name);
  }

  return segments.join('/') || '.';
}
