import { Euler, Quaternion, Vector3 } from '@galacean/effects-math/es/core/index';
import type { TransformData } from '@galacean/effects-specification';

/** Initial pose read by the 3.8 animation migration, including its Euler readback convention. */
export class LegacyTransform {
  readonly position = new Vector3();
  readonly scale = new Vector3(1, 1, 1);
  private readonly rotation = new Quaternion();

  fromData ({ position, scale, quat, eulerHint }: TransformData): void {
    this.position.copyFrom(position);
    this.scale.copyFrom(scale);
    if (quat) {
      this.rotation.set(-quat.x, -quat.y, -quat.z, quat.w);
    } else {
      this.rotation.setFromEuler(new Euler(eulerHint.x, eulerHint.y, eulerHint.z));
    }
  }

  getRotation (): Euler {
    return Euler.fromQuaternion(this.rotation);
  }
}
