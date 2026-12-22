import type { Player } from '@galacean/effects';
import { ViewMode, math, spec } from '@galacean/effects';
import { LoaderImplEx } from '../../src/helper';
import { createViewControls } from './utility';

const { Sphere, Vector3, Box3 } = math;
const url = 'https://gw.alipayobjects.com/os/gltf-asset/89748482160728/DamagedHelmet.glb';

async function getCurrentScene (player: Player) {
  const duration = 99999;
  const loader = new LoaderImplEx();

  loader.initial(player.engine);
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

export async function loadScene (player: Player) {
  const scene = await getCurrentScene(player);

  player.destroyCurrentCompositions();
  const { camera } = await player.loadScene(scene);

  createViewControls(camera, {
    正常: ViewMode.Lit,
    无光照: ViewMode.Unlit,
    白模: ViewMode.Clay,
    纯线框: ViewMode.Wireframe,
  });

  return true;
}

export function createUI () {
  const container = document.getElementsByClassName('container')[0] as HTMLElement;

  container.style.background = 'rgba(0,0,0)';
}
