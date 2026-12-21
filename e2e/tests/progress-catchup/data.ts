// Данные и помощники e2e «Компактный «Прогресс группы» и дочитывание прошлых недель» (specs/progress-catchup.md).
// Сид стенда даёт только текущую неделю. Прошлые недели тест дописывает сам суперпользователем — только то, чего
// приложение не умеет: прошлые строки week_pages и прочтения задним числом. Строки week_pages вставляются напрямую,
// а не через ensure_week: тот заполняет пропуски от страницы группы, а тесту нужна неделя без строки (AC-8, AC-12).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { Backend } from '../../stand/backend';
import { PEOPLE, type Role } from '../../stand/people';
import { expect, rpc } from '../../fixtures/app';

export const ST = PEOPLE.student.name; // Бакыт Окуучуев
export const NP = PEOPLE.nopage.name; // Нурлан Жаңыев
export const DAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
export const DAYS_KY = ['Жк', 'Дш', 'Шш', 'Шр', 'Бш', 'Жм', 'Иш'];

export const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10); // ключ даты из ключа даты (не «сегодня» телефона)
};
export const ddmm = (key: string) => `${key.slice(8, 10)}.${key.slice(5, 7)}`;
export const dowOf = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();
/** «13.12 – 20.12» — подпись недели без слова «Неделя» (AC-1, AC-8). */
export const range = (week: string) => `${ddmm(week)} – ${ddmm(addDays(week, 7))}`;
/** Регэксп текста с пробелом или неразрывным пробелом между частями. */
export const sp = (s: string) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s\\u00a0]'));

/** «Сегодня» по Бишкеку, текущая неделя и часть группы — как считает сервер. */
export async function clock(backend: Backend, gym: string) {
  const [r] = await backend.sql<{ today: string; week: string; part: 'A' | 'B' }>(
    `select to_char(bishkek_today(), 'YYYY-MM-DD') today, to_char(hifz_week_at($1, now()), 'YYYY-MM-DD') week, hifz_current_part($1, now()) part`,
    [gym],
  );
  return r;
}

/** Строка недели ученика (как её создал бы ensure_week), без заполнения пропусков. */
export async function weekRow(b: Backend, gym: string, role: Role, week: string, a: number, opts: { reps?: number; personal?: boolean; imported?: boolean } = {}) {
  await b.sql(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, $3, $4, false) on conflict do nothing`, [gym, week, a, a + 1]);
  await b.sql(
    `insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, auto, personal, imported) values ($1, $2, $3, $4, $5, $6, false, $7, $8)`,
    [gym, PEOPLE[role].id, week, a, a + 1, opts.reps ?? 30, opts.personal ?? false, opts.imported ?? false],
  );
}

/**
 * n прочтений части прошлой недели: «before» — за 2 часа после начала части (вовремя), «after» — на следующий день
 * после урока в 10:00 по Бишкеку (+1 с на каждое). on_time — как считает сервер.
 */
export async function reads(b: Backend, gym: string, role: Role, week: string, part: 'A' | 'B', n: number, when: 'before' | 'after') {
  if (n <= 0) return;
  const at = when === 'before' ? `hifz_part_start($2, $3::date, $4) + interval '2 hours'` : `hifz_part_end($2, $3::date, $4) + interval '16 hours'`;
  await b.sql(
    `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at, on_time)
     select $1, gen_random_uuid(), $2, 'page', $3::date, $4, t, t, t <= hifz_part_end($2, $3::date, $4) from generate_series(1, $5) i,
       lateral (select ${at} + i * interval '1 second' t) x`,
    [PEOPLE[role].id, gym, week, part, n],
  );
}

export type Weeks = { cur: string; w1: string; w2: string; w3: string; w4: string; today: string };

/**
 * Прошлые недели для дочитывания (cur — текущая неделя группы):
 * - w1 = cur−7, стр. 62/63: Бакыт A 22 до урока (✗ Не дошёл), B 30 до урока (✓ Вовремя); Нурлан A 5, B 0;
 * - w2 = cur−14: у группы страница 60/61 есть, а строки Бакыта нет — «до вступления» (‹ её пропускает, +1 → no_page);
 * - w3 = cur−21, стр. 58/59: Бакыт A 30 до урока (✓), B 10 до урока (✗) — самая ранняя неделя ученика;
 * - w4 = cur−28, стр. 10/11: импортирована из старого приложения (‹ её пропускает, +1 → no_page).
 */
export async function seedPast(b: Backend, gym: string): Promise<Weeks> {
  const c = await clock(b, gym);
  const w1 = addDays(c.week, -7);
  const w2 = addDays(c.week, -14);
  const w3 = addDays(c.week, -21);
  const w4 = addDays(c.week, -28);
  await weekRow(b, gym, 'student', w1, 62);
  await weekRow(b, gym, 'nopage', w1, 62);
  await b.sql(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 60, 61, false) on conflict do nothing`, [gym, w2]);
  await weekRow(b, gym, 'student', w3, 58);
  await weekRow(b, gym, 'student', w4, 10, { imported: true });
  await reads(b, gym, 'student', w1, 'A', 22, 'before');
  await reads(b, gym, 'student', w1, 'B', 30, 'before');
  await reads(b, gym, 'nopage', w1, 'A', 5, 'before');
  await reads(b, gym, 'student', w3, 'A', 30, 'before');
  await reads(b, gym, 'student', w3, 'B', 10, 'before');
  return { cur: c.week, w1, w2, w3, w4, today: c.today };
}

