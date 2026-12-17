// Вычисленные цвета для проверок тем (AC-62…AC-65). Цвета темы заданы через color-mix, поэтому getComputedStyle
// может вернуть oklab()/color(srgb …) — переводим любой цвет в RGB через canvas.
import type { Page } from '@playwright/test';

export type RGB = [number, number, number];

/** Относительная яркость WCAG (0…1). */
export function lum([r, g, b]: RGB) {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}
export function contrast(a: RGB, b: RGB) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Цвет текста и фактический фон (первый непрозрачный у предков) элемента. */
export async function colorsOf(page: Page, selector: string): Promise<{ fg: RGB; bg: RGB }> {
  return page.locator(selector).first().evaluate((el) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    const rgba = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255] as [number, number, number, number];
    };
    // Фон: смешиваем полупрозрачные слои снизу вверх до первого непрозрачного
    const layers: [number, number, number, number][] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 0.99) break;
    }
    let bg: [number, number, number] = [255, 255, 255];
    for (const [r, g, b, a] of layers.reverse()) bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
    const f = rgba(getComputedStyle(el).color);
    const fg: [number, number, number] = [f[0] * f[3] + bg[0] * (1 - f[3]), f[1] * f[3] + bg[1] * (1 - f[3]), f[2] * f[3] + bg[2] * (1 - f[3])];
    return { fg: fg.map(Math.round) as [number, number, number], bg: bg.map(Math.round) as [number, number, number] };
  });
}

/**
 * Элементы с чисто белым фоном или текстом и (в «Ночи») со светлым фоном (яркость > 50 %), кроме кнопок-акцентов.
 * Возвращает краткие описания найденного — пустой список = всё хорошо.
 */
export async function whiteOrLight(page: Page, opts: { lightBg: boolean }): Promise<string[]> {
  return page.evaluate(({ lightBg }) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    const rgba = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data;
    };
    const L = (d: Uint8ClampedArray) => {
      const c = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * c(d[0]) + 0.7152 * c(d[1]) + 0.0722 * c(d[2]);
    };
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      const cs = getComputedStyle(el);
      const bg = rgba(cs.backgroundColor);
      const fg = rgba(cs.color);
      const name = `${el.tagName.toLowerCase()} «${(el.textContent ?? '').trim().slice(0, 20)}»`;
      const accent = el.closest('button, a, [role="switch"]'); // кнопки-акценты и переключатели
      if (bg[3] > 250 && bg[0] === 255 && bg[1] === 255 && bg[2] === 255) out.push(`белый фон: ${name}`);
      if (el.childNodes.length && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()) && fg[3] > 250 && fg[0] === 255 && fg[1] === 255 && fg[2] === 255)
        out.push(`белый текст: ${name}`);
      if (lightBg && !accent && bg[3] > 200 && L(bg) > 0.5) out.push(`светлый фон ${bg.slice(0, 3).join(',')}: ${name}`);
    }
    return out.slice(0, 10);
  }, opts);
}

/**
 * Цвет свойства элемента в RGBA: CSS-переменная (`--sheet`), обычное свойство (`color`, `background-color`)
 * или цвет из `box-shadow` (рамка слова-ошибки).
 */
export async function cssColor(page: Page, selector: string, prop: string): Promise<[number, number, number, number]> {
  return page.locator(selector).first().evaluate((el, prop) => {
    const cs = getComputedStyle(el);
    let v = prop.startsWith('--') ? cs.getPropertyValue(prop).trim() : cs.getPropertyValue(prop);
    if (prop === 'box-shadow') v = /(rgba?|color|oklab|oklch|lab|lch)\([^)]*\)/.exec(v)?.[0] ?? 'transparent';
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#000';
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    // fillRect по прозрачному холсту: альфа сохраняется, цвет — без предумножения
    return [d[0], d[1], d[2], d[3] / 255] as [number, number, number, number];
  }, prop);
}

/** Наложить полупрозрачный цвет на непрозрачный фон. */
export function over([r, g, b, a]: [number, number, number, number], bg: RGB): RGB {
  return [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)].map(Math.round) as RGB;
}
export const rgb = (c: [number, number, number, number]): RGB => [c[0], c[1], c[2]];
