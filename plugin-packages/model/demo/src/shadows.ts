import { Composition, Geometry, Material, math, type Player, spec, VFXItem } from '@galacean/effects';
import {
  fetchPBRShaderCode, getCompositionSceneManager, LightComponent, LightShadows, MeshComponent,
  type ModelRenderSettings, PBRShaderGUID, ShadowCastingMode, SoftShadowQuality,
} from '@galacean/effects-plugin-model';
import { createPrimitiveGeometryProps, PrimitiveType } from '../../../editor-gizmo/src/geometry/primitives';
import { createCheckbox, createSlider } from './utility';

function addMesh (composition: Composition, type: PrimitiveType, color: math.Color) {
  const { engine } = composition;
  const item = new VFXItem(engine);
  const mesh = item.addComponent(MeshComponent);
  const props = createPrimitiveGeometryProps(type, { widthSegments: 48, heightSegments: 32 });
  const { a_Position: aPos, a_Normal: aNormal, a_UV1: aUV } = props.attributes;
  const geometry = Geometry.create(engine, { ...props, attributes: { aPos, aNormal, aUV } });
  const { vertexShaderCode, fragmentShaderCode } = fetchPBRShaderCode();
  const material = Material.create(engine, { shader: { vertex: vertexShaderCode, fragment: fragmentShaderCode } });

  material.shader.shaderData.id = PBRShaderGUID;
  material.setColor('_BaseColorFactor', color);
  material.setFloat('_RoughnessFactor', 0.65);
  material.setFloat('_MetallicFactor', 0);
  mesh.material = material;
  mesh.geometry = geometry;
  item.type = spec.ItemType.mesh;
  item.addSceneAssets([geometry, material]);
  composition.addItem(item);

  return mesh;
}

function addLight (composition: Composition, type: spec.LightType, intensity: number) {
  const item = new VFXItem(composition.engine);
  const light = item.addComponent(LightComponent);

  item.type = spec.ItemType.light;
  light.lightType = type;
  light.intensity = intensity;
  composition.addItem(item);

  return light;
}

export function getEnv () {
  return '';
}

export function createUI () {
  document.getElementById('J-container')!.style.background = '#dce3ed';
}

export function loadScene (player: Player) {
  const composition = new Composition(player.engine);
  const floor = addMesh(composition, PrimitiveType.Box, new math.Color(0.82, 0.84, 0.9, 1));
  const box = addMesh(composition, PrimitiveType.Box, new math.Color(0.1, 0.36, 0.9, 1));
  const sphere = addMesh(composition, PrimitiveType.Sphere, new math.Color(1, 0.29, 0.08, 1));
  const light = addLight(composition, spec.LightType.directional, 1);

  addLight(composition, spec.LightType.ambient, 0.22);
  composition.camera.position = new math.Vector3(0, 5.2, 8);
  composition.camera.rotation = new math.Euler(-29, 0, 0);
  composition.camera.fov = 44;
  floor.transform.setPosition(0, -0.12, 0);
  floor.transform.setScale(6.5, 0.24, 5);
  floor.shadowCastingMode = ShadowCastingMode.Off;
  box.transform.setPosition(-1.2, 0.8, -0.25);
  box.transform.setScale(1.4, 1.6, 1.4);
  box.transform.setRotation(0, -28, 0);
  sphere.transform.setPosition(0.95, 0.85, 0.35);
  sphere.transform.setScale(0.85, 0.85, 0.85);
  light.transform.setRotation(-48, -64, 0);
  light.shadows = LightShadows.Soft;

  const controls = document.querySelector<HTMLElement>('.demo-info')!;
  const mode = document.createElement('select');
  const quality = document.createElement('select');
  const cascades = document.createElement('select');
  const settings: ModelRenderSettings = { postProcessingEnabled: false, supportsSoftShadows: true };

  for (let i = 1; i <= 4; i++) {
    cascades.add(new Option(`${i} 级`, String(i)));
  }
  cascades.onchange = () => {
    settings.shadowCascadeCount = Number(cascades.value);
  };
  quality.add(new Option('Low', String(SoftShadowQuality.Low)));
  quality.add(new Option('Medium', String(SoftShadowQuality.Medium)));
  quality.add(new Option('High', String(SoftShadowQuality.High)));
  quality.value = String(SoftShadowQuality.Medium);
  quality.onchange = () => {
    light.softShadowQuality = Number(quality.value);
  };
  mode.add(new Option('关闭', String(LightShadows.None)));
  mode.add(new Option('硬阴影', String(LightShadows.Hard)));
  mode.add(new Option('PCF 软阴影', String(LightShadows.Soft)));
  mode.value = String(light.shadows);
  mode.onchange = () => {
    light.shadows = Number(mode.value);
    quality.disabled = light.shadows !== LightShadows.Soft;
  };
  controls.append('主光阴影 ', mode, ' PCF ', quality, ' 级联 ', cascades);
  controls.append(createSlider('灯光角度', -120, 120, 1, -64, angle => {
    light.transform.setRotation(-48, angle, 0);
  }));
  controls.append(createSlider('阴影强度', 0, 1, 0.05, 1, strength => {
    light.shadowStrength = strength;
  }));
  const casting = document.createElement('select');

  casting.add(new Option('关闭', String(ShadowCastingMode.Off)));
  casting.add(new Option('开启', String(ShadowCastingMode.On)));
  casting.add(new Option('双面投射', String(ShadowCastingMode.TwoSided)));
  casting.add(new Option('仅投射阴影', String(ShadowCastingMode.ShadowsOnly)));
  casting.value = String(box.shadowCastingMode);
  casting.onchange = () => {
    box.shadowCastingMode = Number(casting.value);
  };
  controls.append('方块投射阴影 ', casting);
  createCheckbox(controls, '地面接收阴影', true, function () {
    floor.material.setFloat('_ReceiveShadows', this.checked ? 1 : 0);
  });
  player.play();
  getCompositionSceneManager(composition)!.renderSettings = settings;
}
