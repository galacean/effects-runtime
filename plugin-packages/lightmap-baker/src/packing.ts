import type { math } from '@galacean/effects';

export interface Size {
  width: number,
  height: number,
}

interface Rectangle extends Size {
  index: number,
}

interface Placement {
  uvScale: math.Vector4Like,
  sliceIndex: number,
}

export interface Layout extends Size {
  pages: number,
  placements: Placement[],
}

// Keep adjacent receivers apart during the guide and gutter passes.
const margin = 5;

function pack (sorted: Rectangle[], width: number, height: number): Layout {
  const placements: Placement[] = [];
  const skyline = new Uint16Array(width);
  let remaining = sorted;
  let pages = 0;

  while (remaining.length) {
    const next: Rectangle[] = [];

    skyline.fill(0);
    for (const rect of remaining) {
      let left = 0;
      let bottom = height + 1;

      // Only the beginning of each horizontal span can improve a bottom-left fit.
      for (let x = 0; x <= width - rect.width; x++) {
        if (x && skyline[x - 1] === skyline[x]) {
          continue;
        }
        let y = 0;

        for (let j = x; j < x + rect.width && y < bottom; j++) {
          y = Math.max(y, skyline[j]);
        }
        if (y < bottom) {
          left = x;
          bottom = y;
          if (y === 0) {
            break;
          }
        }
      }
      if (bottom + rect.height > height) {
        next.push(rect);
      } else {
        skyline.fill(bottom + rect.height, left, left + rect.width);
        placements[rect.index] = {
          sliceIndex: pages,
          uvScale: {
            x: (left + margin) / width, y: (bottom + margin) / height,
            z: (rect.width - 2 * margin) / width, w: (rect.height - 2 * margin) / height,
          },
        };
      }
    }
    pages++;
    remaining = next;
  }

  return { width, height, pages, placements };
}

export function packMeshes (sizes: Size[], names: string[], limit: number, layerLimit: number): Layout {
  const sorted: Rectangle[] = [];
  let largest = 16;

  for (let index = 0; index < sizes.length; index++) {
    const width = sizes[index].width + margin * 2;
    const height = sizes[index].height + margin * 2;

    if (width > limit || height > limit) {
      throw new Error(`"${names[index]}" needs ${width} × ${height} px including margins. Increase Max Atlas Size or reduce Texel Scale.`);
    }
    sorted.push({ index, width, height });
    largest = Math.max(largest, width, height);
  }
  // Keep potpack's tallest-first ordering for the skyline on each page.
  sorted.sort((a, b) => b.height - a.height || b.width - a.width);
  let width = Math.min(limit, 2 ** Math.ceil(Math.log2(largest)));
  let height = width;
  let best: Layout | undefined;
  let pixels = Infinity;

  // Minimize total pixels across pages as in LightmapperRD::_blit_meshes_into_atlas (Godot, 1c4f1d9768).
  // Compare only layouts that fit on the device, retaining the smaller page on ties.
  while (width * height < pixels) {
    const candidate = pack(sorted, width, height);
    const allocated = width * height * candidate.pages;

    if (candidate.pages <= layerLimit && allocated < pixels) {
      best = candidate;
      pixels = allocated;
    }
    if (height === limit) {
      break;
    }
    if (width === height) {
      width = Math.min(width * 2, limit);
    } else {
      height = width;
    }
  }
  if (!best) {
    throw new Error(`The lightmap exceeds the device limit of ${layerLimit} layers. Increase Max Atlas Size or reduce Texel Scale.`);
  }

  return best;
}
