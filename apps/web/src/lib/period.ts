// Период экрана «Прогресс ученика» (specs/student-progress.md, AC-6, AC-7, AC-10): чистые функции, без React.
// Даты — строки 'YYYY-MM-DD' по Бишкеку (хелперы hifz-week.ts), «сегодня» приходит параметром: часовой пояс телефона не важен.
// Те же границы проверяет RPC student_progress (invalid_range, range_too_long) — интерфейс лишь не даёт их нарушить.
import { addDays, daysBetween, ddmm, dowOf } from './hifz-week';

export type Preset = 'week' | 'month' | 'custom';
export interface Period {
  preset: Preset;
  from: string;
  to: string;
}
/** Не больше 366 дней и не раньше 366 дней назад (AC-6, AC-7). */
export const MAX_DAYS = 366;
export const minFrom = (today: string) => addDays(today, -MAX_DAYS);

const pad2 = (n: number) => String(n).padStart(2, '0');
const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const minKey = (a: string, b: string) => (a < b ? a : b);

/** «Неделя» — 7 дней, последний из них — end. */
export function weekPeriod(end: string): Period {
  return { preset: 'week', from: addDays(end, -6), to: end };
}

/** «Месяц» — календарный: прошлые месяцы целиком, текущий — с 1-го по сегодня (решение 5). */
export function monthPeriod(y: number, m: number, today: string): Period {
  const from = `${y}-${pad2(m)}-01`;
  return { preset: 'month', from, to: minKey(`${y}-${pad2(m)}-${pad2(lastOfMonth(y, m))}`, today) };
}

export function defaultPeriod(preset: Preset, today: string): Period {
  if (preset === 'month') return monthPeriod(Number(today.slice(0, 4)), Number(today.slice(5, 7)), today);
  return weekPeriod(today); // «Период» без своих дат начинается с недели
}

/** Сдвиг «‹» (dir = −1) или «›» (dir = 1): неделя — на 7 дней, месяц — на месяц, свои даты — на свою длину. */
export function shiftPeriod(p: Period, dir: -1 | 1, today: string): Period {
  if (p.preset === 'month') {
    let y = Number(p.from.slice(0, 4));
    let m = Number(p.from.slice(5, 7)) + dir;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    return monthPeriod(y, m, today);
  }
  const len = daysBetween(p.from, p.to) + 1;
  const to = minKey(addDays(p.to, dir * len), today);
  return { preset: p.preset, from: addDays(to, -(len - 1)), to };
}

/** «‹» активна, пока сдвинутый период не уходит дальше 366 дней назад. */
export const canPrev = (p: Period, today: string) => shiftPeriod(p, -1, today).from >= minFrom(today);
/** «›» неактивна, если период уже заканчивается сегодня. */
export const canNext = (p: Period, today: string) => p.to < today;

export type RangeError = 'invalid_range_order' | 'not_yet' | 'range_too_long';
/** Проверки «Свои даты» в порядке AC-7. */
export function validateRange(from: string, to: string, today: string): RangeError | null {
  if (!from || !to || from > to) return 'invalid_range_order';
  if (to > today) return 'not_yet';
  if (daysBetween(from, to) + 1 > MAX_DAYS || from < minFrom(today)) return 'range_too_long';
  return null;
}

/** «13.12 – 19.12»; месяц — «Декабрь 2026»; период через Новый год — с годом. */
export function periodLabel(p: Period, months: readonly string[]): string {
  if (p.preset === 'month') return `${months[Number(p.from.slice(5, 7)) - 1]} ${p.from.slice(0, 4)}`;
  if (p.from.slice(0, 4) !== p.to.slice(0, 4)) return `${ddmm(p.from)}.${p.from.slice(2, 4)} – ${ddmm(p.to)}.${p.to.slice(2, 4)}`;
  return `${ddmm(p.from)} – ${ddmm(p.to)}`;
}

export interface ChartDay {
  date: string;
  page: number;
  goal: number;
}
export interface ChartBar {
  from: string;
  to: string;
  label: string;
  page: number;
  goal: number;
}
/**
 * Столбики графика (AC-10): до 31 дня — столбик на день (до 7 дней подпись «Пн», дольше — «15»),
 * длиннее — на каждые 7 дней от «С» с подписью «dd.mm». Сервер всегда отдаёт ряд по дням.
 */
export function bucketChart(chart: readonly ChartDay[], weekdays: readonly string[]): ChartBar[] {
  if (chart.length <= 31) {
    return chart.map((c) => ({
      from: c.date,
      to: c.date,
      label: chart.length <= 7 ? weekdays[dowOf(c.date)] : String(Number(c.date.slice(8))),
      page: c.page,
      goal: c.goal,
    }));
  }
  const out: ChartBar[] = [];
  for (let i = 0; i < chart.length; i += 7) {
    const part = chart.slice(i, i + 7);
    out.push({
      from: part[0].date,
      to: part[part.length - 1].date,
      label: ddmm(part[0].date),
      page: part.reduce((s, c) => s + c.page, 0),
      goal: part.reduce((s, c) => s + c.goal, 0),
    });
  }
  return out;
}

/** Подпись столбика при нажатии: «15.12» или «01.12 – 07.12». */
export const barRange = (b: ChartBar) => (b.from === b.to ? ddmm(b.from) : `${ddmm(b.from)} – ${ddmm(b.to)}`);

// Пресет и свои даты — до конца сессии, общие для своего и чужого прогресса (AC-7)
const PERIOD_KEY = 'kz.period';
export function loadPeriod(today: string): Period {
  try {
    const raw = JSON.parse(sessionStorage.getItem(PERIOD_KEY) ?? 'null') as Period | null;
    if (raw && ['week', 'month', 'custom'].includes(raw.preset) && /^\d{4}-\d{2}-\d{2}$/.test(raw.from) && /^\d{4}-\d{2}-\d{2}$/.test(raw.to)
      && !validateRange(raw.from, raw.to, today)) return raw;
  } catch {
    /* повреждённое значение — по умолчанию */
  }
  return weekPeriod(today);
}
export function savePeriod(p: Period) {
  try {
    sessionStorage.setItem(PERIOD_KEY, JSON.stringify(p));
  } catch {
    /* приватный режим */
  }
}
