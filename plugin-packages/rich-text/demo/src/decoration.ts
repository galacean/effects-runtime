import { Player, spec } from '@galacean/effects';
import { escape, RichTextComponent } from '@galacean/effects-plugin-rich-text';
import scene from './decoration-scene.json';

type Decoration = spec.RichTextUnderlineStyle & { type: 'none' | 'underline' };
type Measure = spec.RichTextUnderlineMeasure;
type Unit = 'auto' | Measure['unit'];

function wrapRichTextDecoration (markup: string, decoration: Decoration): string {
  switch (decoration.type) {
    case 'none': return `<u=false>${markup}</u>`;
    case 'underline': {
      const measure = (value?: Measure) => value
        ? `${value.value}${value.unit === 'percent' ? '%' : 'px'}` : 'auto';
      const color = decoration.color?.map((channel, i) => Math.round(i === 3 ? channel * 255 : channel).toString(16).padStart(2, '0')).join('');
      const attributes: [string, string][] = [
        ['underlinestyle', decoration.style ?? 'solid'],
        ['underlinethickness', measure(decoration.thickness)],
        ['underlineoffset', measure(decoration.offset)],
        ['underlinecolor', color ? `#${color}` : 'auto'],
        ['underlineskipink', String(decoration.skipInk === true)],
      ];
      const styledMarkup = attributes.reduceRight((text, [name, value]) => `<${name}=${value}>${text}</${name}>`, markup);

      return `<u>${styledMarkup}</u>`;
    }
  }
}

function element<T extends HTMLElement> (id: string): T {
  return document.getElementById(id) as T;
}

const controls = element<HTMLFormElement>('controls');
const sample = element<HTMLTextAreaElement>('sample');
const stage = element('stage');
const scopeHint = element('scope-hint');
const player = new Player({ container: stage, manualRender: true });
let richText: RichTextComponent | undefined;

let layerDecoration: Decoration = { type: 'none' };
let rangeDecorations: (Decoration | undefined)[] = [];
let selection = { start: 0, end: 0 };
let frame = 0;

const input = (id: string) => element<HTMLInputElement>(id);
const select = (id: string) => element<HTMLSelectElement>(id).value;
const selected = (name: string) => new FormData(controls).get(name);

function readDecoration (): Decoration {
  const type = selected('type');

  if (type !== 'underline') { return { type: 'none' }; }
  const measure = (id: string): Measure | undefined => {
    const unit = element<HTMLSelectElement>(`${id}-unit`).value as Unit;
    const value = input(id).valueAsNumber;

    return unit === 'auto' || !Number.isFinite(value) ? undefined : { unit, value };
  };
  const hex = input('color').value;
  const opacity = input('opacity').valueAsNumber;
  const alpha = Number.isFinite(opacity) ? Math.max(0, Math.min(100, opacity)) / 100 : 1;

  return {
    type: 'underline',
    style: selected('style') as 'solid' | 'dotted' | 'wavy',
    thickness: measure('thickness'),
    offset: measure('offset'),
    skipInk: input('skip-ink').checked,
    color: input('auto-color').checked ? undefined : [
      parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16),
      alpha,
    ],
  };
}

function displayDecoration (decoration: Decoration): void {
  controls.querySelector<HTMLInputElement>(`[name=type][value=${decoration.type}]`)!.checked = true;
  if (decoration.type !== 'underline') { return; }
  controls.querySelector<HTMLInputElement>(`[name=style][value=${decoration.style ?? 'solid'}]`)!.checked = true;
  for (const id of ['thickness', 'offset'] as const) {
    const measure = decoration[id];

    element<HTMLSelectElement>(`${id}-unit`).value = measure?.unit ?? 'auto';
    if (measure) { input(id).value = String(measure.value); }
  }
  input('skip-ink').checked = decoration.skipInk === true;
  input('auto-color').checked = !decoration.color;
  if (decoration.color) {
    input('color').value = `#${decoration.color.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('')}`;
    input('opacity').value = String(decoration.color[3] * 100);
  }
}

function updateControls (): void {
  element('underline-settings').hidden = selected('type') !== 'underline';
  element('color-row').hidden = input('auto-color').checked;
  element('color-value').textContent = input('color').value.toUpperCase();
  for (const id of ['thickness', 'offset']) {
    const unit = element<HTMLSelectElement>(`${id}-unit`).value;
    const range = input(`${id}-range`);

    input(id).disabled = range.disabled = unit === 'auto';
    range.value = input(id).value;
  }
}

