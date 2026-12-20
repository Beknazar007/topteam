// План страниц группы (specs/student-progress.md, этап 2): типы ответа RPC group_plan и чистые функции экрана — без React.
// Страницы, P, N, r и s считает сервер (hifz_plan_state); здесь только порядок списка, подписи и тексты ошибок.
import { ddmm, weekRange } from './hifz-week';
import { fmt, type Dict } from './i18n';
import type { ProgressOrder } from './group-progress';

export interface PlanWeek {
  week_start: string;
  page_a: number;
  page_b: number;
  a_in: boolean;
  b_in: boolean;
  a_end: number;
  b_end: number;
  current: boolean;
  past: boolean;
  override: 'page' | 'repeat' | null;
}
export interface PlanStudent {
  user_id: string;
  name: string;
  r: number;
  s: number;
  me: boolean;
}
export interface PlanState {
  weeks: PlanWeek[];
  more_after: boolean;
  p: number;
  n: number | null;
  w: number | null;
  x: number | null;
  first: number | null;
  last: number | null;
  last_passed: number | null;
  cur_week: string;
  today: string;
  students: PlanStudent[];
}
export interface PlanInfo {
  id: string;
  title: string;
  due_date: string | null;
  remind_at: string;
  start_week: string;
  status: 'active' | 'done';
}
export interface GroupPlan {
  staff: boolean;
  cur_week: string;
  today: string;
  plan: PlanInfo | null;
  state: PlanState | null;
  group_page?: number | null;
  start_options?: { week: string; page_a: number | null }[];
  /** Клиентское время загрузки — «данные на ЧЧ:ММ» без сети. */
  _fetchedAt: number;
}
export interface PlanPreview {
  w: number | null;
  n: number | null;
  first: number | null;
  last: number | null;
}

const byName = (a: PlanStudent, b: PlanStudent) => a.name.localeCompare(b.name);
/** AC-24: ключ — r, при равенстве s, затем имя А→Я; «Меньше всех» обращает r и s, имя по-прежнему А→Я. */
export function sortPlanRows(rows: readonly PlanStudent[], order: ProgressOrder = 'least'): PlanStudent[] {
  const k = order === 'most' ? -1 : 1;
  return [...rows].sort((a, b) => k * (a.r - b.r) || k * (a.s - b.s) || byName(a, b));
}

/** «Вс 20.12 → Вс 27.12 · Стр. 66–67». */
export function weekLine(w: Pick<PlanWeek, 'week_start' | 'page_a' | 'page_b'>, t: Dict): string {
  return `${weekRange(w.week_start, t.time.days)} · ${fmt(t.plan.pages, { a: w.page_a, b: w.page_b })}`;
}

/** Строка под названием: «до 16.02 · осталось 5 нед.» или «Дата окончания пока не задана». */
export function planHeadline(plan: Pick<PlanInfo, 'due_date'>, state: Pick<PlanState, 'x'>, t: Dict): string {
  if (!plan.due_date) return t.plan.noDueLine;
  return fmt(t.plan.dueLine, { date: ddmm(plan.due_date), x: state.x ?? 0 });
}

/** Полоса «r из P», % (P = 0 — пусто). */
export const planPct = (r: number, p: number) => (p > 0 ? Math.max(0, Math.min(100, (r / p) * 100)) : 0);

/** Ошибка RPC плана → текст. invalid_due — одна ошибка сервера на два случая: дата не в будущем или до неё нет уроков. */
export function planErrorText(e: unknown, t: Dict, ctx: { due?: string | null; today?: string } = {}): string {
  const msg = (e as { message?: string } | null)?.message ?? String(e);
  if (msg.includes('plan_exists')) return t.plan.errPlanExists;
  if (msg.includes('plan_closed')) return t.plan.errClosed;
  if (msg.includes('week_closed')) return t.plan.errWeekClosed;
  if (msg.includes('range_too_long')) return t.plan.errDueFar;
  if (msg.includes('invalid_due')) return ctx.due && ctx.today && ctx.due <= ctx.today ? t.plan.errDueFuture : t.plan.errNoLessons;
  if (msg.includes('invalid_name')) return t.plan.errName;
  if (msg.includes('invalid_time')) return t.plan.errTime;
  if (msg.includes('invalid_page')) return t.plan.errPage;
  if (msg.includes('invalid_week')) return t.plan.errWeek;
  if (msg.includes('forbidden')) return t.err.forbidden;
  return t.err.generic;
}

/** Проверки шторки до запроса — те же, что в RPC (AC-20); null — можно сохранять. */
export function validatePlan(f: { title: string; due: string | null; remind: string }, today: string, maxDue: string, t: Dict): string | null {
  const len = Array.from(f.title.trim()).length;
  if (len < 2 || len > 80) return t.plan.errName;
  if (f.due !== null) {
    if (f.due <= today) return t.plan.errDueFuture;
    if (f.due > maxDue) return t.plan.errDueFar;
  }
  if (!/^\d\d:\d\d$/.test(f.remind) || f.remind < '05:00' || f.remind > '21:00') return t.plan.errTime;
  return null;
}
