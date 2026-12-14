import { getStandardJSON, math, spec, Transform } from '@galacean/effects';
import { LoaderImpl, MeshComponent } from '@galacean/effects-plugin-model';
import type { GLTFResources, GLTFTools } from '@vvfx/resource-detection';
import { blobDataURL } from '../../../platform/browser-files/blob-data-url';
import { jsonData } from '../../scene/serialization/scene-values';
import type { ModelData, ModelImportSettings } from '../model/asset-types';
import { ModelFiles } from './model-files';

export const defaultModelSettings: ModelImportSettings = {
  scale: 1,
  lightmapTexelSize: MeshComponent.defaultLightmapTexelSize,
  fbxCentimeters: true,
  animations: true,
  lights: false,
};

interface ExternalResource {
  uri?: string,
  mimeType?: string,
}

interface GLTFSource {
  buffers?: ExternalResource[],
  images?: ExternalResource[],
  scene?: number,
}

async function readLocalGLTF (file: File, files: ModelFiles, tools: typeof GLTFTools) {
  const json: GLTFSource = JSON.parse(await file.text());
  const resources: Record<string, Uint8Array> = Object.create(null);

  for (const resource of [...json.buffers ?? [], ...json.images ?? []]) {
    const { uri } = resource;

    if (!uri || uri.startsWith('data:') || resources[uri]) {
      continue;
    }
    const match = files.resolve(file, decodeURIComponent(uri));

    resources[uri] = new Uint8Array(await match.arrayBuffer());
    if (match.type.startsWith('image/')) {
      resource.mimeType = match.type;
    }
  }
  const document = { json, resources };

  return { doc: await tools.IO.readJSON(document), json: document };
}

async function readModel (source: File | URL, files: ModelFiles, tools: typeof GLTFTools) {
  const name = source instanceof URL ? source.pathname : source.name;

  if (/\.(fbx|obj)$/i.test(name)) {
    const { convertMesh } = await import('./mesh-converter');

    return tools.loadGLTF(await convertMesh(source, files));
  }
  if (source instanceof URL) {
    return tools.loadGLTF(source.href);
  }
  if (/\.gltf$/i.test(source.name)) {
    return readLocalGLTF(source, files, tools);
  }

  return tools.loadGLTF(new Uint8Array(await source.arrayBuffer()));
}

async function prepareLightmaps (scene: spec.JSONScene, transforms: Map<string, Transform>, texelSize: number): Promise<void> {
  const { prepareLightmapUVs } = await import('@galacean/effects-plugin-lightmap-baker');
  const geometries = new Map<string, spec.GeometryData>();
  const jobs: Promise<void>[] = [];

  for (const geometry of scene.geometries) {
    geometries.set(geometry.id, geometry);
  }
  for (const component of scene.components) {
    if (component.dataType === spec.DataType.MeshComponent) {
      const mesh = component as spec.ModelMeshComponentData;
      const geometry = geometries.get(mesh.geometry.id)!;

      if (!mesh.rootBone && !mesh.morph) {
        jobs.push(prepareLightmapUVs(geometry, transforms.get(mesh.item.id)!.getWorldMatrix(), texelSize));
      }
    }
  }
  // Unbakeable meshes remain valid imported assets. A build reports errors for its actual receivers.
  await Promise.allSettled(jobs);
}

function modelBounds (scene: spec.JSONScene, resources: GLTFResources, texelSize: number): ModelData['bounds'] {
  const bounds = new math.Box3();
  const boxes = new Map<string, math.Box3>();
  const transforms = new Map<string, Transform>();

  for (const mesh of resources.meshes) {
    const { min, max } = mesh.bounds!.box;

    boxes.set(mesh.geometryData.id, new math.Box3(math.Vector3.fromArray(min), math.Vector3.fromArray(max)));
  }
  // Loader bounds are mesh-local. Apply the imported node hierarchy before framing the asset.
  for (const item of scene.items) {
    const transform = new Transform({}, item.parentId ? transforms.get(item.parentId) : undefined);

    transform.fromData(item.transform!);
    transforms.set(item.id, transform);
  }
  for (const component of scene.components) {
    if (component.dataType === spec.DataType.MeshComponent) {
      const mesh = component as spec.ModelMeshComponentData;
      const world = transforms.get(mesh.item.id)!.getWorldMatrix();

      bounds.union(boxes.get(mesh.geometry.id)!.clone().applyMatrix4(world));
    }
  }
  if (bounds.isEmpty() || !Number.isFinite(bounds.min.distance(bounds.max)) || bounds.min.equals(bounds.max)) {
    throw new Error('The model has no renderable geometry.');
  }

  if (navigator.gpu) {
    void prepareLightmaps(scene, transforms, texelSize);
  }

  return { min: bounds.min.toArray(), max: bounds.max.toArray() };
}

