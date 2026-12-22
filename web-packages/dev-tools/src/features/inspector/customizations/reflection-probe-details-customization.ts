import { ReflectionProbeClearFlags, ReflectionProbeComponent, ReflectionProbeMode } from '@galacean/effects-plugin-model';
import type { DetailsCustomization } from '../../../framework/registry/details-customization';
import { detailsCustomization } from '../../../framework/registry/editor-registry';
import { propertyBinding, type PropertyGroup } from '../../../ui/property-editor/property-sheet';
import { sceneWorkspace } from '../../scene/scene-workspace';
import { bakeSceneReflectionProbes } from '../../scene/serialization/scene-reflection-probes';

const resolutions = [16, 32, 64, 128, 256, 512, 1024];

@detailsCustomization(ReflectionProbeComponent)
export class ReflectionProbeDetailsCustomization implements DetailsCustomization {
  target: ReflectionProbeComponent;

  getSearchTerms (): string[] {
    return ['Type', 'Baked', 'Realtime', 'Custom Cubemap', 'Dynamic Objects', 'Size', 'Center', 'Intensity', 'Importance',
      'Blend Distance', 'Box Projection', 'Resolution', 'HDR', 'Clipping Planes', 'Clear Flags', 'Background', 'Refresh Mode', 'Time Slicing'];
  }

  build (group: PropertyGroup): void {
    const probe = this.target;
    const baked = () => probe.mode === ReflectionProbeMode.Baked;
    const realtime = () => probe.mode === ReflectionProbeMode.Realtime;
    const custom = () => probe.mode === ReflectionProbeMode.Custom;

    group.choice('Type', propertyBinding(probe, 'mode'), ['Baked', 'Realtime', 'Custom']);
    group.reference('Custom Cubemap', propertyBinding(probe, 'customBakedTexture'), 'Cubemap').options.visible = custom;
    group.boolean('Dynamic Objects', propertyBinding(probe, 'renderDynamicObjects'), { visible: custom });
    group.reference('Baked Cubemap', propertyBinding(probe, 'bakedTexture'), 'Cubemap', true).options.visible = baked;
    group.slider('Intensity', propertyBinding(probe, 'intensity'), { min: 0, max: 4, allowGreater: true, step: 0.01 });
    group.number('Importance', {
      read: () => probe.importance,
      write: value => {
        probe.importance = Math.round(value);
      },
    }, { min: probe.engine.displayServer.renderingDevice.gpuCapability.isWebGL2 ? 0 : undefined, step: 1, precision: 0 });
    group.vector('Size', {
      read: () => probe.size.toArray(),
      write: values => {
        probe.size.set(Math.max(0, values[0]), Math.max(0, values[1]), Math.max(0, values[2]));
      },
    }, 3);
    group.vector('Center', {
      read: () => probe.center.toArray(),
      write: values => {
        probe.center.setFromArray(values);
      },
    }, 3);
    group.number('Blend Distance', propertyBinding(probe, 'blendDistance'), { min: 0, step: 0.05 },
      { tooltip: 'Distance from the box faces. Enable Probe Blending under Composition → Rendering.' });
    group.boolean('Box Projection', propertyBinding(probe, 'boxProjection'),
      { tooltip: 'Correct reflections for this volume when Box Projection is enabled under Composition → Rendering.' });
    group.choice('Resolution', {
      read: () => resolutions.indexOf(probe.resolution),
      write: index => {
        probe.resolution = resolutions[index];
      },
    }, ['16', '32', '64', '128', '256', '512', '1024']);
    group.boolean('HDR', propertyBinding(probe, 'hdr'));
    group.choice('Clear Flags', {
      read: () => probe.clearFlags - 1,
      write: index => {
        probe.clearFlags = index + 1;
      },
    }, ['Skybox', 'Solid Color']);
    group.color('Background', propertyBinding(probe, 'backgroundColor'),
      { visible: () => probe.clearFlags === ReflectionProbeClearFlags.SolidColor });
    group.number('Near Clip Plane', {
      read: () => probe.nearClipPlane,
      write: value => {
        probe.nearClipPlane = Math.min(probe.farClipPlane - 0.01, value);
      },
    }, { min: 0.01, step: 0.01 });
    group.number('Far Clip Plane', {
      read: () => probe.farClipPlane,
      write: value => {
        probe.farClipPlane = Math.max(probe.nearClipPlane + 0.01, value);
      },
    }, { step: 1 });
    group.choice('Refresh Mode', propertyBinding(probe, 'refreshMode'), ['On Awake', 'Every Frame', 'Via Scripting'], { visible: realtime });
    group.choice('Time Slicing', propertyBinding(probe, 'timeSlicingMode'), ['All Faces At Once', 'Individual Faces', 'No Time Slicing'],
      { visible: realtime });
    group.button(' ', 'Render Probe', () => probe.renderProbe(), undefined, { visible: realtime, enabled: () => probe.isActiveAndEnabled });
    group.button(' ', 'Bake Reflection Probe', () => {
      void bakeSceneReflectionProbes(sceneWorkspace.current!, probe);
    }, undefined, { visible: () => !realtime(), enabled: () => probe.isActiveAndEnabled && !!sceneWorkspace.current });
  }
}
