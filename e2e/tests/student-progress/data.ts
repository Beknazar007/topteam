// Данные и помощники e2e «Прогресс ученика за период и план страниц» (specs/student-progress.md).
// Сид стенда даёт только текущую часть (3 прочтения Бакыта, ошибки на стр. 64, фрагменты со сроком через 3 дня).
// Прошлую сданную часть, план и прочее тест дописывает сам: через RPC от имени людей, суперпользователем — только то,
// чего приложение не умеет (прошлые прочтения, сдвиг дат).
import type { Page } from '@playwright/test';
import type { Backend } from '../../stand/backend';
import { PEOPLE, type Role } from '../../stand/people';
import { expect, rpc } from '../../fixtures/app';

export const ST = PEOPLE.student.name; // Бакыт Окуучуев
export const NP = PEOPLE.nopage.name; // Нурлан Жаңыев

export type Sprog = {
  name: string; me: boolean; full: boolean; from: string; to: string; today: string; server_now: number; days_total: number;
  page_reads: number; goal_reads: number; days_read: number; parts_total: number; parts_on_time: number; parts_passed: number;
  new_ayahs: number; marks_new: number; marks_fixed: number; chart: { date: string; page: number; goal: number }[];
  tasks?: { parts: { week: string; part: 'A' | 'B'; lesson_at: number; page: number; reps: number; count: number; on_time: boolean; passed: boolean | null; comment: string | null }[]; goals: { id: string; due_date: string }[] };
};
export type PlanWeek = { week_start: string; page_a: number; page_b: number; a_in: boolean; b_in: boolean; current: boolean; past: boolean; override: 'page' | 'repeat' | null };
export type PlanState = { weeks: PlanWeek[]; more_after: boolean; p: number; n: number | null; w: number | null; x: number | null; first: number | null; last: number | null; cur_week: string; today: string; students: { user_id: string; name: string; r: number; s: number; me: boolean }[] };
export type GroupPlan = { staff: boolean; cur_week: string; today: string; plan: { id: string; title: string; due_date: string | null; remind_at: string; start_week: string; status: 'active' | 'done' } | null; state: PlanState | null; group_page?: number | null; start_options?: { week: string; page_a: number | null }[] };

/** «Сегодня» по Бишкеку и текущая неделя группы — как считает сервер. */
export async function clock(backend: Backend, gym: string) {
  const [r] = await backend.sql<{ today: string; week: string; part: 'A' | 'B' }>(
    `select to_char(bishkek_today(), 'YYYY-MM-DD') today, to_char(hifz_week_at($1, now()), 'YYYY-MM-DD') week, hifz_current_part($1, now()) part`,
    [gym],
  );
  return r;
}

export const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10); // ключ даты из ключа даты (не «сегодня» телефона)
};
export const ddmm = (key: string) => `${key.slice(8, 10)}.${key.slice(5, 7)}`;
export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

/** Ответ student_progress от имени роли (ожидаем успех). */
export async function sprogOf(backend: Backend, role: Role, user: string, from: string, to: string) {
  const r = await rpc(backend, role, 'student_progress', { p_user: user, p_from: from, p_to: to });
  expect(r.error, 'student_progress').toBeNull();
  return r.data as Sprog;
}

/** Ответ group_plan от имени роли (ожидаем успех). */
export async function planOf(backend: Backend, role: Role, gym: string) {
  const r = await rpc(backend, role, 'group_plan', { p_gym: gym });
  expect(r.error, 'group_plan').toBeNull();
  return r.data as GroupPlan;
}

/** Создать план от имени устаза (как кнопка «Сохранить» в шторке): первая неделя — текущая, страница группы. */
export async function createPlan(backend: Backend, gym: string, opts: { title?: string; due?: string | null; start?: string; page?: number | null; role?: Role } = {}) {
  const c = await clock(backend, gym);
  const r = await rpc(backend, opts.role ?? 'ustaz', 'create_group_plan', {
    p_gym: gym, p_title: opts.title ?? 'До Орозо', p_due: opts.due ?? null, p_start: opts.start ?? c.week, p_page: opts.page ?? null, p_remind: '13:00',
  });
  expect(r.error, 'create_group_plan').toBeNull();
  return r.data as GroupPlan;
}

/**
 * Прошлая сданная часть: прошлая неделя группы со страницей 62/63, у обоих учеников строка недели.
 * Бакыт набрал 30 до урока части A (вовремя), устаз поставил «Сдал» с комментарием; Нурлан — 5.
 * Возвращает неделю и дату урока A (по Бишкеку).
 */
