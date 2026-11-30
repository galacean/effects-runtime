// 坐标轴默认图标
export const axisIconMap: Map<string, string> = new Map();

function addSvgIcon (name: string, size: number, content: string): void {
  const textureSize = 2 ** Math.ceil(Math.log2(size));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${textureSize}" height="${textureSize}" viewBox="0 0 ${size} ${size}">${content}</svg>`;

  axisIconMap.set(name, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
}

addSvgIcon('light', 76, `
  <g fill="none" stroke="#8e8e8e" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M18 25a20 20 0 0 1 40 0v13a7 7 0 0 1-7 7H25a7 7 0 0 1-7-7Z"/>
    <path d="M38 60v12M14 60 4 70M62 60l10 10"/>
  </g>
`);
addSvgIcon('camera', 188, `
  <g fill="none" stroke="#8e8e8e" stroke-width="16" stroke-linecap="round" stroke-linejoin="round">
    <rect x="8" y="36" width="126" height="118" rx="22"/>
    <path d="m134 72 32-15q14-6 14 11v57q0 17-14 11l-32-14"/>
  </g>
  <circle cx="45" cy="71" r="15" fill="#8e8e8e"/>
`);

// Monochrome labels receive their axis tint from the material.
for (const axis of ['X', 'Y', 'Z']) {
  for (const positive of [true, false]) {
    addSvgIcon((positive ? 'pos' : 'neg') + axis, 100, `
      <circle cx="50" cy="50" r="42" fill="white"/>
      ${positive ? '' : '<circle cx="50" cy="50" r="33" fill="#e6e6e6"/>'}
      ${positive ? `<text x="50" y="52" dominant-baseline="middle" text-anchor="middle" font-family="Arial,sans-serif" font-size="50" font-weight="bold">${axis}</text>` : ''}
    `);
  }
}