function addStudioLights (loader: LoaderImpl): void {
  for (const lightType of [spec.LightType.directional, spec.LightType.ambient]) {
    const directional = lightType === spec.LightType.directional;

    loader.addLight({
      name: directional ? 'Directional Light' : 'Ambient Light', lightType,
      color: { r: 1, g: 1, b: 1, a: 1 }, intensity: directional ? 1.5 : 0.25,
      position: [0, 0, 0], rotation: [35, -25, 0], scale: [1, 1, 1],
      duration: loader.composition.duration, endBehavior: spec.EndBehavior.freeze,
    });
  }
}

export async function importModel (name: string, source: File | URL, files: ModelFiles, settings: ModelImportSettings): Promise<ModelData> {
  const { GLTFTools } = await import('@vvfx/resource-detection');
  const { doc, json } = await readModel(source, files, GLTFTools);
  const resources = GLTFTools.processGLTFForEditorECS(doc, json);
  const selected = resources.scenes[json.json.scene ?? 0];

  if (!selected?.meshesComponentData.length) {
    throw new Error('The selected model scene contains no meshes.');
  }
  resources.scenes = [selected];
  if (!settings.animations) {
    resources.animations = [];
    selected.animationsComponentData = [];
  } else {
    const animations = doc.getRoot().listAnimations();

    for (const [index, animation] of resources.animations.entries()) {
      let duration = 0;

      for (const sampler of animations[index].listSamplers()) {
        const times = sampler.getInput()!.getArray()!;

        duration = Math.max(duration, times[times.length - 1]);
      }
      animation.animationClipData.duration = duration;
    }
  }
  if (!settings.lights) {
    selected.lightsComponentData = [];
  } else {
    for (const light of selected.lightsComponentData) {
      if (light.range === Infinity) {
        light.range = -1;
      }
    }
  }
  for (const image of resources.images) {
    if (image.imageData.byteLength !== image.imageData.buffer.byteLength) {
      image.imageData = image.imageData.slice();
    }
  }
  const loader = new LoaderImpl();
  let scene: spec.JSONScene;

  try {
    let result = await loader.loadScene({
      gltf: { resource: resources },
      effects: { duration: 9999, endBehavior: spec.EndBehavior.freeze, playAllAnimation: settings.animations },
    });

    if (source instanceof URL && !selected.lightsComponentData.length) {
      addStudioLights(loader);
      result = loader.getLoadResult();
    }
    // The loader creates temporary object URLs. Keep the image bytes in the project instead.
    result.jsonScene.images = [];
    for (const image of resources.images) {
      result.jsonScene.images.push({ id: image.id, url: await blobDataURL(new Blob([image.imageData], { type: image.mimeType })) });
    }
    scene = getStandardJSON(result.jsonScene);
  } finally {
    for (const image of loader.images) {
      URL.revokeObjectURL(image.url);
    }
  }
  const composition = scene.compositions[0];
  const root = scene.items[0];
  const filename = source instanceof URL ? source.pathname : source.name;
  const scale = settings.scale * (settings.fbxCentimeters && /\.fbx$/i.test(filename) ? 0.01 : 1);

  root.name = name;
  root.type = spec.ItemType.null;
  root.transform!.scale = { x: scale, y: scale, z: scale };
  for (const item of scene.items) {
    if (item.type === spec.ItemType.light && !settings.lights) {
      item.type = spec.ItemType.null;
    }
    item.endBehavior = spec.EndBehavior.freeze;
  }
  composition.name = name;
  const bounds = modelBounds(scene, resources, settings.lightmapTexelSize);

  return { scene: jsonData(scene), bounds, settings };
}

export async function loadModelScene (url: URL): Promise<spec.JSONScene> {
  const name = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/') + 1, url.pathname.lastIndexOf('.')));
  const { scene, bounds } = await importModel(name, url, new ModelFiles(), { ...defaultModelSettings, lights: true });
  const box = new math.Box3(math.Vector3.fromArray(bounds.min), math.Vector3.fromArray(bounds.max));
  const { center, radius } = box.getBoundingSphere(new math.Sphere());
  const composition = scene.compositions[0];
  const camera = composition.camera;

  camera.position = [center.x, center.y, center.z + radius * 3.2];
  camera.near = radius * 0.01;
  camera.far = radius * 100;
  composition.duration = scene.animations[0]?.duration || 5;
  for (const item of scene.items) {
    item.duration = composition.duration;
  }

  return scene;
}
