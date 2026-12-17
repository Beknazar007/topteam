// Данные и помощники e2e «Прогресс группы» (specs/group-progress.md). Сид стенда даёт только текущую часть
// (3 прочтения Бакыта), поэтому прошлую часть — с днями и итогом к уроку — тест дописывает суперпользователем.
import type { Page } from '@playwright/test';
import type { Backend } from '../../stand/backend';
import { PEOPLE, type Role } from '../../stand/people';
import { expect, rpc } from '../../fixtures/app';

export type Day = { date: string; read: number; total: number; norm: number; done: boolean; goal: boolean };
export type Row = { name: string; me: boolean; reps: number; total: number; lesson: { read: number; reached: boolean } | null; days: Day[]; user_id?: string };
export type Progress = {
  week_start: string; part: 'A' | 'B'; today: string; focus: 'today' | 'lesson'; lesson_done: boolean; lesson_at: number;
  prev: { week: string; part: 'A' | 'B' } | null; next: { week: string; part: 'A' | 'B' } | null;
  days: string[]; group_assigned: boolean; staff: boolean; students: Row[];
};

export const ST = PEOPLE.student.name; // Бакыт Окуучуев — «Вы» у ученика
export const NP = PEOPLE.nopage.name; // Нурлан Жаңыев

/** Ответ RPC от имени роли: часть по умолчанию или явная. */
export async function progressOf(backend: Backend, role: Role, gym: string, sel?: { week: string; part: 'A' | 'B' }) {
  const r = await rpc(backend, role, 'group_progress', { p_gym: gym, p_week: sel?.week ?? null, p_part: sel?.part ?? null });
  expect(r.error, 'group_progress').toBeNull();
  return r.data as Progress;
}

/**
 * Прошлая часть (только что сданная): страница группы той недели и прочтения по дням.
 * Бакыт: 1-й день 6, 2-й — 6, 3-й — 18 (итог 30/30 — дошёл); Нурлан: 2-й день 5 (не дошёл).
 */
export async function seedPrevPart(backend: Backend, gym: string) {
  const [p] = await backend.sql<{ week: string; part: 'A' | 'B'; d1: string }>(
    `with c as (select hifz_week_at($1, now()) w, hifz_current_part($1, now()) pt),
          x as (select case when pt = 'B' then w else w - 7 end pw, case when pt = 'B' then 'A' else 'B' end pp from c)
     select to_char(pw, 'YYYY-MM-DD') week, pp part, to_char(bishkek_date(hifz_part_start($1, pw, pp)), 'YYYY-MM-DD') d1 from x`,
    [gym],
  );
  await backend.sql(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 62, 63, false) on conflict do nothing`, [gym, p.week]);
  for (const r of ['student', 'nopage'] as const) await backend.sql(`select ensure_week($1, $2, $3)`, [gym, PEOPLE[r].id, p.week]);
  const add = (r: Role, n: number, atSql: string) =>
    backend.sql(
      `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at)
       select $1, gen_random_uuid(), $2, 'page', $3, $4, t, t from generate_series(1, $5) i, lateral (select ${atSql} t) x`,
      [PEOPLE[r].id, gym, p.week, p.part, n],
    );
  const start = `hifz_part_start('${gym}', '${p.week}', '${p.part}')`;
  const dayAt = (k: number) => `(('${p.d1}'::date + ${k}) + time '10:00') at time zone 'Asia/Bishkek'`;
  await add('student', 6, `${start} + interval '1 hour'`);
  await add('student', 6, dayAt(1));
  await add('student', 18, dayAt(2));
  await add('nopage', 5, dayAt(1));
  return { week: p.week, part: p.part };
}

/** Открыть текущую часть: в день урока после его начала экран сначала показывает только что сданную (GP-9). */
export async function openCurrent(page: Page, backend: Backend, role: Role, gym: string) {
  const def = await progressOf(backend, role, gym);
  await expect(page.getByTestId('part-label')).toBeVisible();
  if (def.focus === 'lesson') await page.getByTestId('part-next').click();
  const cur = await progressOf(backend, role, gym, def.focus === 'lesson' ? def.next! : { week: def.week_start, part: def.part });
  await expect(page.getByTestId('lesson-chip')).toBeDisabled();
  return cur;
}

/** Открыть прошлую (сданную) часть: она открывается на «Итог к уроку» (GP-14). */
export async function openPrev(page: Page, backend: Backend, role: Role, gym: string) {
  const def = await progressOf(backend, role, gym);
  await expect(page.getByTestId('part-label')).toBeVisible();
  if (def.focus !== 'lesson') await page.getByTestId('part-prev').click();
  const sel = def.focus === 'lesson' ? { week: def.week_start, part: def.part } : def.prev!;
  return progressOf(backend, role, gym, sel);
}

/** Строка ученика по имени. */
export const rowOf = (page: Page, name: string) => page.getByTestId('progress-row').filter({ hasText: name });
