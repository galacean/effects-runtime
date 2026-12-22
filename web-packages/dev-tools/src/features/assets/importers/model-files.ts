export const modelFileTypes = '.fbx,.glb,.gltf,.obj';
export const modelResourceTypes = modelFileTypes + ',.bin,.mtl,image/*';

export function isModelFile (name: string): boolean {
  return /\.(fbx|glb|gltf|obj)$/i.test(name);
}

/** A drop preserves directory paths. A file picker only supplies individual file names. */
export class ModelFiles {
  private readonly paths = new Map<File, string>();

  constructor (readonly files: File[] = []) {}

  add (file: File, path: string): void {
    this.files.push(file);
    this.paths.set(file, path);
  }

  resolve (source: File, path: string): File {
    const parts = path.split(/[\\/]/);
    const name = parts[parts.length - 1];
    const base = this.paths.get(source);
    let relative: string | undefined;

    if (base) {
      const segments = base.split('/');

      segments.pop();
      for (const part of parts) {
        if (part === '..') {
          segments.pop();
        } else if (part && part !== '.') {
          segments.push(part);
        }
      }
      relative = segments.join('/');
    }
    let match: File | undefined;
    let ambiguous = false;

    for (const file of this.files) {
      if (relative && this.paths.get(file) === relative) {
        return file;
      }
      if (file.name === name) {
        ambiguous = !!match;
        match = file;
      }
    }
    if (ambiguous) {
      throw new Error('Multiple files match ' + path + '. Drop the model folder to preserve relative paths.');
    }
    if (!match) {
      throw new Error('Missing ' + path + '. Select the model and its resource files together or drop the folder.');
    }

    return match;
  }
}
