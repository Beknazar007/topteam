// Общие помощники e2e «Парные результаты»: временные блоки на сегодня и прямые проверки в базе СТЕНДА.
// Блоки создаются через те же RPC, что и в приложении, и удаляются через delete_result/delete_wod —
// так XP и серии у людей стенда откатываются честно и прогон можно повторять без сброса стенда.
import pg from 'pg';
import { expect, type Page, type Locator } from '@playwright/test';
import { DB_URL, assertLocal } from '../../stand/env.mjs';
import { PEOPLE } from '../../stand/people.mjs';
import { rpc } from '../../fixtures/app';

assertLocal(DB_URL.replace('postgresql', 'http'));

/** Название парного блока вчерашнего дня из stand/seed.mjs */
export const SEED_PAIR_WOD = 'AMRAP 10 в парах';
export const NAME = Object.fromEntries(Object.entries(PEOPLE).map(([k, p]) => [k, p.name])) as Record<keyof typeof PEOPLE, string>;

export async function sql<T = Record<string, unknown>>(q: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return (await c.query(q, params)).rows as T[];
  } finally {
    await c.end();
  }
}

export async function idOf(key: keyof typeof PEOPLE): Promise<string> {
  const [r] = await sql<{ id: string }>(`select id from profiles where tg_id = $1`, [PEOPLE[key].tg]);
  return r.id;
}

export async function gymId(): Promise<string> {
  const [r] = await sql<{ id: string }>(`select id from gyms where invite_code = 'STND26'`);
  return r.id;
}

/** id блока по названию (последний созданный) */
export async function wodId(title: string): Promise<string> {
  const [r] = await sql<{ id: string }>(`select id from wods where title = $1 order by created_at desc limit 1`, [title]);
  return r.id;
}

/** Удалить временный блок: сначала результаты (с откатом XP у обоих из пары), потом сам блок */
export async function dropBlock(title: string) {
  for (const w of await sql<{ id: string }>(`select id from wods where title = $1`, [title])) {
    // строки записавших/личные (logged_by is null) — delete_result удаляет и строку напарника
    for (const r of await sql<{ id: string }>(`select id from results where wod_id = $1 and logged_by is null`, [w.id])) {
      const d = await rpc('coach', 'delete_result', { p_result: r.id });
      expect(d.status, `delete_result ${JSON.stringify(d.body)}`).toBeLessThan(300);
    }
    // напарник без записавшего не бывает, но на всякий случай — через того же тренера
    for (const r of await sql<{ id: string }>(`select id from results where wod_id = $1`, [w.id])) {
      await rpc('coach', 'delete_result', { p_result: r.id });
    }
    const d = await rpc('coach', 'delete_wod', { p_wod: w.id });
    expect(d.status, `delete_wod ${JSON.stringify(d.body)}`).toBeLessThan(300);
  }
}

/** Свежий блок на сегодня (старый с тем же названием удаляется). По умолчанию — парный AMRAP. */
export async function freshBlock(
  title: string,
  opts: { paired?: boolean; format?: string; score?: string; capSec?: number | null } = {},
): Promise<string> {
  await dropBlock(title);
  const [{ today }] = await sql<{ today: string }>(`select bishkek_today()::text today`);
  const r = await rpc('coach', 'create_wod', {
    p_gym: await gymId(),
    p_date: today,
    p_title: title,
    p_format: opts.format ?? 'amrap',
    p_score_type: opts.score ?? 'rounds_reps',
    p_description: '10 мин на двоих:\n10 burpees\n10 wall balls',
    p_time_cap_sec: opts.capSec === undefined ? 600 : opts.capSec,
    p_kind: 'accessory',
    p_paired: opts.paired ?? true,
  });
  expect(r.status, `create_wod ${JSON.stringify(r.body)}`).toBeLessThan(300);
  return (r.body as { id: string }).id;
}

/** Записать результат от имени роли через RPC (как приложение) */
export async function logAs(role: keyof typeof PEOPLE, wod: string, score: number, partner?: keyof typeof PEOPLE, capped = false) {
  return rpc(role, 'log_result', {
    p_wod: wod,
    p_scale: 'RX',
    p_score: score,
    p_capped: capped,
    p_partner: partner ? await idOf(partner) : null,
  });
}

export type ResultRow = { id: string; user_id: string; score: string; scale: string; capped: boolean; is_pr: boolean; partner_id: string | null; logged_by: string | null };
export async function resultsOf(wod: string): Promise<ResultRow[]> {
  return sql<ResultRow>(`select id, user_id, score::text, scale, capped, is_pr, partner_id, logged_by from results where wod_id = $1`, [wod]);
}

export async function xpOf(key: keyof typeof PEOPLE): Promise<{ xp: number; workouts: number }> {
  const [r] = await sql<{ xp: number; workouts: number }>(`select xp, workouts from user_stats where user_id = $1`, [await idOf(key)]);
  return r;
}

/** Последние уведомления человека (очередь Telegram-бота) */
export async function notificationsOf(key: keyof typeof PEOPLE, kind: string): Promise<string[]> {
  const rows = await sql<{ text: string }>(
    `select text from notifications where user_id = $1 and kind = $2 order by id desc limit 5`,
    [await idOf(key), kind],
  );
  return rows.map((r) => r.text);
}

/** Карточка блока на «Сегодня»: самый вложенный div с названием блока */
export function blockCard(page: Page, title: string): Locator {
  return page.locator('div').filter({ has: page.getByText(title, { exact: true }) }).filter({ hasText: /Уже записали|Твой результат/ }).last();
}

/** Открыть доску нужного блока на /leaderboard */
export async function openBoard(page: Page, title: string, scale: 'RX' | 'Scaled' | 'Beginner' = 'RX') {
  await page.goto('/leaderboard');
  await page.getByRole('button', { name: /Блоки/ }).click();
  await page.getByRole('button', { name: new RegExp(title) }).first().click();
  await expect(page.getByText(title, { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^${scale}( ·|$)`) }).click();
}

/** Строка доски: самый вложенный div со ссылкой на атлета/пару с этим именем */
export function boardRow(page: Page, name: string | RegExp): Locator {
  return page.locator('div').filter({ has: page.getByRole('link', { name }) }).last();
}


/** Лента: листать «Показать ещё», пока не появится ссылка с этим именем (посты сида старше номинаций) */
export async function feedUntil(page: Page, name: string) {
  const link = page.getByRole('link', { name, exact: true });
  for (let i = 0; i < 10 && (await link.count()) === 0; i++) {
    const more = page.getByRole('button', { name: 'Показать ещё' });
    await more.waitFor({ timeout: 5000 });
    await more.click();
    await expect(page.getByRole('button', { name: 'Загрузка…' })).toHaveCount(0);
  }
  return link;
}

/**
 * Временно поднять дневной лимит тренировок с XP. Лимит считает события «workout» за сегодня, и повторные
 * прогоны (запись → удаление) его исчерпывают — тогда XP за тренировку честно равен 0 и AC-8 не проверить.
 */
export async function withWorkoutLimit<T>(fn: () => Promise<T>): Promise<T> {
  const [{ value }] = await sql<{ value: number }>(`select value from game_config where key = 'xp.workout_daily_limit'`);
  await sql(`update game_config set value = 1000 where key = 'xp.workout_daily_limit'`);
  try {
    return await fn();
  } finally {
    await sql(`update game_config set value = $1 where key = 'xp.workout_daily_limit'`, [value]);
  }
}
