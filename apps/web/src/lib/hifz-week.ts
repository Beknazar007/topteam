// Неделя хифза по Бишкеку (UTC+6, без летнего времени) — чистые функции, без React.
// Перенос weekKeyAt / segBounds / pace / paceChip / fmtLeft из reference/hifz/app.js; та же логика — в SQL
// (hifz_week_at, hifz_part_*, hifz_norm в миграции 20261217000014) и проверяется теми же примерами.
// Время — миллисекунды эпохи; даты — строки 'YYYY-MM-DD' по Бишкеку. Часовой пояс телефона не важен.
import { wrapPage } from './mushaf';

export type Part = 'A' | 'B';
export const DAY = 86_400_000;
const OFFSET = 6 * 3_600_000; // Бишкек — UTC+6 круглый год

/** Время уроков группы: 'HH:MM' (или 'HH:MM:SS' из БД). */
export interface Lessons {
  sun: string;
  thu: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const hmMs = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return ((h || 0) * 60 + (m || 0)) * 60_000;
};

/** Дата по Бишкеку для момента ms. */
export function dateKey(ms: number): string {
  const d = new Date(ms + OFFSET);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
/** Начало дня key по Бишкеку (мс эпохи). */
export function dayStart(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) - OFFSET;
}
export const addDays = (key: string, n: number) => dateKey(dayStart(key) + n * DAY + DAY / 2);
export const daysBetween = (a: string, b: string) => Math.round((dayStart(b) - dayStart(a)) / DAY);
/** День недели: 0 — воскресенье. */
export const dowOf = (key: string) => new Date(dayStart(key) + OFFSET).getUTCDay();
/** Момент «дата key, время hm» по Бишкеку. */
export const atTime = (key: string, hm: string) => dayStart(key) + hmMs(hm);

/** Неделя момента ms: воскресенье по Бишкеку; до воскресного урока — ещё прошлая неделя. */
export function weekAt(ms: number, L: Lessons): string {
  const k = dateKey(ms);
  const sun = addDays(k, -dowOf(k));
  return ms < atTime(sun, L.sun) ? addDays(sun, -7) : sun;
}

/** A: Вс-урок → Чт-урок; B: Чт-урок → следующий Вс-урок. */
export function partBounds(week: string, part: Part, L: Lessons): { from: number; to: number } {
  return part === 'A'
    ? { from: atTime(week, L.sun), to: atTime(addDays(week, 4), L.thu) }
    : { from: atTime(addDays(week, 4), L.thu), to: atTime(addDays(week, 7), L.sun) };
}

/** До урока в четверг активна A, после — B (AC-21). */
export function currentPart(ms: number, L: Lessons): { week: string; part: Part } {
  const week = weekAt(ms, L);
  return { week, part: ms < partBounds(week, 'A', L).to ? 'A' : 'B' };
}

/**
 * Норма на сегодня (AC-28): ceil((цель − прочитано до сегодня) / дней от сегодня (или от начала части) до дня урока включительно);
 * в день урока и позже — весь остаток.
 */
export function norm(goal: number, beforeToday: number, today: string, start: string, lesson: string): number {
  const rest = Math.max(0, goal - beforeToday);
  const first = today > start ? today : start;
  const days = daysBetween(first, lesson) + 1;
  return days <= 0 ? rest : Math.ceil(rest / days);
}

export interface Pace {
  count: number;
  rem: number; // осталось до цели
  daysLeft: number; // дней до урока включительно; 0 — срок прошёл
  doneToday: number;
  target: number; // норма на сегодня
  left: number; // мс до урока
  from: number;
  to: number;
  started: boolean;
}

