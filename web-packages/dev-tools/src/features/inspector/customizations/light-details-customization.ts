import { math, SerializationHelper, spec } from '@galacean/effects';
import {
  AreaLightType, BakeMode, DEFAULT_SHADOW_SETTINGS, LightComponent, LightShadows,
  type LightComponentData, type LightShadowOptions, type ModelLightType, type SoftShadowQuality,
} from '@galacean/effects-plugin-model';
import type { DetailsCustomization } from '../../../framework/registry/details-customization';
import { detailsCustomization } from '../../../framework/registry/editor-registry';
import type { PropertyGroup } from '../../../ui/property-editor/property-sheet';
import { sceneWorkspace } from '../../scene/scene-workspace';

const lightTypes: ModelLightType[] = [spec.LightType.directional, spec.LightType.point, spec.LightType.spot, AreaLightType.Rectangle, spec.LightType.ambient];
const typeNames = ['Directional', 'Point', 'Spot', 'Area', 'Ambient'];
const bakeModes = [BakeMode.Dynamic, BakeMode.Static, BakeMode.Disabled];

interface LightProperties extends LightShadowOptions {
  lightType?: ModelLightType,
  areaSize?: math.Vector2Like,
  color?: spec.ColorData,
  intensity?: number,
  range?: number,
  innerConeAngle?: number,
  outerConeAngle?: number,
  followCamera?: boolean,
}

@detailsCustomization(LightComponent)
export class LightDetailsCustomization implements DetailsCustomization {
  target: LightComponent;

  getSearchTerms (): string[] {
    return ['Type', ...typeNames, 'Bake Mode', 'Shape', 'Rectangle', 'Width', 'Height', 'Color', 'Intensity', 'Range', 'Inner Cone Angle', 'Outer Cone Angle', 'Follow Camera',
      'Shadows', 'Mode', 'Hard', 'Soft', 'PCF', 'Strength', 'Depth Bias', 'Normal Bias', 'Near Plane', 'Soft Shadow Quality'];
  }

