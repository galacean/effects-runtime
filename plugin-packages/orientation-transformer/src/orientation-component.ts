import { Behaviour, effectsClass, spec } from '@galacean/effects';
import type { CompositionTransformerAcceler, OrientationTarget } from './composition-transformer-acceler';

/**
 * Orientation component class
 */
@effectsClass(spec.DataType.OrientationComponent)
export class OrientationComponent extends Behaviour {
  private targets: OrientationTarget[];

  override fromData (data: spec.OrientationComponentData): void {
    super.fromData(data);

    const { targets } = data.options;

    if (targets) {
      this.targets = targets.map((t: OrientationTarget) => ({
        rotationAxes: t.rotationAxes,
        name: t.name,
        xMin: +t.xMin || 0,
        yMin: +t.yMin || 0,
        xMax: +t.xMax || 0,
        yMax: +t.yMax || 0,
        vMin: +t.vMin || 0,
        hMin: +t.hMin || 0,
        vMax: +t.vMax || 0,
        hMax: +t.hMax || 0,
      }));
    }

  }

  override onStart () {
    const transformer = this.item.composition?.loaderData.deviceTransformer as CompositionTransformerAcceler;

    if (transformer) {
      this.targets?.forEach(target => transformer.addTarget(target));
      transformer.initComposition();
    }
  }

  override onUpdate (dt: number) {
    const transformer = this.item.composition?.loaderData.deviceTransformer as CompositionTransformerAcceler;

    if (transformer) {
      transformer.updateOrientation();
    }
  }

  override onDestroy () {
    this.targets?.forEach(target => this.item.composition?.loaderData.deviceTransformer?.removeTarget(target.name));
  }
}