/** Темп части (pace() в reference): count — всего в части, beforeToday — прочитано до сегодняшнего дня. */
export function pace(o: { count: number; beforeToday: number; reps: number; from: number; to: number; now: number }): Pace {
  const { count, beforeToday, reps, from, to, now } = o;
  const rem = Math.max(0, reps - count);
  const today = dateKey(now);
  const first = today > dateKey(from) ? today : dateKey(from);
  const daysLeft = now > to ? 0 : daysBetween(first, dateKey(to)) + 1;
  const target = daysLeft > 0 ? norm(reps, beforeToday, today, dateKey(from), dateKey(to)) : rem;
  return { count, rem, daysLeft, doneToday: count - beforeToday, target, left: to - now, from, to, started: now >= from || count > 0 };
}

/** Строки, нужные для чипов и времени (часть словаря i18n: t.time). */
export interface TimeDict {
  days: string[];
  d1: string;
  d2: string;
  d5: string;
  h: string;
  m: string;
  overdue: string;
  onPlan: string;
  lastDay: string;
  starts: string;
  today: string;
  done: string;
}

export type ChipKind = 'ok' | 'warn' | 'bad' | 'neutral';
export interface ChipView {
  kind: ChipKind;
  text: string;
}

/** «Чт 21:00» по Бишкеку. */
export function weekdayTime(ms: number, t: TimeDict): string {
  const d = new Date(ms + OFFSET);
  return `${t.days[d.getUTCDay()]} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Чип темпа (paceChip в reference): «✓ Готово», «по плану», «последний день», «срок прошёл». brief — короткий вид для «Чтения». */
export function paceChip(p: Pace, brief: boolean, t: TimeDict): ChipView | null {
  if (p.rem === 0) return { kind: 'ok', text: `✓ ${t.done}` };
  if (!p.started) return { kind: 'neutral', text: `${t.starts} ${weekdayTime(p.from, t)}` };
  if (p.daysLeft === 0) return { kind: 'bad', text: t.overdue };
  if (p.doneToday >= p.target) return { kind: 'ok', text: brief ? `✓ ${t.onPlan}` : `${t.onPlan} · ${t.today} ${p.doneToday}/${p.target}` };
  if (brief && p.daysLeft !== 1) return null;
  let text = brief ? t.lastDay : `${t.today} ${p.doneToday}/${p.target}`;
  if (!brief && p.daysLeft === 1) text += ` · ${t.lastDay}`;
  return { kind: p.daysLeft === 1 ? 'bad' : 'warn', text };
}

/** Склонение «день / дня / дней» (в ky — одна форма). */
export function dayWord(n: number, t: TimeDict): string {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return t.d1;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return t.d2;
  return t.d5;
}

/** «2 дня 5 ч», «3 ч 20 мин», «срок прошёл» (fmtLeft в reference). */
export function fmtLeft(ms: number, t: TimeDict): string {
  if (ms <= 0) return t.overdue;
  const dd = Math.floor(ms / DAY);
  const hh = Math.floor((ms % DAY) / 3_600_000);
  const mm = Math.floor((ms % 3_600_000) / 60_000);
  if (dd >= 1) return `${dd} ${dayWord(dd, t)}` + (dd < 3 && hh ? ` ${hh} ${t.h}` : '');
  if (hh >= 1) return `${hh} ${t.h} ${mm} ${t.m}`;
  return `${mm} ${t.m}`;
}

/** Страницы следующей недели после сдачи: +2 (после 604 — 1). */
export function nextPages(pageA: number): { a: number; b: number } {
  const a = wrapPage(pageA + 2);
  return { a, b: wrapPage(a + 1) };
}

/** «dd.mm» для даты key. */
export function ddmm(key: string): string {
  return `${key.slice(8)}.${key.slice(5, 7)}`;
}

/** «Вс 13.12 → Вс 20.12» — шапка «Недели» (AC-29). */
export function weekRange(week: string, days: string[]): string {
  return `${days[0]} ${ddmm(week)} → ${days[0]} ${ddmm(addDays(week, 7))}`;
}

/** Класс цвета кольца части: A — золото, B — бирюза, цель набрана — зелёный. */
export const partStroke = (part: Part, done: boolean) => (done ? 'stroke-ok' : part === 'A' ? 'stroke-gold' : 'stroke-teal');
