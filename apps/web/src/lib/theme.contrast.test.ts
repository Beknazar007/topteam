// Контраст тем «Бумага» и «Ночь» по токенам src/styles/index.css (AC-62, AC-63, AC-65). Формулы WCAG 2.x.
// Вычисленные цвета живых экранов проверяет e2e (qa); здесь — сами палитры, чтобы правка цвета не прошла незаметно.
import fs from 'node:fs';
import path from 'node:path';

// Корень vitest — apps/web (import.meta.url в jsdom не file:, а ?raw для .css vitest отдаёт пустым)
const css = fs.readFileSync(path.resolve('src/styles/index.css'), 'utf8');
const tw = fs.readFileSync(path.resolve('tailwind.config.js'), 'utf8');

type Theme = Record<string, string>;
function block(selector: RegExp): Theme {
  const body = selector.exec(css)?.[1];
  if (!body) throw new Error(`нет блока ${selector}`);
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2].toLowerCase()]));
}
const THEMES: Record<'paper' | 'night', Theme> = {
  paper: block(/\[data-theme='paper'\]\s*\{([^}]*)\}/),
  night: block(/\[data-theme='night'\]\s*\{([^}]*)\}/),
};

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** color-mix(in srgb, a p, b) — как полупрозрачный фон поверх b. */
const mix = (a: string, b: string, p: number) =>
  '#' + rgb(a).map((v, i) => Math.round(v * p + rgb(b)[i] * (1 - p)).toString(16).padStart(2, '0')).join('');
/** Светлота HSL, 0…1 — «яркость фона» из AC-63. */
const lightness = (h: string) => {
  const c = rgb(h).map((v) => v / 255);
  return (Math.max(...c) + Math.min(...c)) / 2;
};

const BGS = ['bg', 'surface', 'surface2'];
const TONES = ['gold', 'teal', 'ok', 'err'];

describe.each(Object.entries(THEMES))('тема %s', (_name, t) => {
  it('все токены на месте', () => {
    for (const k of ['bg', 'surface', 'surface2', 'line', 'text', 'muted', 'dim', ...TONES, 'accent', 'on-accent', 'sheet', 'ink', 'sheet-accent', 'hl'])
      expect(t[k], `--${k}`).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('AC-65: текст интерфейса к своему фону ≥ 4.5', () => {
    for (const fg of ['text', 'muted', 'dim', ...TONES])
      for (const bg of BGS) expect(contrast(t[fg], t[bg]), `--${fg} на --${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['on-accent'], t.accent), 'текст главной кнопки').toBeGreaterThanOrEqual(4.5);
    for (const tone of TONES) {
      // Чипы и кнопки «Сдал / Не сдал»: цветной текст на своём бледном фоне (bg-ok/15 поверх карточки)
      expect(contrast(t[tone], mix(t[tone], t.surface, 0.15)), `--${tone} на ${tone}/15`).toBeGreaterThanOrEqual(4.5);
      // Залитые кнопки и кружки недели: текст цвета фона страницы на цвете тона (bg-gold text-bg)
      expect(contrast(t.bg, t[tone]), `--bg на --${tone}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('AC-65: арабский текст листа ≥ 7, номер страницы ≥ 4.5', () => {
    expect(contrast(t.ink, t.sheet)).toBeGreaterThanOrEqual(7);
    expect(contrast(t.ink, t['sheet-hi'])).toBeGreaterThanOrEqual(7);
    expect(contrast(t['sheet-accent'], t.sheet)).toBeGreaterThanOrEqual(4.5);
  });

  it('AC-65: ошибка, «исправлено» и подсветка фрагмента — заметны (≥ 3), арабский на них ≥ 7', () => {
    // .mp .wd.mk: фон err 24 % поверх листа, рамка полного цвета --err; «исправлено» — ok 20 % и рамка --ok
    expect(contrast(t.ink, mix(t.err, t.sheet, 0.24)), 'арабский на ошибке').toBeGreaterThanOrEqual(7);
    expect(contrast(t.ink, mix(t.ok, t.sheet, 0.2)), 'арабский на «исправлено»').toBeGreaterThanOrEqual(7);
    expect(contrast(t.err, t.sheet), 'рамка ошибки к листу').toBeGreaterThanOrEqual(3);
    expect(contrast(t.ok, t.sheet), 'рамка «исправлено» к листу').toBeGreaterThanOrEqual(3);
    // Подсветка фрагмента (AC-53): по спеке — отличается от текста или фона ≥ 3; арабский на ней ≥ 7.
    // От светлого листа «Бумаги» на 3:1 при тексте ≥ 7:1 отличиться нельзя (оба условия вместе невыполнимы),
    // поэтому отличие — от текста, а остальные слова фрагмента приглушены (opacity) — см. отчёт этапа 6.
    expect(contrast(t.ink, t.hl), 'арабский на подсветке').toBeGreaterThanOrEqual(7);
    expect(Math.max(contrast(t.hl, t.ink), contrast(t.hl, t.sheet)), 'подсветка к тексту или листу').toBeGreaterThanOrEqual(3);
  });

  it('AC-62/63: нигде нет чисто белого', () => {
    expect(Object.values(t)).not.toContain('#ffffff');
  });
});

describe('AC-62: «Бумага»', () => {
  const t = THEMES.paper;
  it('лист тёплый бумажный: R − B ≥ 20, не белый', () => {
    const [r, , b] = rgb(t.sheet);
    expect(r - b).toBeGreaterThanOrEqual(20);
    expect(t.sheet).not.toBe('#ffffff');
  });
  it('текст листа тёмный и тёплый', () => {
    const [r, , b] = rgb(t.ink);
    expect(lum(t.ink)).toBeLessThan(0.05);
    expect(r).toBeGreaterThanOrEqual(b);
  });
  it('фоны приложения тёплые, не белые', () => {
    for (const k of BGS) {
      const [r, , b] = rgb(t[k]);
      expect(r - b, `--${k}`).toBeGreaterThan(0);
    }
  });
});

describe('AC-63: «Ночь»', () => {
  const t = THEMES.night;
  it('фоны приложения и листа тёмные: светлота ≤ 12 %', () => {
    for (const k of [...BGS, 'sheet']) expect(lightness(t[k]), `--${k}`).toBeLessThanOrEqual(0.12);
  });
  it('текст тёплый и мягкий, не белый', () => {
    for (const k of ['text', 'ink']) {
      const [r, , b] = rgb(t[k]);
      expect(r, `--${k}`).toBeGreaterThan(b);
      expect(lum(t[k])).toBeLessThan(0.9);
    }
  });
});

describe('цвета вне тем', () => {
  it('в index.css нет #fff / #ffffff / white', () => {
    expect(css).not.toMatch(/#fff(fff)?\b|(?<!-)\bwhite\b(?!-)/i);
  });
  it('кнопка Telegram: подпись ≥ 4.5, без чисто белого', () => {
    const tg = /tg: '(#[0-9a-fA-F]{6})'/.exec(tw)![1].toLowerCase();
    const ontg = /ontg: '(#[0-9a-fA-F]{6})'/.exec(tw)![1].toLowerCase();
    expect(ontg).not.toBe('#ffffff');
    expect(contrast(ontg, tg)).toBeGreaterThanOrEqual(4.5);
  });
});
