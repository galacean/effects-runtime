import type { Control } from '@galacean/effects-plugin-gui';
import { editorCommands } from '../../../framework/commands/editor-commands';
import { EditorComboBox, type EditorChoice } from '../../../ui/controls/combo-box';
import { EditorDialog } from '../../../ui/controls/dialog';
import { append } from '../../../ui/controls/layout';
import type { MenuAction } from '../../../ui/controls/menu';
import { PropertySheet, propertyBinding, type ValueBinding } from '../../../ui/property-editor/property-sheet';
import { sceneWorkspace } from '../scene-workspace';

enum LightingQuality {
  Production = 'Production',
  High = 'High',
  Medium = 'Medium',
  Preview = 'Preview',
}

interface LightingSamples {
  rays: number,
  cacheSamples: number,
}

export interface LightmapBakeSettings extends LightingSamples {
  resolution: number,
  bounces: number,
  cacheSize: number,
  denoise: boolean,
  stitchSeams: boolean,
  fillGutters: boolean,
}

const presets: Record<LightingQuality, LightingSamples> = {
  [LightingQuality.Production]: { rays: 1024, cacheSamples: 64 },
  [LightingQuality.High]: { rays: 512, cacheSamples: 32 },
  [LightingQuality.Medium]: { rays: 128, cacheSamples: 16 },
  [LightingQuality.Preview]: { rays: 32, cacheSamples: 4 },
};

const qualities = Object.values(LightingQuality);

function matchingQuality (settings: LightingSamples): LightingQuality | undefined {
  for (const quality of qualities) {
    const preset = presets[quality];

    if (settings.rays === preset.rays && settings.cacheSamples === preset.cacheSamples) {
      return quality;
    }
  }
}

function previewSettings (settings: LightmapBakeSettings): LightmapBakeSettings {
  return { ...settings, ...presets.Preview, cacheSize: Math.min(settings.cacheSize, 128), denoise: false };
}

export class LightmapSettingsDialog extends EditorDialog {
  options: LightmapBakeSettings = {
    ...presets.Medium,
    resolution: 2048,
    bounces: 4,
    cacheSize: 256,
    denoise: true,
    stitchSeams: true,
    fillGutters: true,
  };
  previewOptions = previewSettings(this.options);

  get quality (): string {
    return matchingQuality(this.options) ?? 'Custom';
  }

  qualityActions (source: Control): MenuAction[] {
    const actions: MenuAction[] = [];
    const selected = matchingQuality(this.options);

    for (const quality of qualities) {
      actions.push({ label: quality, checked: quality === selected, action: () => {
        Object.assign(this.options, presets[quality]);
      } });
    }
    if (!selected) {
      actions.push({ label: 'Custom…', checked: true, enabled: !!sceneWorkspace.current, action: () => this.open(source) });
    }

    return actions;
  }

