// Мусхаф: данные reference/hifz/mushaf-data.js (Quran.com) лежат статикой в public/mushaf/ и побайтно совпадают с эталоном.
// Файл (2.6 МБ) не входит в JS-бандл: грузится отдельным <script> после входа и кешируется Workbox (CacheFirst), AC-35.
// Помощники — перенос из reference/hifz/app.js (surahOfPage, pageSurahs, juzOf, pageTitle, findWord, wrapP).
import { useEffect, useState } from 'react';

/** Слово: [текст, ключ «сура:аят:слово»]; слово 0 — номер аята. */
export type Word = [string, string];
/** Строка листа: заголовок суры, басмала или строка слов. */
export type Line = ['h', number] | ['b'] | ['w', Word[]];
/** [название по-арабски, по-русски, первая страница, число аятов] */
export type SurahInfo = [string, string, number, number];
export interface Mushaf {
  bsm: string;
  surahs: SurahInfo[];
  pages: ({ l: Line[] } | null)[]; // индекс = номер страницы 1…604
}

declare global {
  interface Window {
    MUSHAF?: Mushaf;
  }
}

import { MUSHAF_SHA256 } from './mushaf-sha';
export { MUSHAF_SHA256 };
/** Новая версия данных — новый ?v= и новое имя кеша Workbox (vite.config.ts). */
export const MUSHAF_URL = `/mushaf/mushaf-data.js?v=${MUSHAF_SHA256.slice(0, 8)}`;
export const FONT_URL = '/fonts/UthmanicHafs.woff2';
export const PAGES = 604;

/** Первая страница каждого из 30 джузов (JUZ в reference). */
export const JUZ = [1, 22, 42, 62, 82, 102, 121, 142, 162, 182, 201, 222, 242, 262, 282, 302, 322, 342, 362, 382, 402, 422, 442, 462, 482, 502, 522, 542, 562, 582];

let loading: Promise<Mushaf> | null = null;

/** Вставляет <script> один раз и возвращает window.MUSHAF. При ошибке сети следующий вызов пробует снова. */
export function loadMushaf(): Promise<Mushaf> {
  if (window.MUSHAF) return Promise.resolve(window.MUSHAF);
  if (loading) return loading;
  loading = new Promise<Mushaf>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = MUSHAF_URL;
    s.async = true;
    s.onload = () => (window.MUSHAF ? resolve(window.MUSHAF) : reject(new Error('mushaf_empty')));
    s.onerror = () => {
      s.remove();
      loading = null;
      reject(new Error('mushaf_load_failed'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** Мусхаф для экрана: null, пока грузится; error — если не удалось (повтор — retry()). */
export function useMushaf() {
  const [m, setM] = useState<Mushaf | null>(() => window.MUSHAF ?? null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (m) return;
    let alive = true;
    loadMushaf().then(
      (x) => alive && setM(x),
      () => alive && setError(true),
    );
    return () => {
      alive = false;
    };
  }, [m, attempt]);
  return {
    mushaf: m,
    error,
    retry: () => {
      setError(false);
      setAttempt((a) => a + 1);
    },
  };
}

/** После 604 — 1, перед 1 — 604. */
export const wrapPage = (p: number) => ((((p - 1) % PAGES) + PAGES) % PAGES) + 1;
export const clampPage = (v: unknown) => Math.max(1, Math.min(PAGES, parseInt(String(v), 10) || 1));

/** Номер суры (1…114), которая идёт на странице p (последняя начавшаяся не позже p). */
export function surahOfPage(M: Mushaf, p: number): number {
  let s = 1;
  for (let i = 0; i < M.surahs.length; i++) {
    if (M.surahs[i][2] <= p) s = i + 1;
    else break;
  }
  return s;
}

/** Суры, слова или заголовки которых есть на странице, по порядку. */
export function pageSurahs(M: Mushaf, p: number): number[] {
  const set: number[] = [];
  for (const l of M.pages[p]?.l ?? []) {
    if (l[0] === 'w') {
      for (const w of l[1]) {
        const s = +w[1].split(':')[0];
        if (!set.includes(s)) set.push(s);
      }
    } else if (l[0] === 'h' && !set.includes(l[1])) set.push(l[1]);
  }
  return set;
}

export const surahName = (M: Mushaf, s: number) => M.surahs[s - 1]?.[1] ?? '';

export function juzOf(p: number): number {
  let j = 1;
  for (let i = 0; i < 30; i++) if (JUZ[i] <= p) j = i + 1;
  return j;
}

/** «Аль-Бакара» или «Аль-Фатиха – Аль-Бакара», если на странице несколько сур. */
export function pageTitle(M: Mushaf, p: number): string {
  const ss = pageSurahs(M, p);
  if (!ss.length) return surahName(M, surahOfPage(M, p));
  return surahName(M, ss[0]) + (ss.length > 1 ? ' – ' + surahName(M, ss[ss.length - 1]) : '');
}

export function findWord(M: Mushaf, key: string, p: number): string {
  for (const l of M.pages[p]?.l ?? []) if (l[0] === 'w') for (const w of l[1]) if (w[1] === key) return w[0];
  return '';
}

/** Страницы, на которых есть аяты from…to суры s (для фрагментов заучивания, этап 4). */
export function pagesOfRange(M: Mushaf, s: number, from: number, to: number): number[] {
  const start = M.surahs[s - 1]?.[2];
  if (!start) return [];
  const out: number[] = [];
  for (let p = start; p <= PAGES; p++) {
    let has = false;
    let past = false;
    for (const l of M.pages[p]?.l ?? []) {
      if (l[0] !== 'w') continue;
      for (const w of l[1]) {
        const [ws, wa] = w[1].split(':').map(Number);
        if (ws === s && wa >= from && wa <= to) has = true;
        if (ws > s || (ws === s && wa > to)) past = true;
      }
    }
    if (has) out.push(p);
    if (past) break;
  }
  return out;
}
