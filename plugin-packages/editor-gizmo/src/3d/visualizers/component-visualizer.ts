import type { Component, Renderer } from '@galacean/effects';

/** Shared per component type; the editor supplies the component being visualized. */
export interface ComponentVisualizer<T extends Component = Component> {
  drawVisualization (component: T, renderer: Renderer): void,
  dispose (): void,
}
