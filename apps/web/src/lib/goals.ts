// Заучивание (этап 4): чистые помощники для экранов фрагментов. Те же правила, что в RPC save_goal
// (миграция 20261217000017): проверки AC-51, срок по умолчанию — ближайший урок (hifz_next_lesson), группировка AC-49.
import { addDays, currentPart, dateKey, partBounds, type Lessons } from './hifz-week';

export type GoalStatus = 'active' | 'ready' | 'passed' | 'failed';

/** Фрагмент из student_goals / goal_detail: строка hifz_goals + счётчики. */
export interface Goal {
  id: string;
  gym_id: string;
  user_id: string;
  surah: number;
  surah_name: string;
  ayah_from: number;
  ayah_to: number;
  due_date: string; // 'YYYY-MM-DD'
  reps_target: number | null;
  status: GoalStatus;
  verdict: 'passed' | 'failed' | null;
  verdict_at: string | null;
  by_ustaz: boolean;
  ustaz_note: string | null;
  count: number; // повторений (без отменённых)
  today: number;
  open_marks: number; // открытые ошибки на словах фрагмента
}

export const MAX_OPEN_GOALS = 10;
export const MAX_DUE_DAYS = 60;

/** Открытые — «В работе», «Готов к сдаче», «Не сдал» (AC-52). */
export const isOpen = (g: Pick<Goal, 'status'>) => g.status !== 'passed';
export const openGoalsCount = (goals: readonly Pick<Goal, 'status'>[] | undefined) => (goals ?? []).filter(isOpen).length;

/** «Аль-Мульк 10–20» — пометка в «Ошибках» и тексты. */
export const goalLabel = (g: Pick<Goal, 'surah_name' | 'ayah_from' | 'ayah_to'>) => `${g.surah_name} ${g.ayah_from}–${g.ayah_to}`;

/** Слово «сура:аят:слово» (или номер аята «s:a:0») внутри фрагмента. */
export function inGoal(key: string, g: Pick<Goal, 'surah' | 'ayah_from' | 'ayah_to'>): boolean {
  const [s, a] = key.split(':').map(Number);
  return s === g.surah && a >= g.ayah_from && a <= g.ayah_to;
}

/**
 * Срок по умолчанию (AC-50) — день ближайшего урока по Бишкеку: до урока в четверг — четверг, после — воскресенье.
 * Как hifz_next_lesson в БД.
 */
export function defaultDue(L: Lessons, now: number): string {
  const { week, part } = currentPart(now, L);
  return dateKey(partBounds(week, part, L).to);
}

export type GoalError =
  | { code: 'invalid_surah' }
  | { code: 'invalid_ayah'; n: number }
  | { code: 'invalid_range' }
  | { code: 'invalid_due' }
  | { code: 'invalid_reps' };

export interface GoalInput {
  surah: number | null;
  from: number | null;
  to: number | null;
  due: string;
  reps: number | null;
}

/**
 * Проверки AC-51 в том же порядке, что в save_goal: сура, «с» ≥ 1, «с» ≤ «по», «по» ≤ числа аятов, срок от сегодня
 * до +60 дней (при правке прежний срок можно оставить), повторений 1–200. ayahsOf — число аятов суры.
 */
export function validateGoal(v: GoalInput, ayahsOf: (s: number) => number | undefined, today: string, prevDue?: string): GoalError | null {
  const n = v.surah ? ayahsOf(v.surah) : undefined;
  if (!v.surah || !n) return { code: 'invalid_surah' };
  if (v.from === null || v.to === null || !Number.isInteger(v.from) || !Number.isInteger(v.to) || v.from < 1) return { code: 'invalid_ayah', n };
  if (v.from > v.to) return { code: 'invalid_range' };
  if (v.to > n) return { code: 'invalid_ayah', n };
  if (!(v.due === prevDue) && (!v.due || v.due < today || v.due > addDays(today, MAX_DUE_DAYS))) return { code: 'invalid_due' };
  if (v.reps !== null && (!Number.isInteger(v.reps) || v.reps < 1 || v.reps > 200)) return { code: 'invalid_reps' };
  return null;
}

/**
 * Группы экрана «Заучивание» (AC-49): «В работе» (и «Не сдал») и «К сдаче» — по сроку; «Сданные» — новые сверху.
 */
export function groupGoals<T extends Pick<Goal, 'status' | 'due_date' | 'verdict_at'>>(goals: readonly T[]) {
  const byDue = (a: T, b: T) => a.due_date.localeCompare(b.due_date);
  return {
    work: goals.filter((g) => g.status === 'active' || g.status === 'failed').sort(byDue),
    ready: goals.filter((g) => g.status === 'ready').sort(byDue),
    passed: goals.filter((g) => g.status === 'passed').sort((a, b) => (b.verdict_at ?? '').localeCompare(a.verdict_at ?? '')),
  };
}

/** Русское склонение: plural(3, ['аят', 'аята', 'аятов']) → 'аята'. В ky все три формы одинаковые. */
export function plural(n: number, forms: readonly [string, string, string] | readonly string[]): string {
  const a = Math.abs(n) % 10;
  const b = Math.abs(n) % 100;
  if (a === 1 && b !== 11) return forms[0];
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return forms[1];
  return forms[2];
}
