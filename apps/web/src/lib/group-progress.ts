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
  /** Итог к уроку (после начала урока сдачи). status и reached_on — этап 1b; в старом офлайн-кеше их может не быть. */
  lesson: { read: number; reached: boolean; status?: PartStatus; reached_on?: string | null } | null;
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

/**
 * Статус части (student-progress, этап 1b): «on_time» — дошёл до цели до начала урока сдачи, «late» — в начале урока
 * или позже, «missed» — неотменённых прочтений меньше цели, «running» — урок ещё не начался (статуса нет).
 */
export type PartStatus = 'on_time' | 'late' | 'missed' | 'running';
export interface WeekCell {
  n: number; // неотменённые прочтения части на момент запроса
  status: PartStatus;
  reached_on: string | null; // день «дошёл» по Бишкеку, только у on_time / late
}
export interface WeekStudent {
  user_id: string;
  name: string;
  me: boolean;
  reps: number; // цель на ту неделю
  parts: { A: WeekCell; B: WeekCell };
}
export interface WeekPartInfo {
  from: number; // мс эпохи
  to: number; // начало урока сдачи
  done: boolean; // урок уже начался
}
/** Ответ group_progress_week (AC-46). */
export interface WeekProgress {
  week_start: string;
  week_end: string;
  today: string;
  server_now: number;
  prev: string | null;
  next: string | null;
  parts: { A: WeekPartInfo; B: WeekPartInfo };
  group_assigned: boolean;
  staff: boolean;
  students: WeekStudent[];
  _fetchedAt: number;
}

/** Выбранный вид: дата дня части или «Итог части». */
export type ProgressView = string | 'lesson';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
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

// ===== Этап 1b: статусы частей и вид «Недели» =====

const reached = (s: PartStatus) => s === 'on_time' || s === 'late';

/** Статус строки «Итога части»; у старого кеша без status — по reached (только дошёл / не дошёл). */
export function lessonStatus(l: NonNullable<ProgressStudent['lesson']>): PartStatus {
  return l.status ?? (l.reached ? 'on_time' : 'missed');
}

/**
 * AC-50: «Меньше всех» — (1) дошедших частей ↑, (2) «Вовремя» ↑, (3) сумма прочтений ↑, (4) имя А→Я;
 * «Больше всех» — ключи 1–3 ↓. Часть «Идёт» в ключах 1–2 не считается (у неё ещё нет статуса), в ключе 3 — считается.
 */
export function sortWeek(students: readonly WeekStudent[], order: ProgressOrder = 'least'): WeekStudent[] {
  const k = dir(order);
  const key = (s: WeekStudent) => {
    const cells = [s.parts.A, s.parts.B];
    return [cells.filter((c) => reached(c.status)).length, cells.filter((c) => c.status === 'on_time').length, cells.reduce((a, c) => a + c.n, 0)];
  };
  return [...students].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return k * (ka[0] - kb[0]) || k * (ka[1] - kb[1]) || k * (ka[2] - kb[2]) || byName(a, b);
  });
}

/** AC-49: k — «Вовремя», m — «Позже», x — «Не дошли»; started — частей с начавшимся уроком (0 → «Неделя идёт…»). */
export function statusSummary(statuses: readonly PartStatus[]): { k: number; m: number; x: number; started: number } {
  const k = statuses.filter((s) => s === 'on_time').length;
  const m = statuses.filter((s) => s === 'late').length;
  const x = statuses.filter((s) => s === 'missed').length;
  return { k, m, x, started: k + m + x };
}

/** Строка итога вида «Недели» — обе части у всех учеников списка. */
export const weekSummary = (w: Pick<WeekProgress, 'students'>) =>
  statusSummary(w.students.flatMap((s) => [s.parts.A.status, s.parts.B.status]));

/** Строка итога «Итога части» — одна часть. */
export const lessonSummary = (students: readonly ProgressStudent[]) =>
  statusSummary(students.flatMap((s) => (s.lesson ? [lessonStatus(s.lesson)] : [])));

