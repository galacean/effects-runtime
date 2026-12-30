import { CameraController, spec } from '@galacean/effects';
import { AnimationComponent, MeshComponent, ModelPluginComponent, ReflectionProbeUsage, SkyboxComponent } from '@galacean/effects-plugin-model';
import type { DetailsCustomization } from '../../../framework/registry/details-customization';
import { detailsCustomization } from '../../../framework/registry/editor-registry';
import { propertyBinding, type PropertyGroup } from '../../../ui/property-editor/property-sheet';
import { openLightmap } from '../../assets/editors/asset-editor-registry';
import { sceneWorkspace } from '../../scene/scene-workspace';

@detailsCustomization(MeshComponent)
export class MeshDetailsCustomization implements DetailsCustomization {
  target: MeshComponent;

  getSearchTerms (): string[] {
    return ['Geometry', 'Root Bone', 'Hide Geometry', 'Cast Shadows', 'Receive Shadows', 'Anchor Override', 'Lightmap Texel Scale', 'Hit Behavior', 'Morph Weight', 'Render Order'];
  }

  build (group: PropertyGroup): void {
    const component = this.target;

    if (component.geometry) {
      group.reference('Geometry', propertyBinding(component, 'geometry'), 'Geometry', true);
      if (component.rootBone) { group.reference('Root Bone', propertyBinding(component, 'rootBone'), 'VFXItem', true); }
      group.boolean('Hide Geometry', { read: () => component.hide === true, write: hidden => { component.hide = hidden; } });
      group.boolean('Cast Shadows', propertyBinding(component, 'castShadows'),
        { tooltip: 'Cast real-time shadows from opaque or alpha-clipped surfaces.' });
      group.boolean('Receive Shadows', propertyBinding(component, 'receiveShadows'),
        { tooltip: 'Receive real-time shadows on lit surfaces.' });
      if (!component.rootBone && !component.morph && !component.defaultMorphWeights) {
        group.number('Lightmap Texel Scale', propertyBinding(component, 'lightmapTexelScale'), { min: 0.01, step: 0.0001, precision: 4 },
          { tooltip: 'Multiply the scene texel scale for this mesh only. Higher values add detail when baking.' });
      }
      const binding = component.getLightmapBinding();

      if (binding.lightmap?.lightData?.lightmap.lightTexture) {
        const page = binding.lightmapSliceIndex;

        group.button('Lightmap', `Lightmap_${page}`, () => openLightmap(page), 'texture',
          { tooltip: 'Open the texture editor and highlight this mesh in its atlas.' });
      }

      const items = component.item.composition?.items;

      if (items) {
        const anchors = ['None'];

        for (const item of items) {
          anchors.push(item.name);
        }
        group.choice('Anchor Override', {
          read: () => items.findIndex(item => item.transform === component.probeAnchor) + 1,
          write: index => {
            component.probeAnchor = index === 0 ? null : items[index - 1].transform;
          },
        }, anchors, { enabled: () => component.reflectionProbeUsage !== ReflectionProbeUsage.Off });
      }

      const behavior = spec.InteractBehavior;
      const behaviors: (number | undefined)[] = [undefined, behavior.NONE, behavior.NOTIFY, behavior.RESUME_PLAYER, behavior.REMOVE, behavior.PAUSE];
      const labels = ['Disabled', 'Hit Test Only', 'Notify', 'Resume Player', 'Remove Item', 'Pause Player'];
      const current = component.interaction?.behavior;

      if (!behaviors.includes(current)) { behaviors.push(current); labels.push(String(current)); }
      group.choice('Hit Behavior', {
        read: () => behaviors.indexOf(component.interaction?.behavior),
        write: index => {
          const next = behaviors[index];

          if (next === component.interaction?.behavior) { return; }
          const bounding = component.interaction ?? { type: spec.ModelBoundingType.box };

          component.interaction = { ...bounding, behavior: next };
        },
      }, labels);

      const count = component.morph?.morphWeightsLength ?? component.defaultMorphWeights?.length ?? 0;

      for (let index = 0; index < count; index++) {
        group.number('Morph Weight ' + (index + 1), {
          read: () => component.defaultMorphWeights?.[index] ?? 0,
          write: value => {
            const weights = Array.from({ length: count }, (entry, targetIndex) => component.defaultMorphWeights?.[targetIndex] ?? 0);

            weights[index] = value;
            component.defaultMorphWeights = weights;
            component.morph?.initWeights(weights);
          },
        }, { step: .01 }, { tooltip: 'Default weight before animation is applied.' });
      }
    }
    group.number('Render Order', { read: () => component.priority, write: value => { component.priority = Math.round(value); } }, { step: 1, precision: 0 });
  }
}

