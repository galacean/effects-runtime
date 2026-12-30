import { spec, type math } from '@galacean/effects';
import type { LightComponent } from '../plugin/light-component';
import type { Matrix4, Vector4 } from './math';
import { Sphere, Vector3 } from './math';

interface AdditionalLight {
  position: Vector3,
  color: Vector3,
  spotDirection: Vector3,
  /** Inverse squared range, positional flag, cosine scale and bias. */
  attenuation: Vector4,
}

export interface SceneLighting {
  mainLight?: LightComponent,
  mainLightIndex: number,
  mainDirection: Vector3,
  mainColor: Vector3,
  mainLightBaked: boolean,
  ambientColor: Vector3,
  additionalLights: AdditionalLight[],
  lightmapAdditionalLights: AdditionalLight[],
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
  let mainLightIndex = -1;
  const ambientColor = new Vector3();
  const additionalLights: AdditionalLight[] = [];
  const lightmapAdditionalLights: AdditionalLight[] = [];

  for (let i = 0; i < lights.length; i++) {
    const light = lights[i];

    if (light.lightType === spec.LightType.directional && light.getVisible() && light.intensity > (main?.intensity ?? 0)) {
      main = light;
      mainLightIndex = i;
    }
  }

  for (const light of lights) {
    if (light === main || light.isAreaLight || !light.getVisible() || light.intensity <= 0) {
      continue;
    }

    const { r, g, b } = light.color;
    const color = new Vector3(r, g, b).multiply(light.intensity);

    if (light.lightType === spec.LightType.ambient) {
      ambientColor.add(color);
      continue;
    }

    const directional = light.lightType === spec.LightType.directional;
    const position = directional ? directionToLight(light, inverseViewMatrix) : light.getWorldPosition();

    if (!directional && light.followCamera) {
      inverseViewMatrix.transformPoint(position);
    }

    const spotDirection = light.lightType === spec.LightType.spot ? directionToLight(light, inverseViewMatrix) : Vector3.ZERO;
    const data: AdditionalLight = { position, color, spotDirection, attenuation: light.getAttenuation() };

    additionalLights.push(data);
    // Exclude baked lights before applying the per-mesh light limit.
    if (!light.isDirectLightBaked) {
      lightmapAdditionalLights.push(data);
    }
  }

  return {
    mainLight: main,
    mainLightIndex,
    mainDirection: main ? directionToLight(main, inverseViewMatrix) : Vector3.ZERO,
    mainColor: main ? new Vector3(main.color.r, main.color.g, main.color.b).multiply(main.intensity) : Vector3.ZERO,
    mainLightBaked: main?.isDirectLightBaked === true,
    ambientColor,
    additionalLights,
    lightmapAdditionalLights,
  };
}
