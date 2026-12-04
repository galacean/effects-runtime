import type { Player } from '@galacean/effects';
import { math, spec } from '@galacean/effects';
import { LoaderImplEx } from '../../src/helper';

const { Sphere, Vector3, Box3 } = math;

let player: Player;

let playScene: spec.JSONScene;

let url = 'https://gw.alipayobjects.com/os/gltf-asset/89748482160728/fish_test.glb';

url = 'https://gw.alipayobjects.com/os/gltf-asset/89748482160728/DamagedHelmet.glb';

let renderMode3D = spec.RenderMode3D.diffuse;

async function getCurrentScene () {
  const duration = 99999;
  const loader = new LoaderImplEx();
  const loadResult = await loader.loadScene({
    gltf: {
      resource: url,
    },
    effects: {
      duration: duration,
      endBehavior: spec.EndBehavior.restart,
      playAnimation: 0,
    },
  });

  const sceneMin = Vector3.fromArray(loadResult.sceneAABB.min);
  const sceneMax = Vector3.fromArray(loadResult.sceneAABB.max);

  const sceneAABB = new Box3(sceneMin, sceneMax);
  const sceneRadius = sceneAABB.getBoundingSphere(new Sphere()).radius;
  const sceneCenter = sceneAABB.getCenter(new Vector3());
  const position = sceneCenter.add(new Vector3(0, 0, sceneRadius * 3));

  loader.composition.camera = {
    near: 0.1,
    far: 5000,
    fov: 60,
    clipMode: 0,
    position: position.toArray(),
    rotation: [0, 0, 0],
  };

  loader.addLight({
    lightType: spec.LightType.ambient,
    color: { r: 1, g: 1, b: 1, a: 1 },
    intensity: 0.2,
    //
    name: 'ambient-light',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    duration: duration,
    endBehavior: spec.EndBehavior.restart,
  });

  loader.addLight({
    lightType: spec.LightType.directional,
    color: { r: 1, g: 1, b: 1, a: 1 },
    intensity: 0.9,
    followCamera: true,
    //
    name: 'main-light',
    position: [0, 0, 0],
    rotation: [30, 325, 0],
    scale: [1, 1, 1],
    duration: duration,
    endBehavior: spec.EndBehavior.restart,
  });

  const { jsonScene } = loader.getLoadResult();

  loader.dispose();

  return jsonScene;
}

export async function loadScene (inPlayer: Player) {
  player = inPlayer;
  //
  if (!playScene) {
    playScene = await getCurrentScene();
  }

  player.destroyCurrentCompositions();
  const loadOptions = {
    pluginData: {
      renderMode3D: renderMode3D,
      renderMode3DUVGridSize: 1 / 12,
    },
  };

  await player.loadScene(playScene, loadOptions);

  return true;
}

export function createUI () {
  const container = document.getElementsByClassName('container')[0] as HTMLElement;
  const uiDom = document.createElement('div');
  const select = document.createElement('select');

  container.style.background = 'rgba(182,217,241)';
  uiDom.className = 'my_ui';
  select.innerHTML = `
    <option value="none">none</option>
    <option value="diffuse">diffuse</option>
    <option value="uv">uv</option>
    <option value="normal">normal</option>
    <option value="basecolor">basecolor</option>
    <option value="alpha">alpha</option>
    <option value="metallic">metallic</option>
    <option value="roughness">roughness</option>
    <option value="ao">ao</option>
    <option value="emissive">emissive</option>
  `;
  for (let i = 0; i < select.options.length; i++) {
    const option = select.options[i];

    if (option.value === renderMode3D) {
      select.selectedIndex = i;

      break;
    }
  }

  select.onchange = async function (e) {
    const element = e.target as HTMLSelectElement;

    if (element.value === 'none') {
      renderMode3D = spec.RenderMode3D.none;
    } else if (element.value === 'diffuse') {
      renderMode3D = spec.RenderMode3D.diffuse;
    } else if (element.value === 'uv') {
      renderMode3D = spec.RenderMode3D.uv;
    } else if (element.value === 'normal') {
      renderMode3D = spec.RenderMode3D.normal;
    } else if (element.value === 'basecolor') {
      renderMode3D = spec.RenderMode3D.basecolor;
    } else if (element.value === 'alpha') {
      renderMode3D = spec.RenderMode3D.alpha;
    } else if (element.value === 'metallic') {
      renderMode3D = spec.RenderMode3D.metallic;
    } else if (element.value === 'roughness') {
      renderMode3D = spec.RenderMode3D.roughness;
    } else if (element.value === 'ao') {
      renderMode3D = spec.RenderMode3D.ao;
    } else if (element.value === 'emissive') {
      renderMode3D = spec.RenderMode3D.emissive;
    }

    await loadScene(player);
  };
  uiDom.appendChild(select);

  const demoInfo = document.getElementsByClassName('demo-info')[0];

  demoInfo.appendChild(uiDom);
}
