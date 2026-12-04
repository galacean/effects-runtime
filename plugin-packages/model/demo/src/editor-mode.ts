import type { Player } from '@galacean/effects';
import { math, spec } from '@galacean/effects';
import { LoaderImplEx } from '../../src/helper';
import { ModelWireframeRendererFeature } from './wireframe';

const { Sphere, Vector3, Box3 } = math;

let player: Player;

let playScene: spec.JSONScene;
let wireframe: ModelWireframeRendererFeature;

let url = 'https://gw.alipayobjects.com/os/gltf-asset/89748482160728/fish_test.glb';

url = 'https://gw.alipayobjects.com/os/gltf-asset/89748482160728/DamagedHelmet.glb';

enum EditorMode {
  standard,
  diffuse,
  wireframe,
  wireframe2,
}

let editorMode = EditorMode.standard;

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
    fov: 18,
    clipMode: 0,
    position: position.toArray(),
    rotation: [0, 0, 0],
  };

  loader.addLight({
    lightType: spec.LightType.directional,
    color: { r: 1, g: 1, b: 1, a: 1 },
    intensity: 1,
    //
    name: 'main-light',
    position: [0, 0, 0],
    rotation: [45, 45, 0],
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
  playScene = await getCurrentScene();

  let currentScene = playScene;
  let renderMode3D = spec.RenderMode3D.none;

  if (editorMode === EditorMode.wireframe) {
    currentScene = hideModelSurfaces(playScene);
  } else if (editorMode === EditorMode.diffuse) {
    renderMode3D = spec.RenderMode3D.diffuse;
  }

  player.destroyCurrentCompositions();
  const loadOptions = {
    pluginData: {
      renderMode3D: renderMode3D,
      renderMode3DUVGridSize: 1 / 12,
    },
  };

  return player.loadScene(currentScene, loadOptions).then(comp => {
    if (!wireframe) {
      wireframe = new ModelWireframeRendererFeature();
      player.renderer.addRendererFeature(wireframe);
    }
    wireframe.setScene(comp, editorMode === EditorMode.wireframe || editorMode === EditorMode.wireframe2);

    return true;
  });
}

function hideModelSurfaces (scene: spec.JSONScene): spec.JSONScene {
  return {
    ...scene,
    components: scene.components.map(component => component.dataType === spec.DataType.MeshComponent
      ? { ...component, hide: true } : component),
  };
}

export function createUI () {
  const container = document.getElementsByClassName('container')[0] as HTMLElement;
  const uiDom = document.createElement('div');
  const select = document.createElement('select');

  container.style.background = 'rgba(0,0,0)';
  uiDom.className = 'my_ui';
  select.innerHTML = `
    <option value="standard">正常</option>
    <option value="diffuse">白膜</option>
    <option value="wireframe">线框</option>
    <option value="wireframe2">线框2</option>
  `;
  for (let i = 0; i < select.options.length; i++) {
    const option = select.options[i];

    if (option.value === editorMode.toString()) {
      select.selectedIndex = i;

      break;
    }
  }

  select.onchange = async function (e) {
    const element = e.target as HTMLSelectElement;

    if (element.value === 'standard') {
      editorMode = EditorMode.standard;
    } else if (element.value === 'diffuse') {
      editorMode = EditorMode.diffuse;
    } else if (element.value === 'wireframe') {
      editorMode = EditorMode.wireframe;
    } else if (element.value === 'wireframe2') {
      editorMode = EditorMode.wireframe2;
    }

    await loadScene(player);
  };
  uiDom.appendChild(select);

  const demoInfo = document.getElementsByClassName('demo-info')[0];

  demoInfo.appendChild(uiDom);
}
