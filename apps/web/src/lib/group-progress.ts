// «Прогресс группы» (specs/group-progress.md): типы ответа RPC group_progress и чистые функции экрана — без React.
// Числа (норма, итог к уроку) считает сервер; здесь только выбор дня, сортировка, подписи и сводка.
import { addDays, dateKey, ddmm, dowOf } from './hifz-week';
import { fmt } from './i18n/fmt';

export interface ProgressDay {
  date: string; // 'YYYY-MM-DD' по Бишкеку
  read: number; // прочитано за день
  total: number; // накоплено за часть на конец дня
  norm: number; // норма дня
  done: boolean; // read ≥ norm
  goal: boolean; // цель части набрана до этого дня (норма 0 — «✓ цель»)
}
export interface ProgressStudent {
  name: string;
  me: boolean;
  reps: number; // цель на ту неделю
  total: number; // живой итог части
  lesson: { read: number; reached: boolean } | null; // итог к уроку (после начала урока сдачи)
  days: ProgressDay[];
  /** У всех ролей: строка открывает прогресс ученика /progress/<id> (student-progress AC-2). */
  user_id: string;
}
export interface GroupProgress {
  week_start: string;
  part: 'A' | 'B';
  from: number; // мс эпохи
  to: number;
  today: string;
  server_now: number;
  focus: 'today' | 'lesson';
  lesson_done: boolean;
  lesson_at: number;
  prev: { week: string; part: 'A' | 'B' } | null;
  next: { week: string; part: 'A' | 'B' } | null;
  days: string[];
  group_assigned: boolean;
  staff: boolean;
  students: ProgressStudent[];
  /** Клиентское время загрузки — «данные на ЧЧ:ММ» без сети (GP-16). */
  _fetchedAt: number;
}

/** Выбранный вид: дата дня части или «Итог части». */
export type ProgressView = string | 'lesson';

const byName = (a: ProgressStudent, b: ProgressStudent) => a.name.localeCompare(b.name);
export const dayOf = (s: ProgressStudent, date: string) => s.days.find((d) => d.date === date);

/**
 * Порядок списка (student-progress AC-2a…2c): «most» — больше всех сверху (как было в GP-6),
 * «least» — меньше всех сверху, чтобы сразу видеть отстающих. Обращаются только числовые ключи, имя всегда А→Я.
 */
export type ProgressOrder = 'least' | 'most';
const dir = (order: ProgressOrder) => (order === 'most' ? -1 : 1);

/** GP-6: за часть на конец дня, за день, имя по алфавиту. Мест и номеров нет — только порядок. */
export function sortRows(students: readonly ProgressStudent[], date: string, order: ProgressOrder = 'least'): ProgressStudent[] {
  const k = dir(order);
  return [...students].sort((a, b) => {
    const da = dayOf(a, date);
    const db = dayOf(b, date);
    return k * ((da?.total ?? 0) - (db?.total ?? 0)) || k * ((da?.read ?? 0) - (db?.read ?? 0)) || byName(a, b);
  });
}

/** Итог части: по всему прочитанному за часть, затем имя. */
export function sortLesson(students: readonly ProgressStudent[], order: ProgressOrder = 'least'): ProgressStudent[] {
  const k = dir(order);
  return [...students].sort((a, b) => k * ((a.lesson?.read ?? 0) - (b.lesson?.read ?? 0)) || byName(a, b));
}

export function sortFor(students: readonly ProgressStudent[], view: ProgressView, order: ProgressOrder = 'least'): ProgressStudent[] {
  return view === 'lesson' ? sortLesson(students, order) : sortRows(students, view, order);
}

/** Строка итога: k — выполнили норму дня (или дошли до цели к уроку), n — все ученики списка. */
export function summary(students: readonly ProgressStudent[], view: ProgressView): { k: number; n: number } {
  const k =
    view === 'lesson'
      ? students.filter((s) => s.lesson?.reached).length
      : students.filter((s) => dayOf(s, view)?.done).length;
  return { k, n: students.length };
}

/** Подпись дня: «Сегодня», «Вчера» или «Пн 15» (даты — по Бишкеку, пояс телефона не важен). */
export function dayLabel(date: string, today: string, t: { today: string; yesterday: string; days: string[] }): string {
  if (date === today) return t.today;
  if (date === addDays(today, -1)) return t.yesterday;
  return `${t.days[dowOf(date)]} ${Number(date.slice(8))}`;
}

/** «Часть A · 14.12–18.12»: буква части и даты её первого и последнего дня. */
export function partLabel(p: Pick<GroupProgress, 'part' | 'from' | 'to'>, partWord: string): string {
  return `${fmt(partWord, { p: p.part })} · ${ddmm(dateKey(p.from))}–${ddmm(dateKey(p.to))}`;
}

/** Заполнение полосы, % (не больше 100; цель 0 — без деления на ноль). */
export function barPct(n: number, reps: number): number {
  if (reps <= 0) return n > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, (n / reps) * 100));
}

/**
 * Вид при открытии части (GP-9, GP-14): после урока сдачи — «Итог части» (в день урока это и есть focus 'lesson',
 * у прошлой части — её итог), иначе последний доступный день (сегодня).
 */
export function initialView(p: Pick<GroupProgress, 'focus' | 'lesson_done' | 'days'>): ProgressView {
  if (p.focus === 'lesson' || p.lesson_done || p.days.length === 0) return 'lesson';
  return p.days[p.days.length - 1];
}

/** Выбранный вид после обновления данных: выбранный день остаётся, если он есть в части; иначе вид по умолчанию. */
export function resolveView(p: Pick<GroupProgress, 'focus' | 'lesson_done' | 'days'>, view: ProgressView | null): ProgressView {
  if (view === 'lesson' && p.lesson_done) return 'lesson';
  if (view && view !== 'lesson' && p.days.includes(view)) return view;
  return initialView(p);
}

/** «ЧЧ:ММ» по Бишкеку — «данные на 14:05». */
export function hhmm(ms: number): string {
  const d = new Date(ms + 6 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