export async function seedLastWeek(backend: Backend, gym: string) {
  const [w] = await backend.sql<{ week: string; lesson: string }>(
    `select to_char(hifz_week_at($1, now()) - 7, 'YYYY-MM-DD') week,
            to_char(bishkek_date(hifz_part_end($1, hifz_week_at($1, now()) - 7, 'A')), 'YYYY-MM-DD') lesson`,
    [gym],
  );
  await backend.sql(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 62, 63, false) on conflict do nothing`, [gym, w.week]);
  for (const r of ['student', 'nopage'] as const) await backend.sql(`select ensure_week($1, $2, $3)`, [gym, PEOPLE[r].id, w.week]);
  const add = (r: Role, n: number, onTime: boolean) =>
    backend.sql(
      `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at, on_time)
       select $1, gen_random_uuid(), $2, 'page', $3::date, 'A', t, t, $5 from generate_series(1, $4) i,
         lateral (select hifz_part_start($2, $3::date, 'A') + interval '2 hours' t) x`,
      [PEOPLE[r].id, gym, w.week, n, onTime],
    );
  await add('student', 30, true);
  await add('nopage', 5, true);
  await backend.sql(
    `update week_pages set a_passed = true, a_comment = 'Хорошо, без пауз' where gym_id = $1 and user_id = $2 and week_start = $3`,
    [gym, PEOPLE.student.id, w.week],
  );
  return w;
}

/** Строка «Прогресса группы» по имени. */
export const rowOf = (page: Page, name: string) => page.getByTestId('progress-row').filter({ hasText: name });

/** Открыть на «Прогрессе группы» текущую часть (в день урока экран сначала показывает только что сданную, GP-9). */
export async function showCurrentPart(page: Page, backend: Backend, role: Role, gym: string) {
  const r = await rpc(backend, role, 'group_progress', { p_gym: gym, p_week: null, p_part: null });
  await expect(page.getByTestId('part-label')).toBeVisible();
  if ((r.data as { focus: string }).focus === 'lesson') await page.getByTestId('part-next').click();
  await expect(page.getByTestId('lesson-chip')).toBeDisabled();
}

// ---------- Этап 1b: «Прогресс группы» по неделям и статусы частей ----------
export const DAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
export const dowOf = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();
/** «06.12 – 13.12»: воскресенье начала → воскресенье следующего урока (AC-46); без слова «Неделя» — progress-catchup AC-1. */
export const weekTitle = (week: string) => `${ddmm(week)} – ${ddmm(addDays(week, 7))}`;

export type WeekCell = { n: number; status: 'on_time' | 'late' | 'missed' | 'running'; reached_on: string | null };
export type WeekResp = {
  week_start: string; week_end: string; today: string; prev: string | null; next: string | null; group_assigned: boolean; staff: boolean;
  parts: Record<'A' | 'B', { from: number; to: number; done: boolean }>;
  students: { user_id: string; name: string; me: boolean; reps: number; parts: Record<'A' | 'B', WeekCell> }[];
};

/** Ответ group_progress_week от имени роли (ожидаем успех). */
export async function weekOf(backend: Backend, role: Role, gym: string, week: string | null = null) {
  const r = await rpc(backend, role, 'group_progress_week', { p_gym: gym, p_week: week });
  expect(r.error, 'group_progress_week').toBeNull();
  return r.data as WeekResp;
}

/**
 * Неделя две недели назад (обе части давно сданы при любом дне и времени запуска): страница группы 60/61.
 * Бакыт: A — 30 до урока (✓ Вовремя); B — 22 до урока и 8 на следующий день после урока в 10:00 (⏱ Позже · <день>).
 * Нурлан: A — 5, B — 0 (✗ Не дошёл в обеих). Итог недели: «✓ Вовремя 1 · ⏱ Позже 1 · ✗ Не дошли 2».
 */
export async function seedStatusWeek(backend: Backend, gym: string) {
  const [w] = await backend.sql<{ week: string; late: string }>(
    `select to_char(hifz_week_at($1, now()) - 14, 'YYYY-MM-DD') week,
            to_char(bishkek_date(hifz_part_end($1, hifz_week_at($1, now()) - 14, 'B') + interval '16 hours'), 'YYYY-MM-DD') late`,
    [gym],
  );
  await backend.sql(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 60, 61, false) on conflict do nothing`, [gym, w.week]);
  for (const r of ['student', 'nopage'] as const) await backend.sql(`select ensure_week($1, $2, $3)`, [gym, PEOPLE[r].id, w.week]);
  const add = (r: Role, part: 'A' | 'B', n: number, atSql: string) =>
    backend.sql(
      `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at, on_time)
       select $1, gen_random_uuid(), $2, 'page', $3::date, $4, t, t, t <= hifz_part_end($2, $3::date, $4) from generate_series(1, $5) i,
         lateral (select ${atSql} + i * interval '1 second' t) x`,
      [PEOPLE[r].id, gym, w.week, part, n],
    );
  const start = (p: 'A' | 'B') => `hifz_part_start($2, $3::date, '${p}') + interval '2 hours'`;
  await add('student', 'A', 30, start('A'));
  await add('student', 'B', 22, start('B'));
  await add('student', 'B', 8, `hifz_part_end($2, $3::date, 'B') + interval '16 hours'`);
  await add('nopage', 'A', 5, start('A'));
  return w;
}

/** В виде «Недели» листать «‹» до нужной недели (не больше 9 шагов). */
export async function goToWeek(page: Page, week: string) {
  const label = page.getByTestId('week-label');
  await expect(label).toHaveText(/^\d\d\.\d\d – \d\d\.\d\d$/);
  for (let i = 0; i < 10 && (await label.textContent()) !== weekTitle(week); i++) {
    const before = await label.textContent();
    await page.getByTestId('week-prev').click();
    await expect(label).not.toHaveText(before!);
  }
  await expect(label).toHaveText(weekTitle(week));
}

/** Открыть вид «Недели» переключателем «Части / Недели». */
export async function openWeeks(page: Page) {
  await page.getByTestId('progress-view').getByRole('button', { name: 'Недели' }).click();
  await expect(page.getByTestId('week-label')).toBeVisible();
}