function applyTextControls (richText: RichTextComponent, text: string): void {
  const fontSize = Math.max(12, Math.min(112, input('font-size').valueAsNumber || 58));
  const color = input('text-color').value;
  const opacity = input('text-opacity').valueAsNumber;
  const alpha = Number.isFinite(opacity) ? Math.max(0, Math.min(100, opacity)) / 100 : 1;
  const lineHeight = input('line-height').valueAsNumber;
  const frameWidth = input('frame-width').valueAsNumber;
  const frameHeight = input('frame-height').valueAsNumber;

  richText.setFontFamily(select('font-family'));
  richText.setFontWeight(spec.TextWeight[select('font-weight') as keyof typeof spec.TextWeight]);
  richText.setFontStyle(spec.FontStyle[select('font-style') as keyof typeof spec.FontStyle]);
  richText.setTextColor([parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16), alpha]);
  richText.setTextAlign(spec.TextAlignment[select('text-align') as keyof typeof spec.TextAlignment]);
  richText.setTextVerticalAlign(spec.TextVerticalAlign[select('text-vertical-align') as keyof typeof spec.TextVerticalAlign]);
  richText.setOverflow(spec.TextOverflow[select('text-overflow') as keyof typeof spec.TextOverflow]);
  richText.setLayoutProperties({
    text,
    fontSize,
    lineHeight: Number.isFinite(lineHeight) ? Math.max(0, lineHeight) : Math.ceil(fontSize * 1.38),
    letterSpace: input('letter-space').valueAsNumber || 0,
    maxTextWidth: frameWidth > 0 ? frameWidth : Math.max(80, stage.clientWidth - 38),
    maxTextHeight: frameHeight > 0 ? frameHeight : undefined,
    autoResize: frameHeight > 0 ? spec.TextSizeMode.fixed : spec.TextSizeMode.autoHeight,
    wrapEnabled: input('wrap-enabled').checked,
  });
}

function requestRender (): void {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    if (!richText) { return; }
    const text = sample.value;
    let markup = '';
    let start = 0;

    while (start < text.length) {
      const decoration = rangeDecorations[start];
      let end = start + 1;

      while (end < text.length && rangeDecorations[end] === decoration) { end++; }
      const segment = escape(text.slice(start, end));

      markup += decoration ? wrapRichTextDecoration(segment, decoration) : segment;
      start = end;
    }
    const { type, ...style } = layerDecoration;

    richText.setUnderline(type === 'underline', style);
    applyTextControls(richText, markup);
    player.tick(0);
  });
}

function applyControls (): void {
  const decoration = readDecoration();

  if (selected('scope') === 'range') {
    for (let i = selection.start; i < selection.end; i++) { rangeDecorations[i] = decoration; }
  } else {
    layerDecoration = decoration;
  }
  updateControls();
  requestRender();
}

function switchScope (): void {
  const local = selected('scope') === 'range';
  const { start, end } = selection;

  displayDecoration((local && start < end ? rangeDecorations[start] : undefined) ?? layerDecoration);
  scopeHint.textContent = local ? (start < end ? `已选中 ${end - start} 个字符` : '请先在样本文字中选中文字') : '当前设置作用于整层';
  updateControls();
}

controls.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;

  if (target.name === 'scope') {
    switchScope();

    return;
  }
  if (target.closest('[data-text-controls]')) {
    requestRender();

    return;
  }
  if (target.id.endsWith('-range')) { input(target.id.slice(0, -6)).value = target.value; }
  applyControls();
});
controls.addEventListener('submit', event => event.preventDefault());
sample.addEventListener('select', () => {
  selection = { start: sample.selectionStart, end: sample.selectionEnd };
  if (selected('scope') === 'range') { switchScope(); }
});
sample.addEventListener('input', () => {
  rangeDecorations = [];
  selection = { start: sample.selectionStart, end: sample.selectionEnd };
  switchScope();
  requestRender();
});
element('restore-defaults').addEventListener('click', () => {
  controls.reset();
  rangeDecorations = [];
  applyControls();
  switchScope();
});
window.addEventListener('resize', () => {
  player.resize();
  requestRender();
});
window.addEventListener('pagehide', () => {
  cancelAnimationFrame(frame);
  player.dispose();
});

async function loadPreview (): Promise<void> {
  try {
    const composition = await player.loadScene(scene, { autoplay: false });

    richText = composition.getItemByName('underline-preview')?.getComponent(RichTextComponent);
    if (!richText) { throw new Error('富文本预览组件加载失败'); }
    player.gotoAndStop(0.1);
    applyControls();
    switchScope();
  } catch (error) {
    scopeHint.textContent = '富文本场景加载失败';
    console.error(error);
  }
}

void loadPreview();
