import { BrowserFilePicker } from '../../platform/browser-files/file-dialog';
import { assetLibrary } from '../assets/asset-library';
import { ModelFiles, modelResourceTypes } from '../assets/importers/model-files';

export interface ContentDropArea { x: number, y: number, width: number, height: number, folder: string }

async function readEntry (entry: FileSystemEntry, batch: ModelFiles): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));

    batch.add(file, entry.fullPath);

    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  let children: FileSystemEntry[];

  // A directory reader returns batches until the first empty result.
  do {
    children = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    for (const child of children) {
      await readEntry(child, batch);
    }
  } while (children.length);
}

async function droppedFiles (transfer: DataTransfer): Promise<ModelFiles> {
  const entries: FileSystemEntry[] = [];

  // The transfer is only readable during the original drop event.
  for (const item of Array.from(transfer.items)) {
    const entry = item.webkitGetAsEntry();

    if (entry) {
      entries.push(entry);
    }
  }
  if (!entries.some(entry => entry.isDirectory)) {
    return new ModelFiles(Array.from(transfer.files));
  }
  const batch = new ModelFiles();

  for (const entry of entries) {
    await readEntry(entry, batch);
  }

  return batch;
}

export class ContentImportController {
  static preventNavigation (event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); }
  }

  areas: ContentDropArea[] = [];
  hovered?: ContentDropArea;
  private readonly picker = new BrowserFilePicker();
  private dragDepth = 0;

  constructor (private readonly importFiles: (batch: ModelFiles, folder: string, replacement?: string) => void, private readonly context = () => '') { }

  enable (): void {
    window.addEventListener('dragenter', this.onDragEnter);
    window.addEventListener('dragover', this.onDragOver);
    window.addEventListener('dragleave', this.onDragLeave);
    window.addEventListener('drop', this.onDrop);
    window.addEventListener('blur', this.reset);
  }

  disable (): void {
    window.removeEventListener('dragenter', this.onDragEnter);
    window.removeEventListener('dragover', this.onDragOver);
    window.removeEventListener('dragleave', this.onDragLeave);
    window.removeEventListener('drop', this.onDrop);
    window.removeEventListener('blur', this.reset);
    this.areas = []; this.reset();
  }

  choose (folder: string, replacement?: string): void {
    const scope = this.context();
    const texture = replacement && assetLibrary.entry(replacement)?.kind === 'texture';

    this.picker.choose(texture ? 'image/*' : modelResourceTypes, files => {
      if (scope === this.context()) {
        this.importFiles(new ModelFiles(files), folder, replacement);
      }
    }, !texture);
  }

  private isFile (event: DragEvent): boolean { return !!event.dataTransfer?.types.includes('Files'); }

  private readonly onDragEnter = (event: DragEvent): void => {
    if (this.isFile(event)) { event.preventDefault(); this.dragDepth++; }
  };

  private readonly onDragOver = (event: DragEvent): void => {
    if (!this.isFile(event)) { return; }
    event.preventDefault();
    this.hovered = [...this.areas].reverse().find(area => event.clientX >= area.x && event.clientX <= area.x + area.width && event.clientY >= area.y && event.clientY <= area.y + area.height);
    if (event.dataTransfer) { event.dataTransfer.dropEffect = this.hovered ? 'copy' : 'none'; }
  };

  private readonly onDragLeave = (event: DragEvent): void => {
    if (this.isFile(event) && --this.dragDepth <= 0) { this.reset(); }
  };

  private readonly onDrop = (event: DragEvent): void => {
    if (!this.isFile(event)) { return; }
    event.preventDefault();
    const area = [...this.areas].reverse().find(area => event.clientX >= area.x && event.clientX <= area.x + area.width && event.clientY >= area.y && event.clientY <= area.y + area.height);
    const scope = this.context();

    this.reset();
    if (area) {
      void droppedFiles(event.dataTransfer!).then(batch => {
        if (batch.files.length && scope === this.context()) {
          this.importFiles(batch, area.folder);
        }
      }, error => assetLibrary.report(error));
    }
  };

  private readonly reset = (): void => { this.hovered = undefined; this.dragDepth = 0; };
}
