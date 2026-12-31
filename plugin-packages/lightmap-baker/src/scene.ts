import type { Composition, Texture, VFXItem } from '@galacean/effects';
import { math, spec, StaticFlags } from '@galacean/effects';
import { BakeMode, LightComponent, LightmapGI, MeshComponent, SkyboxComponent } from '@galacean/effects-plugin-model';

export interface Receiver {
  component: MeshComponent,
  world: math.Matrix4,
}

export interface BakeScene {
  owner: VFXItem,
  receivers: Receiver[],
  lights: number[],
  occluders: Receiver[],
  ambientColor: math.Vector3,
  sky?: Texture,
  skyIntensity: number,
}

function addLight (scene: BakeScene, light: LightComponent): void {
  const { r, g, b } = light.color;

  if (light.lightType === spec.LightType.ambient) {
    if (light.intensity > 0) {
      scene.ambientColor.addScaledVector(new math.Vector3(r, g, b), light.intensity);
    }

    return;
  }
  if (light.lightBakeMode === BakeMode.Disabled || light.followCamera) {
    return;
  }
  const position = light.getWorldPosition();

  if (light.isAreaLight) {
    const { x: width, y: height } = light.areaSize;

    if (width <= 0 || height <= 0) {
      return;
    }
    const { rotation } = light.transform.getWorldMatrix().getTransform();
    const direction = new math.Vector3(0, 0, -1).applyQuaternion(rotation);
    const right = new math.Vector3(1, 0, 0).applyQuaternion(rotation);
    const dilatedRange = light.range + Math.hypot(width, height) * 0.5;
    // Include the Lambertian factor once before integrating the rectangle's solid angle.
    const intensity = light.intensity / Math.PI;

    scene.lights.push(
      position.x, position.y, position.z, width,
      direction.x, direction.y, direction.z, height,
      intensity * r, intensity * g, intensity * b, light.lightBakeMode,
      right.x, right.y, right.z, dilatedRange,
    );

    return;
  }
  const direction = light.getWorldDirection().normalize();
  const attenuation = light.getAttenuation();

  scene.lights.push(
    position.x, position.y, position.z, 0,
    direction.x, direction.y, direction.z, 0,
    light.intensity * r, light.intensity * g, light.intensity * b, light.lightBakeMode,
    attenuation.x, attenuation.y, attenuation.z, attenuation.w,
  );
}

export function collectScene (composition: Composition): BakeScene {
  const root = composition.sceneRoot;
  const scene: BakeScene = {
    owner: root, receivers: [], lights: [], occluders: [], ambientColor: new math.Vector3(), skyIntensity: 0,
  };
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
        if (!component.forceRenderingOff && !component.rootBone && !component.morph && !component.defaultMorphWeights) {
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
          throw new Error('A bake cannot replace multiple or nested LightmapGI components.');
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

function duplicateChildNames (parent: VFXItem): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const child of parent.children) {
    if (seen.has(child.name)) {
      duplicates.add(child.name);
    }
    seen.add(child.name);
  }

  return duplicates;
}

// Derive the path from the current hierarchy so renaming a mesh before saving keeps its binding.
export function lightmapPath (owner: VFXItem, target: VFXItem, duplicateNames?: Map<VFXItem, Set<string>>): string {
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
    if (duplicateNames) {
      const parent = ancestors[i + 1];
      let names = duplicateNames.get(parent);

      if (!names) {
        names = duplicateChildNames(parent);
        duplicateNames.set(parent, names);
      }
      if (names.has(name)) {
        throw new Error(`Ambiguous lightmap path "${segments.join('/')}". Give siblings named "${name}" under "${parent.name}" unique names.`);
      }
    }
  }

  return segments.join('/') || '.';
}
