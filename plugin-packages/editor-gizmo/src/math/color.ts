import { Color } from './core';

/** 颜色缓存：RGBA 十六进制值 → effects Color。键到颜色映射不可变，全局缓存无需清理。 */
const colorCache = new Map<number, Color>();

/**
 * 将 RGBA 十六进制色值转为 effects Color（带全局缓存）。
 * @param hex 0xRRGGBBAA 颜色
 * @returns effects Color
 */
export function toColor (hex: number): Color {
  const key = hex >>> 0;
  const cached = colorCache.get(key);

  if (cached) {
    return cached;
  }
  const color = new Color(
    ((key >>> 24) & 0xff) / 255,
    ((key >>> 16) & 0xff) / 255,
    ((key >>> 8) & 0xff) / 255,
    (key & 0xff) / 255,
  );

  colorCache.set(key, color);

  return color;
}
