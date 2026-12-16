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
  /** 最小飞行速度。修改时需同时传入 maxSpeed。 */
  minSpeed: number,
  /** 最大飞行速度。修改时需同时传入 minSpeed。 */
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

const numericKeys = [
  'minSpeed', 'maxSpeed', 'flySpeed', 'boostMultiplier', 'wheelStep', 'lookSensitivityX', 'lookSensitivityY',
] as const;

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
  validate (input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return;
    }
    const partial = { ...input } as Partial<CameraNavigation3DConfig>;
    const { minSpeed, maxSpeed, boostMultiplier, wheelStep } = partial;

    if (numericKeys.some(key => key in partial && !Number.isFinite(partial[key]))
      || (boostMultiplier !== undefined && boostMultiplier < 0)
      || (wheelStep !== undefined && wheelStep < 0)) {
      return;
    }

    if (minSpeed !== undefined || maxSpeed !== undefined) {
      if (minSpeed === undefined || maxSpeed === undefined || minSpeed <= 0 || maxSpeed < minSpeed) {
        return;
      }
    }

    return partial;
  },
});
