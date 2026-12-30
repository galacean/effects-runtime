import { createVisualizationMaterial, Geometry, glContext, math, type Engine, type Material, type Renderer } from '@galacean/effects';
import { getSceneManager, type ReflectionProbeComponent } from '@galacean/effects-plugin-model';
import type { ComponentVisualizer } from './component-visualizer';
import { selectionDisplayColor } from '../gizmo/gizmo-style';

export class ReflectionProbeVisualizer implements ComponentVisualizer<ReflectionProbeComponent> {
  private readonly geometry: Geometry;
  private readonly material: Material;
  private readonly matrix = new math.Matrix4();
  private readonly center = new math.Vector3();
  private readonly rotation = new math.Quaternion();

  constructor (engine: Engine) {
    this.geometry = Geometry.create(engine, {
      attributes: { a_Position: { size: 3, data: new Float32Array([
        -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
        -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
      ]) } },
      indices: { data: new Uint16Array([0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7]) },
      mode: glContext.LINES, drawCount: 24,
    });
    this.material = createVisualizationMaterial(engine);
    this.material.setVector3('_Color', selectionDisplayColor);
  }

  drawVisualization (probe: ReflectionProbeComponent, renderer: Renderer): void {
    const probes = getSceneManager(probe)?.reflectionProbes;
    const { center, rotation, matrix, material, geometry } = this;

    probe.transform.assignWorldTRS(center, rotation);
    center.add(probe.center);
    if (!probes?.rotationEnabled) {
      rotation.identity();
    }
    material.setVector4('_EditorTransform', probe.item.composition!.editorTransform);
    renderer.drawGeometry(geometry, matrix.compose(center, rotation, probe.size), material);
  }

  dispose (): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
