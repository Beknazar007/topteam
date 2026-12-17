// group-progress — посторонний, ученик и устаз чужой группы, удалённый из группы и аноним (GP-20…GP-23).
// Спека specs/group-progress.md.
import { test, expect, loginAs, rpc, expectRpcError, PEOPLE } from '../../fixtures/app';

const ROLE = 'outsider' as const;

test.describe(`group-progress · ${ROLE}`, () => {
  test('GP-23: без группы /progress ведёт на онбординг; RPC — forbidden', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByText('Прогресс группы')).toHaveCount(0);
    await expectRpcError(backend, ROLE, 'group_progress', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_progress', { p_gym: seed.g1, p_week: seed.week, p_part: seed.part }, 'forbidden');
  });

  test('GP-23: без входа /progress → /login', async ({ page }) => {
    await page.goto('/progress');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('GP-20, GP-22: ученик и владелец чужой группы — forbidden; аноним — нет прав', async ({ backend, seed }) => {
    await expectRpcError(backend, 'student2', 'group_progress', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, 'owner2', 'group_progress', { p_gym: seed.g1 }, 'forbidden');
    const anon = await rpc(backend, null, 'group_progress', { p_gym: seed.g1 });
    expect(anon.data).toBeNull();
    expect(anon.error).toMatch(/permission denied/);
    // Посторонним отказ ничего не записал (метрика охвата)
    expect(await backend.sql(`select 1 from progress_views where user_id = any($1)`, [[PEOPLE.outsider.id, PEOPLE.student2.id, PEOPLE.owner2.id]])).toHaveLength(0);
    // Таблица метрики напрямую закрыта
    const r = await backend.select({ uid: PEOPLE.student.id }, 'progress_views', new URLSearchParams()).catch((e: Error) => e);
    expect(r instanceof Error).toBe(true);
  });

  test('GP-23: удалённый из группы — forbidden; открытый экран показывает «Не удалось загрузить», после перезагрузки — онбординг', async ({ page, backend, seed }) => {
    await loginAs(page, 'nopage', '/week');
    await expect(page.getByTestId('progress-card')).toBeVisible();
    await rpc(backend, 'owner', 'remove_member', { p_gym: seed.g1, p_user: PEOPLE.nopage.id });
    await expectRpcError(backend, 'nopage', 'group_progress', { p_gym: seed.g1 }, 'forbidden');
    await page.getByTestId('progress-card').click();
    await expect(page.getByTestId('progress-fail')).toContainText('Не удалось загрузить', { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Повторить' })).toBeVisible();
    await expect(page.getByTestId('progress-row')).toHaveCount(0);
    await page.reload();
    await expect(page).toHaveURL(/\/onboarding$/);
    // Оставшиеся участники его больше не видят
    const p = (await rpc(backend, 'student', 'group_progress', { p_gym: seed.g1 })).data as { students: { name: string }[] };
    expect(p.students.map((s) => s.name)).toEqual([PEOPLE.student.name]);
  });
});