export interface StatusDict {
  onTime: string; // «✓ Вовремя»
  late: string; // «⏱ Позже · {day}»
  missed: string; // «✗ Не дошёл»
  running: string; // «Идёт · {n}/{reps}»
  days: string[]; // короткие дни недели, Вс = 0
}

/** «✓ Вовремя», «⏱ Позже · Пт 18.12», «✗ Не дошёл», «Идёт · 12/30». День — по дате Бишкека из ответа, без пояса телефона. */
export function statusLabel(cell: { status: PartStatus; reached_on: string | null; n: number }, reps: number, t: StatusDict): string {
  switch (cell.status) {
    case 'on_time':
      return t.onTime;
    case 'late':
      // День и дата — через неразрывный пробел: при переносе «Пт 18.12» не разрывается между строками
      return fmt(t.late, { day: cell.reached_on ? `${t.days[dowOf(cell.reached_on)]}\u00a0${ddmm(cell.reached_on)}` : '' }).replace(/ · $/, '');
    case 'missed':
      return t.missed;
    default:
      return fmt(t.running, { n: cell.n, reps });
  }
}

/** Класс цвета статуса (классы темы). */
export const statusTone = (s: PartStatus) =>
  s === 'on_time' ? 'text-ok' : s === 'late' ? 'text-gold' : s === 'missed' ? 'text-err' : 'text-muted';

/** AC-52 «Части» → «Недели»: неделя выбранной части. */
export const partToWeek = (sel: { week_start: string }) => sel.week_start;

/** AC-52 «Недели» → «Части»: часть B этой недели, если её урок уже начался, иначе A. */
export function weekToPart(w: Pick<WeekProgress, 'week_start' | 'parts'>): { week: string; part: 'A' | 'B' } {
  return { week: w.week_start, part: w.parts.B.done ? 'B' : 'A' };
}

/** «Неделя 13.12 – 20.12»: от воскресенья начала до воскресенья следующего урока. */
export function weekLabel(week: string, word: string): string {
  return fmt(word, { a: ddmm(week), b: ddmm(addDays(week, 7)) });
}

// ===== progress-catchup: компактная строка «Недель» (AC-5) =====

/** «13.12 – 20.12» — подпись недели без слова «Неделя» (AC-1: вид уже выбран переключателем). */
export function weekRangeLabel(week: string): string {
  return `${ddmm(week)} – ${ddmm(addDays(week, 7))}`;
}

/** День «Пт 18.12» — через неразрывный пробел, чтобы не разрывался при переносе. */
const dayDate = (date: string, days: readonly string[]) => `${days[dowOf(date)]}\u00a0${ddmm(date)}`;

const ICON: Record<PartStatus, string> = { on_time: '✓', late: '⏱', missed: '✗', running: '…' };

/** Ячейка строки «Недель»: значок статуса, «n/цель» и у «Позже» — день «Пт 18.12» второй строкой (AC-5). */
export function weekCellText(cell: WeekCell, reps: number, days: readonly string[]): { icon: string; value: string; date: string | null } {
  return {
    icon: ICON[cell.status] ?? '…',
    value: `${cell.n}/${reps}`,
    date: cell.status === 'late' && cell.reached_on ? dayDate(cell.reached_on, days) : null,
  };
}

export interface CellAriaDict {
  cellAria: string; // «Часть {p}: {status}, {n} из {reps}»
  ariaOnTime: string;
  ariaLate: string; // «Позже, {day}»
  ariaMissed: string;
  ariaRunning: string;
  days: readonly string[];
}

/** Полное значение ячейки для экранного диктора: «Часть A: Позже, Пт 18.12, 30 из 30» (AC-5). */
export function weekCellAria(part: 'A' | 'B', cell: WeekCell, reps: number, t: CellAriaDict): string {
  const status =
    cell.status === 'on_time'
      ? t.ariaOnTime
      : cell.status === 'late'
        ? fmt(t.ariaLate, { day: cell.reached_on ? dayDate(cell.reached_on, t.days).replace('\u00a0', ' ') : '' }).replace(/, $/, '')
        : cell.status === 'missed'
          ? t.ariaMissed
          : t.ariaRunning;
  return fmt(t.cellAria, { p: part, status, n: cell.n, reps });
}
