import type { VFXItem, spec } from '@galacean/effects';
import { Component, effectsClass } from '@galacean/effects';
import { LightmapGIData } from '../runtime/lightmap-gi-data';
import type { LightmapBinding } from './mesh-component';
import { MeshComponent } from './mesh-component';

interface LightmapGIComponentData {
  id: string,
  name?: string,
  dataType: spec.DataType | 'LightmapGI',
  item: spec.DataPath,
  enabled?: boolean,
  lightData?: spec.DataPath | null,
  specularIntensity?: number,
}

function findRelativeItem (from: VFXItem, path: string): VFXItem | undefined {
  let node: VFXItem | undefined = from;

  for (const segment of path.split('/')) {
    if (!node || !segment) {
      return;
    }
    if (segment === '.') {
      continue;
    }
    if (segment === '..') {
      node = node.parent;
    } else {
      let child: VFXItem | undefined;

      for (const candidate of node.children) {
        if (candidate.name === segment) {
          child = candidate;

          break;
        }
      }
      node = child;
    }
  }

  return node;
}

@effectsClass('LightmapGI')
export class LightmapGI extends Component {
  specularIntensity = 0;
  private _lightData: LightmapGIData | null = null;
  private readonly assignedBindings = new Set<LightmapBinding>();

  get lightData (): LightmapGIData | null {
    return this._lightData;
  }

  set lightData (data: LightmapGIData | null) {
    this.clearLightmaps();
    this._lightData = data;
    if (this.isEnableCalled && data) {
      this.assignLightmaps(data);
    }
  }

  override onEnable (): void {
    if (this._lightData) {
      this.assignLightmaps(this._lightData);
    }
  }

  override onDisable (): void {
    this.clearLightmaps();
  }

  override onParentChanged (): void {
    if (this.isEnableCalled && this._lightData) {
      this.clearLightmaps();
      this.assignLightmaps(this._lightData);
    }
  }

  private assignLightmaps (data: LightmapGIData): void {
    const missing: string[] = [];

    for (let i = 0; i < data.getUserCount(); i++) {
      const path = data.getUserPath(i);
      const node = findRelativeItem(this.item, path);

      if (!node) {
        missing.push(path);

        continue;
      }
      const binding = node.getComponent(MeshComponent)?.getLightmapBinding();

      if (binding) {
        binding.lightmap = this;
        data.getUserLightmapUvScale(i, binding.lightmapUvScale);
        binding.lightmapSliceIndex = data.getUserLightmapSliceIndex(i);
        this.assignedBindings.add(binding);
      }
    }
    if (missing.length) {
      console.warn('Missing baked lightmap users:', missing.join(', '));
    }
  }

  private clearLightmaps (): void {
    for (const binding of this.assignedBindings) {
      if (binding.lightmap === this) {
        binding.lightmap = null;
        binding.lightmapUvScale.set(0, 0, 0, 0);
        binding.lightmapSliceIndex = 0;
      }
    }
    this.assignedBindings.clear();
  }

  override fromData (data: LightmapGIComponentData): void {
    super.fromData(data as spec.ComponentData);
    if (data.lightData !== undefined) {
      this.lightData = data.lightData ? this.findObject(data.lightData, LightmapGIData) : null;
    }
    if (data.specularIntensity !== undefined) {
      this.specularIntensity = data.specularIntensity;
    }
  }
}
