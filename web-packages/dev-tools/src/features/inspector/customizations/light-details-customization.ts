import { math, SerializationHelper, spec } from '@galacean/effects';
import { ModelLightComponent } from '@galacean/effects-plugin-model';
import type { DetailsCustomization } from '../../../framework/registry/details-customization';
import { detailsCustomization } from '../../../framework/registry/editor-registry';
import type { PropertyGroup } from '../../../ui/property-editor/property-sheet';

const lightTypes = [spec.LightType.directional, spec.LightType.point, spec.LightType.spot, spec.LightType.ambient];
const typeNames = ['Directional', 'Point', 'Spot', 'Ambient'];

@detailsCustomization(ModelLightComponent)
export class LightDetailsCustomization implements DetailsCustomization {
  target: ModelLightComponent;

  getSearchTerms (): string[] {
    return ['Light Type', ...typeNames, 'Intensity', 'Light Color', 'Attenuation Radius', 'Inner Cone Angle', 'Outer Cone Angle', 'Follow Camera'];
  }

  build (group: PropertyGroup): void {
    const component = this.target;

    if (!component.data) { return; }
    const read = () => component.data!;
    const edit = (properties: Partial<spec.ModelLightComponentData>): void => {
      const data = { ...read(), ...properties, id: component.definition.id, item: { id: component.item.getInstanceId() }, enabled: component.enabled };

      SerializationHelper.deserialize(data, component);
    };
    const build = (light: PropertyGroup): void => {
      light.clear();
      light.choice('Light Type', { read: () => lightTypes.indexOf(read().lightType), write: index => {
        const lightType = lightTypes[index];

        edit(lightType === spec.LightType.spot && read().outerConeAngle === undefined ? { lightType, outerConeAngle: Math.PI / 4 } : { lightType });
        build(light);
      } }, typeNames);
      light.slider('Intensity', { read: () => read().intensity, write: intensity => edit({ intensity }) }, { min: 0, max: 10, allowGreater: true });
      light.color('Light Color', { read: () => {
        const { r, g, b, a } = read().color;

        return new math.Color(r, g, b, a ?? 1);
      }, write: ({ r, g, b, a }) => edit({ color: { r, g, b, a } }) });

      const type = read().lightType;

      if (type === spec.LightType.point || type === spec.LightType.spot) {
        light.number('Attenuation Radius', { read: () => Math.max(0, read().range ?? 0), write: range => edit({ range }) },
          { min: 0 }, { tooltip: 'Zero gives the light unlimited range.' });
      }
      if (type === spec.LightType.spot) {
        const inner = () => read().innerConeAngle ?? 0;
        const outer = () => read().outerConeAngle ?? Math.PI;
        const degrees = { min: 0, max: Math.max(90, math.radToDeg(outer())), step: .1, precision: 1, suffix: '°' };

        light.slider('Inner Cone Angle', { read: () => math.radToDeg(inner()), write: value => {
          const innerConeAngle = math.degToRad(value);

          edit(innerConeAngle > outer() ? { innerConeAngle, outerConeAngle: innerConeAngle } : { innerConeAngle });
        } }, degrees);
        light.slider('Outer Cone Angle', { read: () => math.radToDeg(outer()), write: value => {
          const outerConeAngle = math.degToRad(value);

          edit(outerConeAngle < inner() ? { outerConeAngle, innerConeAngle: outerConeAngle } : { outerConeAngle });
        } }, degrees);
      }
      if (type !== spec.LightType.ambient) {
        light.boolean('Follow Camera', { read: () => read().followCamera ?? false, write: followCamera => edit({ followCamera }) });
      }
    };

    build(group.group('Light', 'Light'));
  }
}
