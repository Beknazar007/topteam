// Парные результаты · посторонний (Гость Сбоку, не член зала): не видит парный блок и не может с ним ничего сделать.
// «Атлет другого зала» на стенде не заведён (зал один) — этот случай проверяют тесты БД (supabase/tests/db.test.mjs, AC-22).
import { test, expect, loginAs, rpc } from '../../fixtures/app';
import { NAME, SEED_PAIR_WOD, idOf, resultsOf, sql, wodId } from './pair-stand';

const ROLE = 'outsider' as const;

test.describe(`team-results · ${ROLE}`, () => {
  test('AC-22: не видит парный блок, его доску и запись пары в ленте', async ({ page }) => {
    for (const path of ['/', '/week', '/leaderboard', '/feed']) {
      await loginAs(page, ROLE, path);
      await page.waitForLoadState('networkidle'); // данные зала, если бы они были, успели бы прийти
      await expect(page.getByText(SEED_PAIR_WOD)).toHaveCount(0);
      await expect(page.getByText(`${NAME.nurlan} + ${NAME.ermek}`)).toHaveCount(0);
    }
  });

  test('AC-22: запись, кандидаты, отвязка и удаление парного результата зала — wod_not_found / forbidden', async () => {
    const wod = await wodId(SEED_PAIR_WOD);
    const before = await resultsOf(wod);
    const log = await rpc(ROLE, 'log_result', { p_wod: wod, p_scale: 'RX', p_score: 5000, p_partner: await idOf('nurlan') });
    expect(JSON.stringify(log.body)).toContain('wod_not_found');
    const cand = await rpc(ROLE, 'pair_candidates', { p_wod: wod });
    expect(JSON.stringify(cand.body)).toContain('wod_not_found');

    const [mate] = await sql<{ id: string }>(`select id from results where wod_id = $1 and user_id = $2`, [wod, await idOf('ermek')]);
    const [logger] = await sql<{ id: string }>(`select id from results where wod_id = $1 and user_id = $2`, [wod, await idOf('nurlan')]);
    for (const [fn, id] of [['unlink_pair_result', mate.id], ['delete_result', mate.id], ['delete_result', logger.id]]) {
      const r = await rpc(ROLE, fn, { p_result: id });
      expect(JSON.stringify(r.body), fn).toContain('forbidden');
    }
    expect(await resultsOf(wod)).toEqual(before);
  });

  test('AC-22: постороннего нельзя выбрать напарником — его нет в списке зала, RPC → invalid_partner', async () => {
    const wod = await wodId(SEED_PAIR_WOD);
    const cand = await rpc('athlete', 'pair_candidates', { p_wod: wod });
    expect(cand.status).toBeLessThan(300);
    const ids = (cand.body as { user_id: string }[]).map((c) => c.user_id);
    expect(ids).toContain(await idOf('nurlan'));
    expect(ids).not.toContain(await idOf(ROLE));
  });
});
