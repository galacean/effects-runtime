import type { RendererComponent } from '../components/renderer-component';
import type { PostProcessVolume } from '../components/post-process-volume';
import type { RenderingData } from './rendering-data';
import { addItem, removeItem } from '../utils';

export const EDITOR_PRIMITIVES_RENDER_GROUP = 'editor-primitives';

/** Lists collected for one render. Group names identify extension pass inputs. */
export class RenderList {
  readonly objects: RendererComponent[] = [];
  readonly groups = new Map<string, RendererComponent[]>();
}

/** Collect the renderers and per-view data for one camera. */
export interface RenderListSource {
  collect (data: RenderingData): void,
}

/** Scene-owned registrations. Clearing registrations never disposes components. */
export class SceneRendering implements RenderListSource {
  /** Selected scene volume. The scene retains ownership of the component. */
  globalVolume?: PostProcessVolume;
  private readonly renderers: RendererComponent[] = [];
  private readonly groups = new Map<string, RendererComponent[]>();

  addRenderer (renderer: RendererComponent, group?: string): void {
    if (group === undefined) {
      addItem(this.renderers, renderer);
    } else {
      let renderers = this.groups.get(group);

      if (!renderers) {
        renderers = [];
        this.groups.set(group, renderers);
      }
      addItem(renderers, renderer);
    }
  }

  removeRenderer (renderer: RendererComponent, group?: string): void {
    const renderers = group === undefined ? this.renderers : this.groups.get(group);

    if (renderers) {
      removeItem(renderers, renderer);
      if (group !== undefined && renderers.length === 0) {
        this.groups.delete(group);
      }
    }
  }

  collect (data: RenderingData): void {
    data.globalVolume = this.globalVolume;
    for (const renderer of this.renderers) {
      if (!renderer.maskProcessor.isTrackMatteSourceOnly) {
        data.renderList.objects.push(renderer);
      }
    }
    data.renderList.objects.sort((a, b) => a.priority - b.priority);
    for (const [name, renderers] of this.groups) {
      data.renderList.groups.set(name, renderers.filter(renderer => !renderer.maskProcessor.isTrackMatteSourceOnly).sort((a, b) => a.priority - b.priority));
    }
  }

  clear (): void {
    this.globalVolume = undefined;
    this.renderers.length = 0;
    this.groups.clear();
  }
}
