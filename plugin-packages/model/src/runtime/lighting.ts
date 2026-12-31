import { ContextItem, spec, type Camera, type RenderingData, type math } from '@galacean/effects';
import type { LightComponent } from '../plugin/light-component';
import type { PSceneManager } from './scene';
import type { Matrix4, Vector4 } from './math';
import { Sphere, Vector3 } from './math';

interface AdditionalLight {
  position: Vector3,
  color: Vector3,
  spotDirection: Vector3,
  /** Inverse squared range, positional flag, cosine scale and bias. */
  attenuation: Vector4,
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

function getMainLightIndex (lights: readonly LightComponent[], sun?: LightComponent): number {
  let brightestIntensity = 0;
  let brightestIndex = -1;

  for (let i = 0; i < lights.length; i++) {
    const light = lights[i];

    if (light.lightType !== spec.LightType.directional || !light.getVisible()) {
      continue;
    }
    if (light === sun) {
      return i;
    }
    if (light.intensity > brightestIntensity) {
      brightestIntensity = light.intensity;
      brightestIndex = i;
    }
  }

  return brightestIndex;
}

/** 当前视图的阴影剔除和正向绘制共用的光照数据。 @internal */
export class LightData extends ContextItem {
  cameraPosition: Vector3;
  mainLight?: LightComponent;
  mainLightIndex = -1;
  mainDirection: Vector3;
  mainColor: Vector3;
  mainLightBaked: boolean;
  ambientColor: Vector3;
  readonly additionalLights: AdditionalLight[] = [];
  readonly lightmapAdditionalLights: AdditionalLight[] = [];
  private inverseViewMatrix?: Matrix4;

  /** 禁用渲染特性时仍会绘制网格，由首个正向绘制准备本视图的光照。 */
  static getOrCreate (data: RenderingData, scene: PSceneManager): LightData {
    const { frameData } = data;

    if (frameData.contains(LightData)) {
      return frameData.get(LightData);
    }
    const lighting = frameData.create(LightData);

    lighting.setup(data.cameraData!.camera, scene.lightList, scene.sun);

    return lighting;
  }

  /** 跟随相机的灯光与各级阴影共用当前视图的逆矩阵。 @internal */
  getInverseViewMatrix (camera: Camera): Matrix4 {
    return this.inverseViewMatrix ??= camera.getInverseViewMatrix();
  }

  private directionToLight (light: LightComponent, camera: Camera): Vector3 {
    const direction = light.getWorldDirection();

    if (light.followCamera) {
      this.getInverseViewMatrix(camera).transformNormal(direction);
    }

    return direction.multiply(-1);
  }

  private setup (camera: Camera, lights: readonly LightComponent[], sun?: LightComponent): void {
    this.cameraPosition = camera.worldPosition;
    this.ambientColor = new Vector3();
    this.mainLightIndex = getMainLightIndex(lights, sun);
    this.mainLight = this.mainLightIndex >= 0 ? lights[this.mainLightIndex] : undefined;

    const main = this.mainLight;

    this.mainDirection = main ? this.directionToLight(main, camera) : Vector3.ZERO;
    this.mainColor = main ? new Vector3(main.color.r, main.color.g, main.color.b).multiply(main.intensity) : Vector3.ZERO;
    this.mainLightBaked = main?.isDirectLightBaked === true;

    for (const light of lights) {
      if (light === main || light.isAreaLight || !light.getVisible() || light.intensity <= 0) {
        continue;
      }

      const { r, g, b } = light.color;
      const color = new Vector3(r, g, b).multiply(light.intensity);

      if (light.lightType === spec.LightType.ambient) {
        this.ambientColor.add(color);
        continue;
      }

      const directional = light.lightType === spec.LightType.directional;
      const position = directional ? this.directionToLight(light, camera) : light.getWorldPosition();

      if (!directional && light.followCamera) {
        this.getInverseViewMatrix(camera).transformPoint(position);
      }

      const spotDirection = light.lightType === spec.LightType.spot ? this.directionToLight(light, camera) : Vector3.ZERO;
      const data: AdditionalLight = { position, color, spotDirection, attenuation: light.getAttenuation() };

      this.additionalLights.push(data);
      // Exclude baked lights before applying the per-mesh light limit.
      if (!light.isDirectLightBaked) {
        this.lightmapAdditionalLights.push(data);
      }
    }
  }

  override reset (): void {
    this.inverseViewMatrix = undefined;
    this.mainLight = undefined;
    this.mainLightIndex = -1;
    this.additionalLights.length = 0;
    this.lightmapAdditionalLights.length = 0;
  }
}
