interface Rect {
  x: number,
  y: number,
  width: number,
  height: number,
}

interface Box extends Rect {
  chart: Rect,
}

function shelves (boxes: Box[], size: number): boolean {
  const rows: Rect[] = [];
  let height = 0;

  for (const box of boxes) {
    if (box.width > size) {
      return false;
    }
    let best: Rect | undefined;

    for (const row of rows) {
      if (row.height >= box.height && row.x + box.width <= size && (!best || row.x > best.x)) {
        best = row;
      }
    }
    if (!best) {
      if (height + box.height > size) {
        return false;
      }
      best = { x: 0, y: height, width: size, height: box.height };
      height += box.height;
      rows.push(best);
    }
    box.x = best.x;
    box.y = best.y;
    best.x += box.width;
  }

  return true;
}

// Fill the most recently opened space first. If the near-square result
// overflows either dimension, retry the height-sorted boxes in rows.
function pack (boxes: Box[], width: number, size: number): boolean {
  const spaces: Rect[] = [{ x: 0, y: 0, width, height: Infinity }];

  boxes.sort((a, b) => b.height - a.height);
  for (const box of boxes) {
    for (let i = spaces.length - 1; i >= 0; i--) {
      const space = spaces[i];

      if (box.width > space.width || box.height > space.height) {
        continue;
      }
      box.x = space.x;
      box.y = space.y;
      if (box.x + box.width > size || box.y + box.height > size) {
        return shelves(boxes, size);
      }
      if (box.height === space.height) {
        if (box.width === space.width) {
          spaces[i] = spaces[spaces.length - 1];
          spaces.pop();
        } else {
          space.x += box.width;
          space.width -= box.width;
        }
      } else {
        if (box.width < space.width) {
          spaces.push({ x: box.x + box.width, y: box.y, width: space.width - box.width, height: box.height });
        }
        space.y += box.height;
        space.height -= box.height;
      }

      break;
    }
  }

  return true;
}

// Add half a texel to the 3-pixel gutter to keep chart boundaries on texel centers.
export const border = 3.5;

export function packCharts (charts: Rect[], size: number): number {
  let area = 0;

  for (const chart of charts) {
    area += chart.width * chart.height;
  }
  let low = 0;
  let high = size / Math.sqrt(area);

  for (let step = 0; step < 24; step++) {
    const density = (low + high) / 2;
    const boxes: Box[] = [];
    let total = 0;
    let widest = 0;

    for (const chart of charts) {
      const width = Math.ceil(chart.width * density + 2 * border);
      const height = Math.ceil(chart.height * density + 2 * border);

      widest = Math.max(widest, width);
      total += width * height;
      boxes.push({ chart, width, height, x: 0, y: 0 });
    }
    if (pack(boxes, Math.max(widest, Math.ceil(Math.sqrt(total / 0.95))), size)) {
      low = density;
      for (const box of boxes) {
        box.chart.x = box.x;
        box.chart.y = box.y;
      }
    } else {
      high = density;
    }
  }
  if (!low) {
    throw new Error('The UV charts do not fit. Increase the lightmap resolution.');
  }

  return low;
}