@detailsCustomization(SkyboxComponent)
export class SkyboxDetailsCustomization implements DetailsCustomization {
  target: SkyboxComponent;

  getSearchTerms (): string[] { return ['Environment Cubemap', 'Show Background', 'Background Intensity', 'Diffuse Intensity', 'Reflection Intensity']; }

  build (group: PropertyGroup): void {
    const component = this.target;
    const intensity = { min: 0, max: 4, allowGreater: true, step: .01 };

    group.reference('Environment Cubemap', propertyBinding(component, 'environmentTexture'), 'Cubemap', false, false);
    group.boolean('Show Background', propertyBinding(component, 'renderable'));
    group.slider('Background Intensity', propertyBinding(component, 'backgroundIntensity'), intensity, { enabled: () => component.renderable });
    group.slider('Diffuse Intensity', propertyBinding(component, 'intensity'), intensity);
    group.slider('Reflection Intensity', propertyBinding(component, 'reflectionsIntensity'), intensity);
  }
}

@detailsCustomization(AnimationComponent)
export class AnimationDetailsCustomization implements DetailsCustomization {
  target: AnimationComponent;

  getSearchTerms (): string[] { return ['Active Clip', 'Clip Duration']; }

  build (group: PropertyGroup): void {
    const component = this.target;
    const names = component.data?.animationClips.map(({ id }, index) =>
      sceneWorkspace.current?.serializer.object(id)?.definition.name || 'Clip ' + (index + 1)) ?? [];

    group.choice('Active Clip', {
      read: () => component.animation + 1,
      write: index => { component.animation = index - 1; },
    }, ['None', ...names]);
    group.readOnly('Clip Duration', () => {
      const clip = component.clips[component.animation];

      return clip ? clip.duration.toFixed(2) + ' s' : '—';
    });
  }
}

@detailsCustomization(CameraController)
export class CameraDetailsCustomization implements DetailsCustomization {
  target: CameraController;

  getSearchTerms (): string[] { return ['Field of View', 'FOV Axis', 'Near Clip', 'Far Clip']; }

  build (group: PropertyGroup): void {
    const component = this.target;
    const modes = [spec.CameraClipMode.landscape, spec.CameraClipMode.portrait];

    group.slider('Field of View', propertyBinding(component, 'fov'), { min: 1, max: 179, step: .1, suffix: '°' });
    group.choice('FOV Axis', {
      read: () => component.clipMode === spec.CameraClipMode.portrait ? 1 : 0,
      write: index => { component.clipMode = modes[index]; },
    }, ['Vertical', 'Horizontal']);
    group.number('Near Clip', {
      read: () => component.near,
      write: near => { if (near > 0 && near < component.far) { component.near = near; } },
    }, { min: 0, step: .01 });
    group.number('Far Clip', {
      read: () => component.far,
      write: far => { if (far > component.near) { component.far = far; } },
    }, { min: 0, step: .1 });
  }
}

@detailsCustomization(ModelPluginComponent)
export class ModelPluginDetailsCustomization implements DetailsCustomization {
  target: ModelPluginComponent;

  getSearchTerms (): string[] { return ['Active Meshes', 'Active Lights', 'Active Skybox']; }

  build (group: PropertyGroup): void {
    const component = this.target;

    group.readOnly('Active Meshes', () => String(component.scene.meshList.length));
    group.readOnly('Active Lights', () => String(component.scene.lightCount));
    group.readOnly('Active Skybox', () => component.scene.skybox?.item.name ?? 'None');
  }
}
