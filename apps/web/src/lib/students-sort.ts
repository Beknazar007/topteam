// Строка списка «Ученики» (AC-10, AC-11) и сортировка «Отстают первыми» / «По имени». Чистые функции — vitest.
import type { StudentRow } from './api/group';
import { pace, type ChipView, type Pace, type Part, type TimeDict } from './hifz-week';

export type StudentsSort = 'behind' | 'name';

export interface StudentView {
  row: StudentRow;
  /** Текущая часть недели: до урока в четверг — A, после — B (как «Чтение» ученика, AC-21). */
  part: Part;
  pace: Pace | null;
  /** Насколько ученик отстал от нормы на сегодня (0 — не отстаёт). */
  lag: number;
}

export function studentView(row: StudentRow, now: number): StudentView {
  const part: Part = now >= row.parts.A.to ? 'B' : 'A';
  if (!row.assigned) return { row, part, pace: null, lag: 0 };
  const p = row.parts[part];
  const pc = pace({ count: p.count, beforeToday: p.before_today, reps: row.reps, from: p.from, to: p.to, now });
  // Срок прошёл, а цель не набрана — отставание на весь остаток
  const lag = pc.rem === 0 ? 0 : pc.daysLeft === 0 ? pc.rem : Math.max(0, pc.target - pc.doneToday);
  return { row, part, pace: pc, lag };
}

/** Чип строки (AC-10): «✓ Готово», «срок прошёл», «последний день», «по плану»; отстаёт без последнего дня — без чипа. */
export function rowChip(v: StudentView, t: TimeDict): ChipView | null {
  const p = v.pace;
  if (!p) return null;
  if (p.rem === 0) return { kind: 'ok', text: `✓ ${t.done}` };
  if (p.daysLeft === 0) return { kind: 'bad', text: t.overdue };
  if (p.daysLeft === 1) return { kind: 'bad', text: t.lastDay };
  if (p.doneToday >= p.target) return { kind: 'ok', text: t.onPlan };
  return null;
}

const byName = (a: StudentView, b: StudentView) => a.row.name.localeCompare(b.row.name, 'ru');

/**
 * «Отстают первыми»: сначала без страницы (AC-11), затем по отставанию от нормы на сегодня (больше — выше),
 * затем по доле прочитанного в текущей части (меньше — выше), затем по имени. «По имени» — по алфавиту.
 */
export function sortStudents(list: StudentView[], mode: StudentsSort): StudentView[] {
  const out = [...list];
  if (mode === 'name') return out.sort(byName);
  return out.sort((a, b) => {
    if (a.row.assigned !== b.row.assigned) return a.row.assigned ? 1 : -1;
    if (a.lag !== b.lag) return b.lag - a.lag;
    const ra = a.pace ? a.pace.count / a.row.reps : 0;
    const rb = b.pace ? b.pace.count / b.row.reps : 0;
    if (ra !== rb) return ra - rb;
    return byName(a, b);
  });
}
