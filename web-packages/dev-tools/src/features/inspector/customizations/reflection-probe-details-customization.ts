import type { Button } from '@galacean/effects-plugin-gui';
import { ReflectionProbeClearFlags, ReflectionProbeComponent, ReflectionProbeMode } from '@galacean/effects-plugin-model';
import type { DetailsCustomization } from '../../../framework/registry/details-customization';
import { detailsCustomization } from '../../../framework/registry/editor-registry';
import { EditorDialog } from '../../../ui/controls/dialog';
import { append, label } from '../../../ui/controls/layout';
import { EditorTextField } from '../../../ui/controls/text-field';
import { EditorSplitButton } from '../../../ui/controls/toolbar';
import { propertyBinding, type PropertyGroup } from '../../../ui/property-editor/property-sheet';
import { sceneWorkspace } from '../../scene/scene-workspace';
import { bakeSceneReflectionProbes } from '../../scene/serialization/scene-reflection-probes';

const resolutions = [16, 32, 64, 128, 256, 512, 1024];

function bakeAsNewCubemap (source: Button, probe: ReflectionProbeComponent): void {
  const document = sceneWorkspace.current!;
  const dialog = new EditorDialog(source.engine);
  const name = new EditorTextField(source.engine);
  const baseName = probe.item.name + ' Reflection';
  let suggestedName = baseName;
  let index = 1;

  while (document.scene.textures?.some(texture => texture.name === suggestedName)) {
    suggestedName = baseName + '_' + index++;
  }
  const save = (): void => {
    const value = name.text.trim();

    if (value) {
      dialog.close();
      void bakeSceneReflectionProbes(document, probe, value);
    }
  };

  name.text = suggestedName;
  name.on('textSubmitted', save);
  dialog.onPopup('popupClosed', () => dialog.dispose());
  dialog.show(source, 'Bake as new Cubemap', body => {
    append(body, label(source.engine, 'Cubemap Name'));
    append(body, name);
  }, [
    { label: 'Save', primary: true, enabled: () => !!name.text.trim(), action: save },
    { label: 'Cancel', action: () => dialog.close() },
  ]);
  name.grabFocus();
  name.selectAll();
}

@detailsCustomization(ReflectionProbeComponent)
export class ReflectionProbeDetailsCustomization implements DetailsCustomization {
  target: ReflectionProbeComponent;

  getSearchTerms (): string[] {
    return ['Reflection Probe', 'Type', 'Baked Cubemap', 'Custom Cubemap', 'Dynamic Objects', 'Size', 'Center', 'Intensity', 'Importance',
      'Blend Distance', 'Box Projection', 'Capture Settings', 'Resolution', 'HDR', 'Clipping Planes', 'Clear Flags', 'Background',
      'Refresh Mode', 'Time Slicing', 'Bake'];
  }

  build (parent: PropertyGroup): void {
    const probe = this.target;
    const baked = () => probe.mode === ReflectionProbeMode.Baked;
    const realtime = () => probe.mode === ReflectionProbeMode.Realtime;
    const custom = () => probe.mode === ReflectionProbeMode.Custom;
    const group = parent.group('reflectionProbe', 'Reflection Probe');

    group.choice('Type', {
      read: () => probe.mode,
      write: (mode: ReflectionProbeMode) => {
        if (mode === probe.mode) {
          return;
        }
        probe.mode = mode;
        group.sheet.invalidateRows();
        if (realtime() && probe.isActiveAndEnabled) {
          probe.renderProbe();
        }
      },
    }, ['Baked', 'Realtime', 'Custom']);
    group.choice('Refresh Mode', propertyBinding(probe, 'refreshMode'), ['On Awake', 'Every Frame', 'Via Scripting'], { visible: realtime });
    group.choice('Time Slicing', propertyBinding(probe, 'timeSlicingMode'), ['All Faces At Once', 'Individual Faces', 'No Time Slicing'],
      { visible: realtime });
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
    group.number('Blend Distance', propertyBinding(probe, 'blendDistance'), { min: 0, step: 0.05 }, {
      tooltip: 'Distance from the box faces over which reflections blend.',
      warning: () => sceneWorkspace.current?.modelRenderSettings?.reflectionProbeBlending
        ? undefined : 'Blend Distance has no effect while Probe Blending is off.\nEnable Probe Blending in Composition → Rendering → Reflection Probes.',
    });
    group.boolean('Box Projection', propertyBinding(probe, 'boxProjection'), {
      tooltip: 'Correct reflections based on the position inside the probe box.',
      warning: () => sceneWorkspace.current?.modelRenderSettings?.reflectionProbeBoxProjection
        ? undefined : 'Box Projection is off for this composition.\nEnable Box Projection in Composition → Rendering → Reflection Probes.',
    });

    const capture = parent.group('captureSettings', 'Capture Settings');

    capture.choice('Resolution', {
      read: () => resolutions.indexOf(probe.resolution),
      write: index => {
        probe.resolution = resolutions[index];
      },
    }, ['16', '32', '64', '128', '256', '512', '1024']);
    capture.boolean('HDR', propertyBinding(probe, 'hdr'));
    capture.choice('Clear Flags', {
      read: () => probe.clearFlags - 1,
      write: index => {
        probe.clearFlags = index + 1;
        capture.sheet.invalidateRows();
      },
    }, ['Skybox', 'Solid Color']);
    capture.color('Background', propertyBinding(probe, 'backgroundColor'),
      { visible: () => probe.clearFlags === ReflectionProbeClearFlags.SolidColor });
    capture.number('Near Clip Plane', {
      read: () => probe.nearClipPlane,
      write: value => {
        probe.nearClipPlane = Math.min(probe.farClipPlane - 0.01, value);
      },
    }, { min: 0.01, step: 0.01 });
    capture.number('Far Clip Plane', {
      read: () => probe.farClipPlane,
      write: value => {
        probe.farClipPlane = Math.max(probe.nearClipPlane + 0.01, value);
      },
    }, { step: 1 });

    parent.add(' ', engine => {
      const bake = new EditorSplitButton(engine, 'Bake');

      bake.setCustomMaximumSize(125, -1);
      bake.primary.on('pressed', () => {
        void bakeSceneReflectionProbes(sceneWorkspace.current!, probe);
      });
      bake.dropdown.actions = () => custom()
        ? [{ label: 'Bake as new Cubemap...', action: () => bakeAsNewCubemap(bake.dropdown, probe) }]
        : [{ label: 'Bake All Reflection Probes', action: () => {
          void bakeSceneReflectionProbes(sceneWorkspace.current!);
        } }];

      return bake;
    }, { visible: () => !realtime(), enabled: () => probe.isActiveAndEnabled && !!sceneWorkspace.current });
  }
}
