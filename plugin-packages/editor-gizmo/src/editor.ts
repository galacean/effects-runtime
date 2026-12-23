import { VFXItem, type Component, type Engine, type AbstractConstructor } from '@galacean/effects';
import { Control, MouseFilter, UIControl } from '@galacean/effects-plugin-gui';
import { LightComponent, ReflectionProbeComponent } from '@galacean/effects-plugin-model';
import { ConfigManager } from './2d/configs';
import { Editor2D } from './2d/editor-2d';
import { Selection } from './2d/selection/selection';
import { Editor3D } from './3d/editor-3d';
import type { ComponentVisualizer } from './3d/visualizers/component-visualizer';
import { ReflectionProbeVisualizer } from './3d/visualizers/reflection-probe-visualizer';
import { LightComponentVisualizer } from './3d/visualizers/light-component-visualizer';

export type EditorMode = '2d' | '3d';

/** Owns the scene selection and both viewport controls for an editor canvas. */
export class Editor {
  readonly configs = new ConfigManager();
  readonly rootItem: VFXItem;
  readonly selection: Selection;
  readonly editor2D: Editor2D;
  readonly editor3D: Editor3D;
  private readonly componentVisualizers = new Map<object, ComponentVisualizer>();
  private activeEditor: Editor2D | Editor3D;

  constructor (readonly engine: Engine) {
    const rootControl = new Control(engine);

    rootControl.mouseFilter = MouseFilter.Ignore;
    rootControl.setAnchorsAndOffsetsPreset('fullRect');
    this.rootItem = new VFXItem(engine);
    this.rootItem.addComponent(UIControl).control = rootControl;
    this.selection = new Selection(engine, {}, this.configs);
    this.registerComponentVisualizer(LightComponent, new LightComponentVisualizer(engine));
    this.registerComponentVisualizer(ReflectionProbeComponent, new ReflectionProbeVisualizer(engine));
    this.editor2D = rootControl.addChild(new Editor2D(this));
    this.editor3D = rootControl.addChild(new Editor3D(this));
    this.editor3D.setActive(false);
    this.activeEditor = this.editor2D;
  }

  get mode (): EditorMode {
    return this.activeEditor === this.editor2D ? '2d' : '3d';
  }

  setMode (mode: EditorMode): void {
    const next = mode === '2d' ? this.editor2D : this.editor3D;

    if (next === this.activeEditor) { return; }
    const previous = this.activeEditor;

    this.activeEditor = next;
    previous.setActive(false);
    // Ending a drag can synchronously request another mode.
    this.activeEditor.setActive(true);
  }

  registerComponentVisualizer<T extends Component> (type: AbstractConstructor<T>, visualizer: ComponentVisualizer<T>): void {
    this.componentVisualizers.get(type.prototype)?.dispose();
    this.componentVisualizers.set(type.prototype, visualizer);
  }

  getComponentVisualizer (component: Component): ComponentVisualizer | undefined {
    let prototype: object | null = Object.getPrototypeOf(component);

    while (prototype) {
      const visualizer = this.componentVisualizers.get(prototype);

      if (visualizer) { return visualizer; }
      prototype = Object.getPrototypeOf(prototype);
    }
  }

  dispose (): void {
    this.rootItem.dispose();
    this.componentVisualizers.forEach(visualizer => visualizer.dispose());
    this.componentVisualizers.clear();
  }
}
