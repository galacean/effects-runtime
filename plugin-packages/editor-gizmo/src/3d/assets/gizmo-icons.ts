// 组件与坐标轴图标
export const axisIconMap: Map<string, string> = new Map();

function addSvgIcon (name: string, size: number, content: string): void {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 ${size} ${size}">${content}</svg>`;

  axisIconMap.set(name, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
}

function addComponentIcon (name: string, content: string): void {
  addSvgIcon(name, 24, `
    <g color="white" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
      ${content}
    </g>
  `);
}

addComponentIcon('light-directional', `
  <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>
  <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>
`);
addComponentIcon('light-point', `
  <path d="M8.5 16.5v-1.4c0-1.1-3-2.8-3-6.1a6.5 6.5 0 0 1 13 0c0 3.3-3 5-3 6.1v1.4Z"/>
  <path d="M8.8 19h6.4M10 21.5h4M10 10.8l2 2 2-2M12 12.8v3.7"/>
`);
addComponentIcon('light-spot', `
  <path d="M8.5 11.7V6.8a3.5 3.5 0 0 1 7 0v4.9Z" fill="currentColor" stroke="none"/>
  <path d="M12 16v5M7.5 14.5 4 18.5M16.5 14.5l3.5 4"/>
`);
addComponentIcon('light-rectangle', `
  <rect x="3" y="4" width="18" height="9" rx="1.5"/>
  <path d="M7 16l-2 3M12 16v4M17 16l2 3"/>
`);
addComponentIcon('light-ambient', `
  <path d="M3 13a9 9 0 0 1 18 0"/>
  <circle cx="12" cy="12.3" r="2.3" fill="currentColor" stroke="none"/>
  <path d="M12 17.2v3.9M6.5 15.8l-2.8 2.8M17.5 15.8l2.8 2.8"/>
`);
addComponentIcon('camera', `
  <path fill="currentColor" stroke="none" d="
    M5.3 13.5
    A4 4 0 1 1 8.16 6.71
    A4 4 0 1 1 14.5 9.2
    Q16 9.2 16 10.7V13.2L21.5 10.5v9L16 16.8v1.7
    Q16 20 14.5 20H6.8Q5.3 20 5.3 18.5Z
  "/>
`);
addComponentIcon('skybox', `
  <path d="M7.8 12a4.2 4.2 0 0 1 8.4 0Z" fill="currentColor" stroke="none"/>
  <path d="M12 3v2.2M5.6 5.6l1.6 1.6M18.4 5.6l-1.6 1.6M3.4 11.4h2.2M18.4 11.4h2.2M3.2 19c2.2-2.6 5.1-3.9 8.8-3.9s6.6 1.3 8.8 3.9"/>
`);
addComponentIcon('reflection-probe', `
  <path fill="currentColor" stroke="none" fill-rule="evenodd" d="
    M12 2A10 10 0 1 1 12 22A10 10 0 1 1 12 2Z
    M4 8.5C7 13.2 17 13.2 20 8.5C19 16 5 16 4 8.5Z
  "/>
`);
addComponentIcon('post-process-volume', `
  <path d="m12 2.8 8.8 4.4v9.6L12 21.2l-8.8-4.4V7.2Z"/>
  <path d="m3.2 7.2 8.8 4.4 8.8-4.4M12 11.6v9.6"/>
  <path d="m5.5 10.6 4.2 2.1v4.8l-4.2-2.1Zm8.8 2.1 4.2-2.1v4.8l-4.2 2.1Z" fill="currentColor" stroke="none"/>
`);
addComponentIcon('audio', `
  <path d="M3 9h4l5-4v14l-5-4H3Z"/>
  <path d="M15.5 8a5.5 5.5 0 0 1 0 8M18.5 4.8a9.6 9.6 0 0 1 0 14.4"/>
`);
addComponentIcon('particle', `
  <path d="m4 19 4-4M4 14l2-3M9 20l3-2"/>
  <circle cx="12" cy="10.5" r="2.1" fill="currentColor" stroke="none"/>
  <circle cx="18" cy="5" r="2.6" fill="currentColor" stroke="none"/>
  <circle cx="18.7" cy="15" r="1.8" fill="currentColor" stroke="none"/>
  <circle cx="7.5" cy="4.8" r="1.4" fill="currentColor" stroke="none"/>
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
