import { math, SerializationHelper, spec } from '@galacean/effects';
import { BakeMode, LightComponent, type LightComponentData } from '@galacean/effects-plugin-model';
import type { DetailsCustomization } from '../../../framework/registry/details-customization';
import { detailsCustomization } from '../../../framework/registry/editor-registry';
import type { PropertyGroup } from '../../../ui/property-editor/property-sheet';

const lightTypes = [spec.LightType.directional, spec.LightType.point, spec.LightType.spot, spec.LightType.ambient];
const typeNames = ['Directional', 'Point', 'Spot', 'Ambient'];
const bakeModes = [BakeMode.Dynamic, BakeMode.Static, BakeMode.Disabled];

@detailsCustomization(LightComponent)
export class LightDetailsCustomization implements DetailsCustomization {
  target: LightComponent;

  getSearchTerms (): string[] {
    return ['Type', ...typeNames, 'Bake Mode', 'Color', 'Intensity', 'Range', 'Inner Cone Angle', 'Outer Cone Angle', 'Follow Camera'];
  }

  build (group: PropertyGroup): void {
    const component = this.target;

    const edit = (properties: Partial<spec.ModelLightComponentData>): void => {
      const { lightType, lightBakeMode, color, intensity, followCamera } = component;
      const data: LightComponentData = {
        ...component.definition, lightType, lightBakeMode, color: { ...color }, intensity, followCamera,
        dataType: spec.DataType.LightComponent, id: component.definition.id, item: { id: component.item.getInstanceId() }, enabled: component.enabled,
      };

      if (lightType === spec.LightType.point || lightType === spec.LightType.spot) { data.range = component.range; }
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

      edit(lightType === spec.LightType.spot && component.definition.outerConeAngle === undefined ? { lightType, outerConeAngle: Math.PI / 4 } : { lightType });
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
    group.number('Range', { read: () => Math.max(0, component.range), write: range => edit({ range }) },
      { min: 0 }, { visible: hasRange, tooltip: 'Zero gives the light unlimited range.' });

    const degrees = { min: 0, max: Math.max(90, math.radToDeg(component.definition.outerConeAngle ?? component.outerConeAngle)), step: .1, precision: 1, suffix: '°' };

    group.slider('Inner Cone Angle', { read: () => math.radToDeg(component.innerConeAngle), write: value => {
      const innerConeAngle = math.degToRad(value);

      edit(innerConeAngle > component.outerConeAngle ? { innerConeAngle, outerConeAngle: innerConeAngle } : { innerConeAngle });
    } }, degrees, { visible: spot });
    group.slider('Outer Cone Angle', { read: () => math.radToDeg(component.outerConeAngle), write: value => {
      const outerConeAngle = math.degToRad(value);

      edit(outerConeAngle < component.innerConeAngle ? { outerConeAngle, innerConeAngle: outerConeAngle } : { outerConeAngle });
    } }, degrees, { visible: spot });
    group.boolean('Follow Camera', { read: () => component.followCamera, write: followCamera => edit({ followCamera }) },
      { visible: () => component.lightType !== spec.LightType.ambient });
  }
}
