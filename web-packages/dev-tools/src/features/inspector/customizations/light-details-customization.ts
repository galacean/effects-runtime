import { math, SerializationHelper, spec } from '@galacean/effects';
import { BakeMode, LightComponent, type LightComponentData } from '@galacean/effects-plugin-model';
import type { DetailsCustomization } from '../../../framework/registry/details-customization';
import { detailsCustomization } from '../../../framework/registry/editor-registry';
import type { PropertyGroup } from '../../../ui/property-editor/property-sheet';

const lightTypes = [spec.LightType.directional, spec.LightType.point, spec.LightType.spot, spec.LightType.ambient];
const typeNames = ['Directional', 'Point', 'Spot', 'Ambient'];
const bakeModes = [BakeMode.Dynamic, BakeMode.Static, BakeMode.Disabled];

interface LightProperties {
  lightType?: spec.LightType,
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
    return ['Type', ...typeNames, 'Bake Mode', 'Color', 'Intensity', 'Range', 'Inner Cone Angle', 'Outer Cone Angle', 'Follow Camera'];
  }

  build (group: PropertyGroup): void {
    const component = this.target;

    const edit = (properties: LightProperties): void => {
      const { lightType, lightBakeMode, color, intensity, followCamera } = component;
      const data: LightComponentData = {
        ...component.definition, lightType, lightBakeMode, color: { ...color }, intensity, followCamera,
        dataType: spec.DataType.LightComponent, id: component.definition.id, item: { id: component.item.getInstanceId() }, enabled: component.enabled,
      };

      if (lightType === spec.LightType.point || lightType === spec.LightType.spot) {
        data.range = component.range;
      }
      if (lightType === spec.LightType.spot) {
        data.innerConeAngle = component.innerConeAngle;
        data.outerConeAngle = component.outerConeAngle;
      }

      SerializationHelper.deserialize({ ...data, ...properties }, component);
    };
    const spot = () => component.lightType === spec.LightType.spot;
    const hasRange = () => component.lightType === spec.LightType.point || spot();

    group.choice('Type', { read: () => lightTypes.indexOf(component.lightType), write: index => {
      const lightType = lightTypes[index];

      const properties: LightProperties = { lightType };

      if (!hasRange() && (lightType === spec.LightType.point || lightType === spec.LightType.spot)) {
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
      visible: () => component.lightType !== spec.LightType.ambient && !component.followCamera,
      tooltip: 'Dynamic bakes indirect light. Static also bakes direct light and shadows. Disabled keeps all lighting real-time.',
    });
    group.color('Color', { read: () => component.color.clone(), write: ({ r, g, b, a }) => edit({ color: { r, g, b, a } }) });
    group.slider('Intensity', { read: () => component.intensity, write: intensity => edit({ intensity }) }, { min: 0, max: 10, allowGreater: true });
    group.number('Range', { read: () => component.range, write: range => edit({ range }) },
      { min: -1 }, { visible: hasRange, tooltip: 'Negative values disable the range cutoff. The minimum finite range is 0.01.' });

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
      { visible: () => component.lightType !== spec.LightType.ambient });
  }
}
