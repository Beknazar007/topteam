// Настройки устройства (AC-37: тема и вид хранятся на устройстве, язык — в профиле на сервере).
// Лист мусхафа, +1 и «Ещё» читают отсюда вид, шрифт, «Не гасить экран», вибрацию, звук и последнюю страницу мусхафа.
import { useSyncExternalStore } from 'react';

export interface Prefs {
  view: 'frame' | 'flow'; // «Как в мусхафе» / «Крупный текст»
  flowFs: number; // размер букв «Крупного текста», px (A− / A+, шаг 2, 22…56 — как flowFs в reference)
  awake: boolean; // «Не гасить экран»
  haptic: boolean; // «Вибрация»
  sound: boolean; // «Звук нажатия»
  mushafPage: number; // последняя открытая страница мусхафа (AC-34)
  studentsSort: 'behind' | 'name'; // сортировка «Учеников» у устаза (AC-10)
  guideSeen: number[]; // просмотренные главы «Как пользоваться» (gseen в reference)
  guideAuto: boolean; // «Как пользоваться» уже показан сам при первом входе ученика (один раз)
  partsOpen: boolean; // «Чтение»: карточки частей A/B развёрнуты (по умолчанию — одна тонкая строка, reading-compact)
  progressView: 'parts' | 'weeks'; // вид «Прогресса группы»: «Части» (привычный, по умолчанию) или «Недели» (student-progress AC-45)
  readingChrome: boolean; // «Чтение»: нижнее меню и док показаны (нажатие на лист показывает / прячет; по умолчанию — чистый лист и маленькая +1)
  sheetHint: boolean; // «Чтение»: подсказку «нажми на лист — меню, удержи слово — ошибка» уже убрали первым нажатием на лист
  progressOrder: 'least' | 'most'; // порядок «Прогресса группы» и «Учеников» плана: «Меньше всех» сверху по умолчанию (student-progress AC-2c)
}

export const PREFS_KEY = 'kz.prefs';
// Умолчания — как в старом приложении (def() в reference/hifz/app.js)
export const DEFAULT_PREFS: Prefs = { view: 'frame', flowFs: 32, awake: true, haptic: true, sound: false, mushafPage: 1, studentsSort: 'behind', guideSeen: [], guideAuto: false, partsOpen: false, readingChrome: false, sheetHint: false, progressView: 'parts', progressOrder: 'least' };
export const FLOW_FS_MIN = 22;
export const FLOW_FS_MAX = 56;

function sanitize(raw: Partial<Prefs>): Prefs {
  const p = { ...DEFAULT_PREFS, ...raw };
  if (p.view !== 'flow') p.view = 'frame';
  p.flowFs = Math.max(FLOW_FS_MIN, Math.min(FLOW_FS_MAX, Math.round(Number(p.flowFs) || 32)));
  p.mushafPage = Math.max(1, Math.min(604, Math.round(Number(p.mushafPage) || 1)));
  if (p.studentsSort !== 'name') p.studentsSort = 'behind';
  if (p.progressOrder !== 'most') p.progressOrder = 'least';
  if (p.progressView !== 'weeks') p.progressView = 'parts';
  for (const k of ['awake', 'haptic', 'sound', 'guideAuto', 'partsOpen', 'readingChrome', 'sheetHint'] as const) p[k] = Boolean(p[k]);
  p.guideSeen = Array.isArray(p.guideSeen) ? [...new Set(p.guideSeen.filter((n) => Number.isInteger(n) && n >= 0 && n < 50))] : [];
  return p;
}

export function loadPrefs(): Prefs {
  try {
    return sanitize(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let current: Prefs | null = null;
const listeners = new Set<() => void>();

export function savePrefs(patch: Partial<Prefs>): Prefs {
  const next = sanitize({ ...loadPrefs(), ...patch });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* приватный режим */
  }
  current = next;
  listeners.forEach((l) => l());
  return next;
}

const snapshot = () => (current ??= loadPrefs());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** Настройки с перерисовкой при изменении (лист мусхафа меняет вид сразу). */
export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, snapshot);
}