  open (source: Control): void {
    const document = sceneWorkspace.current!;
    const density = { texelScale: document.lightmapTexelScale };
    const draft = { ...this.options };
    const lighting = document.lightmapSettings;
    const apply = () => {
      this.options = draft;
      const preview = previewSettings(draft);
      let key: keyof LightmapBakeSettings;

      for (key in preview) {
        if (preview[key] !== this.previewOptions[key]) {
          this.previewOptions = preview;

          break;
        }
      }
      document.setLightmapSettings(lighting, density.texelScale);
      this.close();
    };
    const integer = (key: 'resolution' | 'rays' | 'bounces' | 'cacheSize' | 'cacheSamples'): ValueBinding<number> => ({
      read: () => draft[key],
      write: value => {
        draft[key] = Math.round(value);
      },
    });

    this.canceled = () => document.previewLightmapSpecular();
    this.show(source, 'Lightmap Settings', body => {
      const sheet = append(body, new PropertySheet(this.engine, { change: (title, owner, action) => action(), finish: () => {} }));
      const illumination = sheet.section('globalIllumination', 'Global Illumination');
      const choices: EditorChoice<LightingSamples>[] = [];

      for (const quality of qualities) {
        choices.push({ label: quality, value: presets[quality] });
      }
      choices.push({ label: 'Custom', value: draft, enabled: false });
      illumination.add('Lighting Quality', engine => new EditorComboBox(engine, choices, () => {
        const quality = matchingQuality(draft);

        return quality ? presets[quality] : draft;
      }, preset => Object.assign(draft, preset)), { tooltip: 'Sets only Rays per Texel and Cache Samples.' });
      illumination.number('Rays per Texel', integer('rays'), { min: 1, max: 1024, step: 1, precision: 0 },
        { tooltip: 'More rays reduce sampling noise and increase bake time.' });
      illumination.number('Bounces', integer('bounces'), { min: 0, max: 64, step: 1, precision: 0 },
        { tooltip: 'Diffuse cache iterations. Set to zero to disable the cache.' });

      const cache = sheet.section('irradianceCaching', 'Irradiance Caching');
      const useCache = () => draft.bounces > 0;

      cache.number('Cache Resolution', integer('cacheSize'), { min: 8, max: 2048, step: 1, precision: 0, suffix: ' px' },
        { enabled: useCache, tooltip: 'Maximum width of each indirect lighting cache page.' });
      cache.number('Cache Samples', integer('cacheSamples'), { min: 1, max: 256, step: 1, precision: 0 },
        { enabled: useCache, tooltip: 'Samples accumulated after the last bounce.' });

      const lightmap = sheet.section('lightmap', 'Lightmap');

      lightmap.number('Texel Scale', propertyBinding(density, 'texelScale'), { min: 0.01, max: 100, step: 0.01, precision: 2 },
        { tooltip: 'Multiply lightmap density for all meshes in this scene. Doubling the scale uses about four times as many texels.' });
      lightmap.number('Max Atlas Size', integer('resolution'), { min: 16, max: 4096, step: 1, precision: 0, suffix: ' px' },
        { tooltip: 'Maximum side length per page. The baker selects the layout with the fewest total pixels.' });
      lightmap.boolean('Bicubic Filter', propertyBinding(lighting, 'bicubicFilter'), {
        tooltip: 'Use bicubic filtering for seam stitching and playback. Turn off for faster bilinear filtering. Rebuild lighting to apply.',
      });
      lightmap.boolean('Directional', {
        read: () => lighting.directional,
        write: value => {
          lighting.directional = value;
          sheet.invalidateRows();
        },
      }, { tooltip: 'Bake light directions for normal maps. Uses four texture layers per page.' });
      lightmap.slider('Specular Intensity', {
        read: () => lighting.specularIntensity,
        write: value => {
          lighting.specularIntensity = value;
          document.previewLightmapSpecular(value);
        },
      }, { min: 0, max: 10, step: 0.01 }, {
        visible: () => lighting.directional,
        tooltip: 'Adjust highlights from directional lightmaps without rebuilding. Set to zero to disable them.',
      });

      const filters = sheet.section('filters', 'Post-processing');

      filters.boolean('Denoise', propertyBinding(draft, 'denoise'), { tooltip: 'Reduce noise while preserving surface edges.' });
      filters.boolean('Stitch Seams', propertyBinding(draft, 'stitchSeams'), { tooltip: 'Match lighting across adjacent UV charts.' });
      filters.boolean('Fill Gutters', propertyBinding(draft, 'fillGutters'), { tooltip: 'Extend lighting into empty texels around UV charts.' });
      sheet.columnRatio = 0.46;
      sheet.setCustomMinimumSize(0, sheet.contentHeight);
      sheet.body.on('minimumSizeChanged', () => {
        sheet.setCustomMinimumSize(0, sheet.contentHeight);
        this.setSize(this.width, this.getCombinedMinimumSize().y);
      });
    }, [
      { label: 'Cancel', action: () => this.hidePopup() },
      { label: 'Apply Settings', action: apply },
      { label: 'Build Lighting', primary: true, enabled: () => editorCommands.canExecute('scene.build-lighting'), action: () => {
        apply();
        editorCommands.execute('scene.build-lighting');
      } },
    ]);
  }
}
