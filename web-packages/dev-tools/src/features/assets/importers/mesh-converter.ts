import type { Group } from 'three';
import { LoadingManager } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter';
import type { ModelFiles } from './model-files';

async function download (source: URL): Promise<Blob> {
  const result = await fetch(source);

  if (!result.ok) {
    throw new Error('Cannot load ' + source.pathname + ' (HTTP ' + result.status + ').');
  }

  return result.blob();
}

async function readOBJ (text: string, manager: LoadingManager, source: File | URL, files: ModelFiles): Promise<Group> {
  const loader = new OBJLoader(manager);
  const materialLoader = new MTLLoader(manager);
  const libraries = new Map<string, MTLLoader.MaterialCreator>();

  for (const match of text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gmi)) {
    const path = match[1].replace(/\\/g, '/');
    const file = source instanceof URL ? await download(new URL(path, source)) : files.resolve(source, path);
    const library = materialLoader.parse(await file.text(), path.slice(0, path.lastIndexOf('/') + 1));

    for (const name of Object.keys(library.materialsInfo)) {
      libraries.set(name, library);
    }
  }
  if (libraries.size) {
    // Each material resolves texture names relative to its own MTL file.
    const materials = materialLoader.parse('', '');

    for (const match of text.matchAll(/^\s*usemtl\s+(.+?)\s*$/gmi)) {
      const name = match[1];
      const library = libraries.get(name);

      if (library) {
        materials.materials[name] = library.create(name);
      }
    }
    loader.setMaterials(materials);
  }

  return loader.parse(text);
}

/** Convert the loaded hierarchy, materials and clips to the same binary input as local GLB files. */
export async function convertMesh (source: File | URL, files: ModelFiles): Promise<Uint8Array> {
  const file = source instanceof URL ? await download(source) : source;
  const name = source instanceof URL ? source.pathname : source.name;
  const manager = new LoadingManager();
  const urls = new Map<string, string>();
  let images: Promise<void> | undefined;
  let failedImage: string | undefined;

  manager.onStart = () => {
    images = new Promise(resolve => {
      manager.onLoad = resolve;
    });
  };
  manager.onError = path => {
    failedImage = urls.get(path) ?? path;
  };
  manager.setURLModifier(path => {
    if (path.startsWith('data:')) {
      return path;
    }
    if (path.startsWith('blob:')) {
      urls.set(path, 'embedded in ' + name);

      return path;
    }
    if (source instanceof URL) {
      return new URL(path, source).href;
    }
    const url = URL.createObjectURL(files.resolve(source, path));

    urls.set(url, path);

    return url;
  });

  try {
    const model = /\.obj$/i.test(name)
      ? await readOBJ(await file.text(), manager, source, files)
      : new FBXLoader(manager).parse(await file.arrayBuffer(), '');

    await images;
    if (failedImage) {
      throw new Error('Could not decode model texture ' + failedImage);
    }
    const binary = await new GLTFExporter().parseAsync(model, { binary: true, animations: model.animations });

    return new Uint8Array(binary as ArrayBuffer);
  } finally {
    for (const url of urls.keys()) {
      URL.revokeObjectURL(url);
    }
  }
}
