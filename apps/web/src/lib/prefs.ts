// Настройки устройства (AC-37: тема и вид хранятся на устройстве, язык — в профиле на сервере).
// Экраны этапа 1 (лист мусхафа, +1) читают отсюда вид, шрифт, «Не гасить экран», вибрацию и звук.
export interface Prefs {
  view: 'frame' | 'flow'; // «Как в мусхафе» / «Крупный текст»
  fontScale: number; // A− / A+, 0.8…1.6
  awake: boolean; // «Не гасить экран»
  haptic: boolean; // «Вибрация»
  sound: boolean; // «Звук нажатия»
  mushafPage: number; // последняя открытая страница мусхафа (AC-34)
}

export const PREFS_KEY = 'kz.prefs';
// Умолчания — как в старом приложении (def() в reference/hifz/app.js)
export const DEFAULT_PREFS: Prefs = { view: 'frame', fontScale: 1, awake: true, haptic: true, sound: false, mushafPage: 1 };

export function loadPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>;
    return { ...DEFAULT_PREFS, ...raw };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...loadPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* приватный режим */
  }
  return next;
}
