import { BufferUsage, createVisualizationMaterial, Geometry, glContext, math, spec, type Engine, type Material, type Renderer } from '@galacean/effects';
import type { LightComponent } from '@galacean/effects-plugin-model';
import { getWirePointLightData, getWireSpotLightData } from '../gizmo/debug-draw';
import type { ComponentVisualizer } from './component-visualizer';

const radiusColor = new math.Vector3(200 / 255, 1, 1);
const innerConeColor = new math.Vector3(150 / 255, 200 / 255, 1);
const disabledColor = new math.Vector3(135 / 255, 116 / 255, 50 / 255);
const maxSphereSegments = 64;

/** Selected light bounds, submitted immediately through one reusable wire mesh. */
export class LightComponentVisualizer implements ComponentVisualizer<LightComponent> {
  private readonly geometry: Geometry;
  private readonly material: Material;
  private readonly matrix = new math.Matrix4();

  constructor (engine: Engine) {
    this.geometry = Geometry.create(engine, {
      bufferUsage: BufferUsage.Dynamic,
      attributes: { a_Position: { size: 3, data: new Float32Array(maxSphereSegments * 3 * 3) } },
      indices: { data: new Uint16Array(0) }, mode: glContext.LINES, drawCount: 0,
    });
    this.material = createVisualizationMaterial(engine);
  }

  drawVisualization (component: LightComponent, renderer: Renderer): void {
    const { lightType } = component;

    if (component.range < 0) {
      return;
    }
    const range = Math.max(0.01, component.range);
    const { translation, rotation } = component.transform.getWorldMatrix().getTransform();

    this.matrix.compose(translation, rotation, math.Vector3.ONE);
    this.material.setVector4('_EditorTransform', component.item.composition!.editorTransform);
    if (component.isAreaLight) {
      const x = component.areaSize.x / 2;
      const y = component.areaSize.y / 2;

      this.draw(renderer, {
        points: [-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0, 0, 0, 0, 0, 0, -component.range],
        indices: [0, 1, 1, 2, 2, 3, 3, 0, 4, 5],
      }, component.enabled ? radiusColor : disabledColor);
    } else if (lightType === spec.LightType.point) {
      const segments = Math.min(maxSphereSegments, Math.max(16, Math.floor(range / 0.04)));

      this.draw(renderer, getWirePointLightData(range, segments), component.enabled ? radiusColor : disabledColor);
    } else if (lightType === spec.LightType.spot) {
      const outerAngle = component.outerHalfAngle;
      const innerAngle = component.innerHalfAngle;

      this.draw(renderer, getWireSpotLightData(range, outerAngle * 360 / Math.PI), component.enabled ? radiusColor : disabledColor);
      if (innerAngle > 0) {
        this.draw(renderer, getWireSpotLightData(range, innerAngle * 360 / Math.PI), component.enabled ? innerConeColor : disabledColor);
      }
    }
  }

  private draw (renderer: Renderer, data: { points: number[], indices: number[] }, color: math.Vector3): void {
    this.geometry.setAttributeData('a_Position', new Float32Array(data.points));
    this.geometry.setIndexData(new Uint16Array(data.indices));
    this.geometry.setDrawCount(data.indices.length);
    this.material.setVector3('_Color', color);
    renderer.drawGeometry(this.geometry, this.matrix, this.material);
  }

  dispose (): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