  build (group: PropertyGroup): void {
    const component = this.target;
    const area = () => component.isAreaLight;
    const spot = () => component.lightType === spec.LightType.spot;
    const hasRange = () => component.lightType === spec.LightType.point || spot() || area();

    const edit = (properties: LightProperties): void => {
      const { lightType, lightBakeMode, color, intensity, followCamera } = component;
      const data: LightComponentData = {
        ...component.definition, lightType, lightBakeMode, color: { ...color }, intensity, followCamera,
        dataType: spec.DataType.LightComponent, id: component.definition.id, item: { id: component.item.getInstanceId() }, enabled: component.enabled,
      };

      if (hasRange()) {
        data.range = component.range;
      }
      if (spot()) {
        data.innerConeAngle = component.innerConeAngle;
        data.outerConeAngle = component.outerConeAngle;
      }

      Object.assign(data, properties);
      if (data.lightType === AreaLightType.Rectangle) {
        data.lightBakeMode = BakeMode.Static;
        data.followCamera = false;
        data.areaSize = properties.areaSize ?? { x: component.areaSize.x, y: component.areaSize.y };
      } else {
        delete data.areaSize;
      }
      SerializationHelper.deserialize(data, component);
    };

    group.choice('Type', { read: () => lightTypes.indexOf(component.lightType), write: index => {
      const lightType = lightTypes[index];

      const properties: LightProperties = { lightType };

      if (lightType === AreaLightType.Rectangle) {
        properties.range = component.range > 0 ? component.range : 10;
      } else if (!hasRange() && (lightType === spec.LightType.point || lightType === spec.LightType.spot)) {
        properties.range = component.definition.range ?? 10;
      }
      edit(properties);
      group.sheet.invalidateRows();
    } }, typeNames);
    group.choice('Bake Mode', {
      read: () => bakeModes.indexOf(component.lightBakeMode),
      write: index => {
        component.lightBakeMode = bakeModes[index];
      },
    }, ['Dynamic', 'Static', 'Disabled'], {
      visible: () => component.lightType !== spec.LightType.ambient && !component.followCamera && !area(),
      tooltip: 'Dynamic bakes indirect light. Static also bakes direct light and shadows. Disabled keeps this light real-time. Rebuild lighting after changing the mode.',
    });
    group.readOnly('Bake Mode', () => 'Baked').options.visible = area;
    group.readOnly('Shape', () => 'Rectangle').options.visible = area;
    const dimension = { min: 0, step: 0.01 };

    group.number('Width', { read: () => component.areaSize.x, write: x => edit({ areaSize: { x, y: component.areaSize.y } }) }, dimension, { visible: area });
    group.number('Height', { read: () => component.areaSize.y, write: y => edit({ areaSize: { x: component.areaSize.x, y } }) }, dimension, { visible: area });
    group.color('Color', { read: () => component.color.clone(), write: ({ r, g, b, a }) => edit({ color: { r, g, b, a } }) });
    group.slider('Intensity', { read: () => component.intensity, write: intensity => edit({ intensity }) }, { min: 0, max: 10, allowGreater: true });
    group.number('Range', { read: () => component.range, write: range => edit({ range }) },
      { min: -1 }, { visible: () => hasRange() && !area(), tooltip: 'Negative values disable the range cutoff. The minimum finite range is 0.01.' });
    group.number('Range', { read: () => component.range, write: range => edit({ range }) }, { min: 0 }, { visible: area });

    const degrees = { min: 0, max: 179, step: .1, precision: 1, suffix: '°' };

    group.slider('Inner Cone Angle', { read: () => math.radToDeg(component.innerHalfAngle) * 2, write: value => {
      const innerConeAngle = math.degToRad(value / 2);

      edit(innerConeAngle > component.outerHalfAngle ? { innerConeAngle, outerConeAngle: innerConeAngle } : { innerConeAngle });
    } }, degrees, { visible: spot });
    group.slider('Outer Cone Angle', { read: () => math.radToDeg(component.outerHalfAngle) * 2, write: value => {
      const outerConeAngle = math.degToRad(value / 2);

      edit(outerConeAngle < component.innerHalfAngle ? { outerConeAngle, innerConeAngle: outerConeAngle } : { outerConeAngle });
    } }, { ...degrees, min: 2.6 }, { visible: spot });
    group.boolean('Follow Camera', { read: () => component.followCamera, write: followCamera => edit({ followCamera }) },
      { visible: () => component.lightType !== spec.LightType.ambient && !area() });

    const shadow = group.group('shadows', 'Shadows');
    const enabled = () => component.shadows !== LightShadows.None;
    const customBias = () => enabled() && !component.usePipelineSettings;
    const bias = { min: 0, max: 10, step: 0.01 };

    shadow.visibleWhen = () => component.lightType === spec.LightType.directional;
    shadow.choice('Mode', {
      read: () => component.shadows,
      write: (shadows: LightShadows) => {
        edit({ shadows });
        group.sheet.invalidateRows();
      },
    }, ['None', 'Hard', 'Soft (PCF)'], {
      tooltip: 'Only the main directional light casts real-time shadows. Set Sun Source in Composition → Rendering or leave it on Automatic to use the brightest visible directional light.',
      warning: () => {
        const settings = sceneWorkspace.current?.modelRenderSettings;

        if (enabled() && !(settings?.supportsMainLightShadows ?? DEFAULT_SHADOW_SETTINGS.supportsMainLightShadows)) {
          return 'Enable Main Light Shadows in Composition → Rendering → Shadows.';
        }
        if (component.shadows === LightShadows.Soft && !(settings?.supportsSoftShadows ?? DEFAULT_SHADOW_SETTINGS.supportsSoftShadows)) {
          return 'This light casts hard shadows. Enable Soft Shadows in Composition → Rendering → Shadows.';
        }
      },
    });
    shadow.slider('Strength', { read: () => component.shadowStrength, write: shadowStrength => edit({ shadowStrength }) },
      { min: 0, max: 1, step: 0.01 }, { visible: enabled });
    shadow.choice('Bias', {
      read: () => component.usePipelineSettings ? 0 : 1,
      write: index => {
        edit({ usePipelineSettings: index === 0 });
        group.sheet.invalidateRows();
      },
    }, ['Use Pipeline Settings', 'Custom'], { visible: enabled });
    shadow.number('Depth Bias', { read: () => component.shadowBias, write: shadowBias => edit({ shadowBias }) },
      bias, { visible: customBias, tooltip: 'Offset along the light direction in shadow map texels.' });
    shadow.number('Normal Bias', { read: () => component.shadowNormalBias, write: shadowNormalBias => edit({ shadowNormalBias }) },
      bias, { visible: customBias, tooltip: 'Offset along the surface normal in shadow map texels.' });
    shadow.slider('Near Plane', { read: () => component.shadowNearPlane, write: shadowNearPlane => edit({ shadowNearPlane }) },
      { min: 0.1, max: 10, step: 0.01 }, { visible: enabled, tooltip: 'Near clip offset for the directional shadow projection.' });
    shadow.choice('Soft Shadow Quality', {
      read: () => component.softShadowQuality,
      write: (softShadowQuality: SoftShadowQuality) => edit({ softShadowQuality }),
    }, ['Use Pipeline Settings', 'Low', 'Medium', 'High'], { visible: () => component.shadows === LightShadows.Soft });
  }
}
