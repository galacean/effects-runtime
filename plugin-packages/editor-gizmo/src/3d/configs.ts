import { MouseButton } from '@galacean/effects';
import { defineConfig } from '../configs/config-definition';
import type { TransformSpace } from './gizmo/transform-gizmo';

export const transform3DConfig = defineConfig({
  id: 'transform.3d',
  defaults: { space: 'world' as TransformSpace },
});

export type CameraNavigation3DConfig = {
  flyEnabled: boolean,
  flyButton: MouseButton,
  flyModifiers: ('alt' | 'ctrl' | 'meta' | 'shift')[],
  /** 整体替换按键映射，未指定的方向不绑定按键。 */
  flyKeys: Partial<Record<'forward' | 'backward' | 'left' | 'right' | 'down' | 'up', string>>,
  boostKey: string,
  flySpeed: number,
  minSpeed: number,
  maxSpeed: number,
  wheelEnabled: boolean,
  wheelStep: number,
  invertWheel: boolean,
  boostMultiplier: number,
  lookSensitivityX: number,
  lookSensitivityY: number,
  invertX: boolean,
  invertY: boolean,
};

export const cameraNavigation3DConfig = defineConfig<'camera.navigation.3d', CameraNavigation3DConfig>({
  id: 'camera.navigation.3d',
  defaults: {
    flyEnabled: true, flyButton: MouseButton.Right, flyModifiers: [],
    flyKeys: { forward: 'w', backward: 's', left: 'a', right: 'd', down: 'q', up: 'e' },
    boostKey: 'shift', boostMultiplier: 5,
    flySpeed: 5, minSpeed: 0.01, maxSpeed: 10000,
    wheelEnabled: true, wheelStep: 0.08, invertWheel: false,
    lookSensitivityX: 0.003, lookSensitivityY: 0.003, invertX: false, invertY: false,
  },
  validate (partial, previous) {
    const { minSpeed, maxSpeed, flySpeed, boostMultiplier, wheelStep, lookSensitivityX, lookSensitivityY } = { ...previous, ...partial };

    if (![minSpeed, maxSpeed, flySpeed, boostMultiplier, wheelStep, lookSensitivityX, lookSensitivityY].every(Number.isFinite)
      || minSpeed <= 0 || minSpeed > maxSpeed || boostMultiplier < 0 || wheelStep < 0) {
      return;
    }

    return partial;
  },
});
