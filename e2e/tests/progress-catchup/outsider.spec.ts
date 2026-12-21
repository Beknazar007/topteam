// progress-catchup — посторонний (Гость Сбоку), ученик и владелец другой группы, аноним. Спека specs/progress-catchup.md:
// ни дочитывания, ни чужих недель (AC-15, «Что НЕ видит и НЕ делает каждая роль»).
import { test, expect, loginAs, rpc, expectRpcError, PEOPLE } from '../../fixtures/app';
import { partReads, seedPast, syncOp } from './data';

const ROLE = 'outsider' as const;

test.describe(`progress-catchup · ${ROLE}`, () => {
  test('AC-15: без группы ссылка «Дочитать» /?week=&part= и /progress ведут на онбординг', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByTestId('past-banner')).toHaveCount(0);
    await page.goto('/progress');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByTestId('week-row')).toHaveCount(0);
  });

  test('AC-15: без входа ссылка «Дочитать» → /login', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await page.goto(`/?week=${w.w1}&part=A`);
    await expect(page).toHaveURL(/\/login$/);
  });

  test('AC-15: посторонний, владелец другой группы — forbidden на запись и недели «Чтения»; аноним — нет прав', async ({ backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    for (const r of [ROLE, 'owner2', 'newbie'] as const) {
      expect(await syncOp(backend, r, 'add', w.w1, 'A'), `sync_reps от ${r}`).toBe('forbidden');
      await expectRpcError(backend, r, 'student_reading_weeks', {}, 'forbidden');
      await expectRpcError(backend, r, 'student_week_at', { p_week: w.w1 }, 'forbidden');
      await expectRpcError(backend, r, 'group_progress_week', { p_gym: seed.g1, p_week: w.w1 }, 'forbidden');
    }
    // Ученик другой группы пишет только в свою группу: прошлой недели группы 1 у него нет
    expect(await syncOp(backend, 'student2', 'add', w.w1, 'A')).toBe('no_page');
    await expectRpcError(backend, 'student2', 'student_week_at', { p_week: w.w1 }, 'no_page');
    await expectRpcError(backend, 'student2', 'group_progress_week', { p_gym: seed.g1, p_week: w.w1 }, 'forbidden');
    const anon = await rpc(backend, null, 'sync_reps', { p_ops: [] });
    expect(anon.data).toBeNull();
    expect(anon.error).toMatch(/permission denied/);
    // У Бакыта ничего не изменилось
    expect((await partReads(backend, 'student', w.w1, 'A')).n).toBe(22);
    expect(PEOPLE.student2.id).not.toBe(PEOPLE.student.id);
  });
});