/** Нажатие +1 / отмена через sync_reps от имени роли — статус операции. */
export async function syncOp(b: Backend, role: Role, op: 'add' | 'undo', week: string, part: 'A' | 'B', at = Date.now()) {
  const r = await rpc(b, role, 'sync_reps', { p_ops: [{ id: randomUUID(), op, kind: 'page', week, part, at }] });
  if (r.error) return r.error;
  return (r.data as { results: { status: string }[] }).results[0].status;
}

/** Неотменённые прочтения части: всего и вовремя. */
export async function partReads(b: Backend, role: Role, week: string, part: 'A' | 'B') {
  const [r] = await b.sql<{ n: number; on: number; late: number }>(
    `select count(*)::int n, count(*) filter (where on_time)::int "on", count(*) filter (where not on_time)::int late
     from readings where user_id = $1 and kind = 'page' and week_start = $2 and part = $3 and undone_at is null`,
    [PEOPLE[role].id, week, part],
  );
  return r;
}

export const plus = (page: Page) => page.getByRole('button', { name: /^Прочитал страницу: \+1/ });
export const undoBtn = (page: Page) => page.getByTestId('undo');

/** «Чтение»: раскрыть карточки частей (строка «A · Стр. 64 · n/30 ▾»). */
export async function openParts(page: Page) {
  const bar = page.getByTestId('parts-toggle');
  await expect(bar).toBeVisible();
  if ((await bar.getAttribute('aria-expanded')) !== 'true') await bar.click();
  await expect(page.getByTestId('week-nav')).toBeVisible();
}

/** «Прогресс группы»: вид «Недели». */
export async function openWeeks(page: Page, label = 'Недели') {
  await page.getByTestId('progress-view').getByRole('button', { name: label }).click();
  await expect(page.getByTestId('week-label')).toBeVisible();
}

/** В виде «Недели» листать «‹» до нужной недели (не больше 9 шагов). */
export async function goToWeek(page: Page, week: string) {
  const label = page.getByTestId('week-label');
  await expect(label).toHaveText(/^\d\d\.\d\d – \d\d\.\d\d$/);
  for (let i = 0; i < 10 && (await label.textContent()) !== range(week); i++) {
    const before = await label.textContent();
    await page.getByTestId('week-prev').click();
    await expect(label).not.toHaveText(before!);
  }
  await expect(label).toHaveText(range(week));
}

/** Ответ group_progress_week с n учениками (выдуманные имена) — для высоты шапки и строк (AC-3, AC-5). */
export function fakeWeek(week: string, n: number, me: { name: string; missed: boolean }) {
  const names = ['Алмаз Тестов', 'Бекжан Примеров', 'Гульназ Стендова', 'Данияр Образцов', 'Жылдыз Пробная', 'Канат Макетов', 'Мээрим Шаблонова', 'Нурбек Черновиков', 'Самат Длинноимянныйпримеров', 'Тилек Вымыслов'];
  const late = addDays(week, 5);
  const cells = [
    { A: { n: 30, status: 'on_time', reached_on: addDays(week, 2) }, B: { n: 30, status: 'late', reached_on: late } },
    { A: { n: 23, status: 'missed', reached_on: null }, B: { n: 30, status: 'on_time', reached_on: addDays(week, 6) } },
    { A: { n: 12, status: 'missed', reached_on: null }, B: { n: 0, status: 'missed', reached_on: null } },
  ];
  const students = Array.from({ length: n }, (_, i) => ({
    user_id: `00000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`,
    name: i === 0 ? me.name : names[i % names.length],
    me: i === 0,
    reps: 30,
    parts: i === 0 ? (me.missed ? cells[1] : cells[0]) : cells[i % 3],
  }));
  return {
    week_start: week,
    week_end: addDays(week, 7),
    today: addDays(week, 8),
    server_now: Date.parse(`${addDays(week, 8)}T06:00:00Z`),
    prev: addDays(week, -7),
    next: addDays(week, 7),
    group_assigned: true,
    staff: false,
    parts: {
      A: { from: Date.parse(`${week}T12:00:00Z`), to: Date.parse(`${addDays(week, 4)}T15:00:00Z`), done: true },
      B: { from: Date.parse(`${addDays(week, 4)}T15:00:00Z`), to: Date.parse(`${addDays(week, 7)}T12:00:00Z`), done: true },
    },
    students,
  };
}
