import type { VFXItem, spec } from '@galacean/effects';
import { Component, effectsClass } from '@galacean/effects';
import { LightmapGIData } from '../runtime/lightmap-gi-data';
import type { LightmapBinding } from './mesh-component';
import { MeshComponent } from './mesh-component';

// TODO: spec 补齐 LightmapGI 组件协议后改用 spec.LightmapGIComponentData。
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
  private assignedBindings?: Set<LightmapBinding>;

  get lightData (): LightmapGIData | null {
    return this._lightData;
  }

  set lightData (data: LightmapGIData | null) {
    this._lightData = data;
    this.updateBindings();
  }

  override onEnable (): void {
    this.assignedBindings = new Set<LightmapBinding>();
    this.updateBindings();
  }

  override onDisable (): void {
    this.clearBindings();
    this.assignedBindings = undefined;
  }

  override onParentChanged (): void {
    this.updateBindings();
  }

  private clearBindings (): void {
    const assignedBindings = this.assignedBindings!;

    for (const binding of assignedBindings) {
      if (binding.lightmap === this) {
        binding.lightmap = null;
        binding.lightmapUvScale.set(0, 0, 0, 0);
        binding.lightmapSliceIndex = 0;
      }
    }
    assignedBindings.clear();
  }

  /** Re-resolve user paths after the scene hierarchy changes. */
  updateBindings (): void {
    const { assignedBindings, lightData: data } = this;

    if (!assignedBindings) {
      return;
    }
    this.clearBindings();
    if (!data) {
      return;
    }

    for (let i = 0; i < data.getUserCount(); i++) {
      const node = findRelativeItem(this.item, data.getUserPath(i));
      const binding = node?.getComponent(MeshComponent)?.getLightmapBinding();

      if (!binding) {
        continue;
      }
      binding.lightmap = this;
      data.getUserLightmapUvScale(i, binding.lightmapUvScale);
      binding.lightmapSliceIndex = data.getUserLightmapSliceIndex(i);
      assignedBindings.add(binding);
    }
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
