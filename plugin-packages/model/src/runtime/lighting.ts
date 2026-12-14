import { spec, type math } from '@galacean/effects';
import type { LightComponent } from '../plugin/light-component';
import type { Matrix4 } from './math';
import { Sphere, Vector3, Vector4 } from './math';

interface AdditionalLight {
  position: Vector3,
  color: Vector3,
  spotDirection: Vector3,
  /** Inverse squared range, positional flag, cosine scale and bias. */
  attenuation: Vector4,
}

export interface SceneLighting {
  mainDirection: Vector3,
  mainColor: Vector3,
  ambientColor: Vector3,
  additionalLights: AdditionalLight[],
}

/** Cull lights outside this renderer before applying the per-object limit. */
export function selectAdditionalLights (lights: AdditionalLight[], bounds: math.Box3, limit: number): AdditionalLight[] {
  const sphere = bounds.getBoundingSphere(new Sphere());
  const selected: AdditionalLight[] = [];

  for (const light of lights) {
    const { position, attenuation, spotDirection } = light;

    if (attenuation.y !== 0) {
      const distance = bounds.distanceToPoint(position);

      if (distance * distance * attenuation.x >= 1) {
        continue;
      }
      if (attenuation.z !== 0) {
        // The closest angle to the cone axis lies on a tangent to the bounding sphere.
        const toLight = position.clone().subtract(sphere.center);
        const tangentSqr = toLight.dot(toLight) - sphere.radius * sphere.radius;
        const cosOuter = -attenuation.w / attenuation.z;
        const sinOuter = Math.sqrt(1 - cosOuter * cosOuter);

        if (tangentSqr > 0 && spotDirection.dot(toLight) < cosOuter * Math.sqrt(tangentSqr) - sinOuter * sphere.radius) {
          continue;
        }
      }
    }
    selected.push(light);
    if (selected.length === limit) {
      break;
    }
  }

  return selected;
}

function directionToLight (light: LightComponent, inverseViewMatrix: Matrix4): Vector3 {
  const direction = light.getWorldDirection();

  if (light.followCamera) {
    inverseViewMatrix.transformNormal(direction);
  }

  return direction.multiply(-1);
}

/** Prepare world-space light constants once per camera, shared by all model draws. */
export function collectLights (lights: LightComponent[], inverseViewMatrix: Matrix4): SceneLighting {
  let main: LightComponent | undefined;
  const ambientColor = new Vector3();
  const additionalLights: AdditionalLight[] = [];

  for (const light of lights) {
    if (light.lightType === spec.LightType.directional && light.getVisible() && light.intensity > (main?.intensity ?? 0)) {
      main = light;
    }
  }

  for (const light of lights) {
    if (light === main || !light.getVisible() || light.intensity <= 0) {
      continue;
    }

    const { r, g, b } = light.color;
    const color = new Vector3(r, g, b).multiply(light.intensity);

    if (light.lightType === spec.LightType.ambient) {
      ambientColor.add(color);
      continue;
    }

    if (light.lightType === spec.LightType.directional) {
      additionalLights.push({
        position: directionToLight(light, inverseViewMatrix), color,
        spotDirection: Vector3.ZERO, attenuation: new Vector4(0, 0, 0, 1),
      });
      continue;
    }

    const position = light.getWorldPosition();

    if (light.followCamera) {
      inverseViewMatrix.transformPoint(position);
    }

    const range = light.range;
    const inverseRangeSqr = range < 0 ? 0 : 1 / Math.max(0.0001, range * range);
    const attenuation = new Vector4(inverseRangeSqr, 1, 0, 1);
    let spotDirection = Vector3.ZERO;

    if (light.lightType === spec.LightType.spot) {
      spotDirection = directionToLight(light, inverseViewMatrix);
      const cosOuter = Math.cos(light.outerHalfAngle);
      const cosInner = Math.cos(light.innerHalfAngle);

      attenuation.z = 1 / Math.max(0.001, cosInner - cosOuter);
      attenuation.w = -cosOuter * attenuation.z;
    }
    additionalLights.push({ position, color, spotDirection, attenuation });
  }

  return {
    mainDirection: main ? directionToLight(main, inverseViewMatrix) : Vector3.ZERO,
    mainColor: main ? new Vector3(main.color.r, main.color.g, main.color.b).multiply(main.intensity) : Vector3.ZERO,
    ambientColor,
    additionalLights,
  };
}
