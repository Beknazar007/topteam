// Дочитывание прошлых недель (specs/progress-catchup.md): чистые функции «Чтения», «Недели» и «Прогресса группы».
// Без React — проверяются в vitest. Даты — строки 'YYYY-MM-DD' (воскресенье начала недели) по Бишкеку.
import { dowOf, type Part } from './hifz-week';
import type { PartStatus } from './group-progress';

/** Ответ student_reading_weeks: текущая неделя группы и прошлые недели ученика (новые сверху). */
export interface ReadingWeeks {
  current: string;
  // count_a / count_b — прочтения частей той недели (миграция 031); у старого кэша на устройстве их может не быть
  weeks: { week_start: string; page_a: number; page_b: number | null; reps: number; count_a?: number; count_b?: number }[];
}

/** Недочитанная часть прошлой недели — для строки «⏱ Долг» на «Чтении». */
export interface Debt {
  week_start: string;
  part: Part;
  page: number;
  count: number;
  reps: number;
}

/**
 * Долги ученика (решение человека 2026-12-22: листать недели стрелками было сложно): части прошлых недель, где цель
 * не набрана, — от самой старой к новой, чтобы закрывать по порядку. Без чисел (старый ответ) — долгов не показываем.
 */
export function debts(rw: ReadingWeeks | undefined): Debt[] {
  if (!rw) return [];
  const out: Debt[] = [];
  for (const w of [...rw.weeks].sort((a, b) => a.week_start.localeCompare(b.week_start))) {
    const parts: [Part, number | null, number | undefined][] = [['A', w.page_a, w.count_a], ['B', w.page_b, w.count_b]];
    for (const [part, page, count] of parts)
      if (page != null && count != null && count < w.reps) out.push({ week_start: w.week_start, part, page, count, reps: w.reps });
  }
  return out;
}

/**
 * Соседняя неделя для «‹ неделя ›» на «Чтении» (AC-8). weeks — прошлые недели ученика (новые сверху), sel — выбранная
 * прошлая неделя или null (текущая). dir −1 — раньше, +1 — позже. Возвращает неделю, null («Эта неделя»)
 * или undefined — соседа нет (кнопка неактивна). Недели без страницы, до вступления и импортированные в weeks не входят
 * (их отсекает сервер), поэтому пропускаются сами.
 */
export function stepWeek(weeks: readonly string[], cur: string | null, sel: string | null, dir: -1 | 1): string | null | undefined {
  const s = sel && sel !== cur ? sel : null;
  if (s === null) return dir === -1 ? weeks[0] : undefined;
  const i = weeks.indexOf(s);
  if (i < 0) return dir === 1 ? null : weeks[0];
  if (dir === -1) return weeks[i + 1];
  return i === 0 ? null : weeks[i - 1];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Параметры ссылки «/?week=2026-12-13&part=A» (AC-8). week — прошлая неделя или null (текущая); invalid — ссылка
 * не на неделю ученика: экран показывает текущую и тост «В эту неделю у вас не было страницы». Пока список недель
 * не загружен (weeks undefined), неделю проверяет сервер (student_week_at → no_page).
 */
export function resolveWeekParam(
  search: string | URLSearchParams,
  weeks: readonly string[] | undefined,
  cur: string | undefined,
): { week: string | null; part: Part | null; invalid: boolean } {
  const sp = typeof search === 'string' ? new URLSearchParams(search) : search;
  const raw = sp.get('week');
  const p = sp.get('part');
  const part: Part | null = p === 'A' || p === 'B' ? p : null;
  if (!raw) return { week: null, part, invalid: false };
  if (!ISO.test(raw) || Number.isNaN(Date.parse(raw)) || dowOf(raw) !== 0) return { week: null, part: null, invalid: true };
  if (cur && raw === cur) return { week: null, part, invalid: false };
  if (cur && raw > cur) return { week: null, part: null, invalid: true };
  if (weeks && !weeks.includes(raw)) return { week: null, part: null, invalid: true };
  return { week: raw, part, invalid: false };
}

/**
 * Сколько прочтений части сделано после урока (AC-11): только их можно отменить в прошлой неделе. count — число на
 * экране (сервер + недоставленные нажатия, applyPending), onTime — прочтения вовремя с сервера (их очередь не меняет:
 * в прошлую неделю нажатия всегда «Позже»).
 */
export function lateCount(count: number, onTime: number): number {
  return Math.max(0, count - onTime);
}

/** Правая часть дока в прошлой неделе (AC-9): «Осталось k» или «✓ Готово». */
export function remain(count: number, reps: number): { done: boolean; k: number } {
  const k = Math.max(0, reps - count);
  return { done: k === 0, k };
}

/** Первая недочитанная часть («✗ Не дошёл») — для «Дочитать неделю» и «Дочитать A/B» (AC-6, AC-17). */
export function firstMissedPart(cells: { A: { status?: PartStatus | null }; B: { status?: PartStatus | null } }): Part | null {
  if (cells.A.status === 'missed') return 'A';
  if (cells.B.status === 'missed') return 'B';
  return null;
}

/** Часть по умолчанию в прошлой неделе: первая, где цель не набрана, иначе A. */
export function defaultPastPart(parts: { A: { count: number }; B: { count: number } }, reps: number): Part {
  if (parts.A.count < reps) return 'A';
  if (parts.B.count < reps) return 'B';
  return 'A';
}

/** Ссылка «Дочитать»: «Чтение» на этой неделе и части (AC-6, AC-17). */
export const catchUpHref = (week: string, part: Part) => `/?week=${week}&part=${part}`;

/** Место в ленте страниц ученика: week null — текущая неделя. */
export interface PageSpot {
  week: string | null;
  part: Part;
}

/**
 * Свайп по листу на «Чтении» (решение человека 2026-12-22: «листать как в мусхафе»): лента — только страницы ученика,
 * от самой старой прошлой недели к текущей (A, затем B), без недель до вступления и импортированных (их нет в rw).
 * dir +1 — следующая (свайп вправо, книга справа налево), −1 — предыдущая. Нет соседа — null.
 */
export function swipeSpot(
  rw: ReadingWeeks | undefined,
  cur: { page_a: number | null; page_b: number | null },
  at: PageSpot,
  dir: -1 | 1,
): PageSpot | null {
  const seq: PageSpot[] = [];
  for (const w of [...(rw?.weeks ?? [])].sort((a, b) => a.week_start.localeCompare(b.week_start))) {
    if (w.page_a != null) seq.push({ week: w.week_start, part: 'A' });
    if (w.page_b != null) seq.push({ week: w.week_start, part: 'B' });
  }
  if (cur.page_a != null) seq.push({ week: null, part: 'A' });
  if (cur.page_b != null) seq.push({ week: null, part: 'B' });
  const i = seq.findIndex((s) => s.week === at.week && s.part === at.part);
  if (i < 0) return null;
  return seq[i + dir] ?? null;
}
