import type { RendererComponent } from '../components/renderer-component';
import type { PostProcessVolume } from '../components/post-process-volume';
import { addItem, removeItem } from '../utils';

export const EDITOR_PRIMITIVES_RENDER_GROUP = 'editor-primitives';

/** Scene-owned registrations. Clearing registrations never disposes components. */
export class SceneRendering {
  /** Selected scene volume. The scene retains ownership of the component. */
  globalVolume?: PostProcessVolume;
  private readonly _renderers: RendererComponent[] = [];
  private readonly _groups = new Map<string, RendererComponent[]>();

  get renderers (): readonly RendererComponent[] {
    return this._renderers;
  }

  get groups (): ReadonlyMap<string, readonly RendererComponent[]> {
    return this._groups;
  }

  addRenderer (renderer: RendererComponent, group?: string): void {
    if (group === undefined) {
      addItem(this._renderers, renderer);
    } else {
      let renderers = this._groups.get(group);

      if (!renderers) {
        renderers = [];
        this._groups.set(group, renderers);
      }
      addItem(renderers, renderer);
    }
  }

  removeRenderer (renderer: RendererComponent, group?: string): void {
    const renderers = group === undefined ? this._renderers : this._groups.get(group);

    if (renderers) {
      removeItem(renderers, renderer);
      if (group !== undefined && renderers.length === 0) {
        this._groups.delete(group);
      }
    }
  }

  clear (): void {
    this.globalVolume = undefined;
    this._renderers.length = 0;
    this._groups.clear();
  }
}
