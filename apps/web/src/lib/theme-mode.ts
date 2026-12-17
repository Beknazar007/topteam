// Чистые функции темы (без React): выбор, хранение на устройстве, применение к <html>, meta theme-color и шапке Telegram.
import { applyTelegramColors } from './telegram';

export type ThemeMode = 'paper' | 'night' | 'system';
export type ResolvedTheme = 'paper' | 'night';

/** Ключ совпадает с inline-скриптом в index.html (тема ставится до React, без вспышки). */
export const THEME_KEY = 'kz.theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

export function loadThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'paper' || v === 'night' || v === 'system' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemeMode(mode: ThemeMode) {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    /* приватный режим: тема живёт до перезагрузки */
  }
}

export function systemDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** Тема не выбрана → «Как в системе»: тёмный телефон — «Ночь», светлый — «Бумага». */
export function resolveTheme(mode: ThemeMode, dark = systemDark()): ResolvedTheme {
  if (mode === 'system') return dark ? 'night' : 'paper';
  return mode;
}

/** Ставит тему на <html> и красит строку состояния и шапку Telegram в фон темы (AC-64). */
export function applyTheme(theme: ResolvedTheme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  // Цвет берём из CSS-переменной, чтобы палитра жила только в index.css
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (!bg) return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = bg;
  applyTelegramColors(bg);
}
