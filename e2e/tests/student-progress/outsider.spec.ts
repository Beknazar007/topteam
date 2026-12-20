// student-progress — посторонний, ученик и устаз другой группы, удалённый из группы и аноним: ни прогресса, ни плана.
// Спека specs/student-progress.md (AC-17, AC-36, AC-41, AC-42).
import { test, expect, loginAs, rpc, expectRpcError, PEOPLE } from '../../fixtures/app';
import { addDays, clock, createPlan } from './data';

const ROLE = 'outsider' as const;
const STU = PEOPLE.student.id;
const NOBODY = '00000000-0000-4000-8000-0000000000ff';

test.describe(`student-progress · ${ROLE}`, () => {
  test('AC-17: без группы /progress/:id и /plan ведут на онбординг', async ({ page }) => {
    await loginAs(page, ROLE, `/progress/${STU}`);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByTestId('sprog-tiles')).toHaveCount(0);
    await page.goto('/plan');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByTestId('plan-weeks')).toHaveCount(0);
  });

  test('AC-17: без входа /progress/:id и /plan → /login', async ({ page }) => {
    await page.goto(`/progress/${STU}`);
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/plan');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('AC-17: student_progress — forbidden постороннему, ученику и владельцу другой группы, несуществующему; аноним — нет прав', async ({ backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    const args = (u: string) => ({ p_user: u, p_from: addDays(today, -6), p_to: today });
    for (const r of ['outsider', 'student2', 'owner2', 'newbie'] as const) await expectRpcError(backend, r, 'student_progress', args(STU), 'forbidden');
    await expectRpcError(backend, 'student', 'student_progress', args(PEOPLE.student2.id), 'forbidden');
    await expectRpcError(backend, 'student', 'student_progress', args(NOBODY), 'forbidden');
    const anon = await rpc(backend, null, 'student_progress', args(STU));
    expect(anon.data).toBeNull();
    expect(anon.error).toMatch(/permission denied/);
  });

  test('AC-17, AC-36: удалённый из группы — forbidden на прогресс и план; сообщений о плане не получает; его прогресс больше не открыть', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1);
    await loginAs(page, 'nopage', `/progress/${STU}`);
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    expect((await rpc(backend, 'owner', 'remove_member', { p_gym: seed.g1, p_user: PEOPLE.nopage.id })).error).toBeNull();
    await expectRpcError(backend, 'nopage', 'student_progress', { p_user: STU, p_from: addDays(today, -6), p_to: today }, 'forbidden');
    await expectRpcError(backend, 'nopage', 'group_plan', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, 'student', 'student_progress', { p_user: PEOPLE.nopage.id, p_from: addDays(today, -6), p_to: today }, 'forbidden');
    // Ежедневное напоминание о плане — только оставшимся ученикам
    await backend.sql(`select hifz_plan_reminders((bishkek_today() + time '13:05') at time zone 'Asia/Bishkek')`);
    const got = await backend.sql<{ user_id: string }>(`select user_id from notifications where kind = 'hifz_plan_day'`);
    expect(got.map((r) => r.user_id)).toEqual([STU]);
    await page.reload();
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  test('AC-41, AC-42: все RPC плана — forbidden постороннему; несуществующая и чужая группа — одинаковый ответ; аноним — нет прав', async ({ backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1);
    const calls: [string, (g: string) => Record<string, unknown>][] = [
      ['group_plan', (g) => ({ p_gym: g })],
      ['group_plan_preview', (g) => ({ p_gym: g, p_start: c.week, p_page: null, p_due: null })],
      ['create_group_plan', (g) => ({ p_gym: g, p_title: 'До Орозо', p_due: null, p_start: c.week, p_page: 5, p_remind: '13:00' })],
      ['update_group_plan', (g) => ({ p_gym: g, p_title: 'Чужой', p_due: null, p_remind: '13:00' })],
      ['delete_group_plan', (g) => ({ p_gym: g })],
      ['set_plan_week', (g) => ({ p_gym: g, p_week: addDays(c.week, 14), p_mode: 'repeat', p_page: null })],
    ];
    for (const [fn, args] of calls) {
      await expectRpcError(backend, ROLE, fn, args(seed.g1), 'forbidden');
      await expectRpcError(backend, ROLE, fn, args(NOBODY), 'forbidden');
      await expectRpcError(backend, 'student2', fn, args(seed.g1), 'forbidden');
      const anon = await rpc(backend, null, fn, args(seed.g1));
      expect(anon.error, `${fn} от анонима`).toMatch(/permission denied/);
    }
    // У устаза группы 1 несуществующая группа — тоже forbidden, как чужая
    await expectRpcError(backend, 'ustaz', 'group_plan', { p_gym: NOBODY }, 'forbidden');
    await expectRpcError(backend, 'ustaz', 'group_plan', { p_gym: seed.g2 }, 'forbidden');
    // План не изменился
    const [pl] = await backend.sql<{ title: string; deleted_at: string | null }>(`select title, deleted_at from group_plans`);
    expect(pl).toEqual({ title: 'До Орозо', deleted_at: null });
  });

  test('AC-41: прямой select таблиц плана — только участникам группы; запись — только через RPC', async ({ backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1);
    expect((await rpc(backend, 'ustaz', 'set_plan_week', { p_gym: seed.g1, p_week: addDays(c.week, 14), p_mode: 'repeat', p_page: null })).error).toBeNull();
    const q = () => new URLSearchParams({ select: '*' });
    for (const table of ['group_plans', 'group_week_overrides']) {
      expect(await backend.select({ uid: PEOPLE.student.id }, table, q()), `${table} участнику`).toHaveLength(1);
      for (const r of ['outsider', 'student2', 'owner2'] as const) {
        const rows = await backend.select({ uid: PEOPLE[r].id }, table, q()).catch(() => []);
        expect(rows, `${table} — ${r}`).toHaveLength(0);
      }
    }
    // Запись напрямую закрыта даже устазу группы
    const upd = await backend.update({ uid: PEOPLE.ustaz.id }, 'group_plans', new URLSearchParams({ gym_id: `eq.${seed.g1}` }), { title: 'Взлом' })
      .then((r) => `обновлено строк: ${r.length}`, (e: Error) => `ошибка: ${e.message}`);
    expect(upd).toMatch(/ошибка|обновлено строк: 0/);
    const ins = await backend.insert({ uid: PEOPLE.ustaz.id }, 'group_week_overrides', { gym_id: seed.g1, week_start: addDays(c.week, 21), kind: 'repeat' })
      .then(() => 'вставлено', (e: Error) => `ошибка: ${e.message}`);
    expect(ins).toMatch(/^ошибка/);
    const [pl] = await backend.sql<{ title: string }>(`select title from group_plans`);
    expect(pl.title).toBe('До Орозо');
    expect(await backend.sql(`select 1 from group_week_overrides`)).toHaveLength(1);
  });
});

test.describe(`student-progress · ${ROLE} · недели`, () => {
  test('AC-53: group_progress_week — forbidden постороннему, ученику и владельцу другой группы, удалённому; аноним — нет прав', async ({ backend, seed }) => {
    for (const r of ['outsider', 'student2', 'owner2', 'newbie'] as const) await expectRpcError(backend, r, 'group_progress_week', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_progress_week', { p_gym: NOBODY }, 'forbidden');
    const anon = await rpc(backend, null, 'group_progress_week', { p_gym: seed.g1 });
    expect(anon.error).toMatch(/permission denied/);
    expect((await rpc(backend, 'owner', 'remove_member', { p_gym: seed.g1, p_user: PEOPLE.nopage.id })).error).toBeNull();
    await expectRpcError(backend, 'nopage', 'group_progress_week', { p_gym: seed.g1 }, 'forbidden');
    // Оставшиеся участники удалённого больше не видят
    const r = (await rpc(backend, 'student', 'group_progress_week', { p_gym: seed.g1 })).data as { students: { name: string }[] };
    expect(r.students.map((s) => s.name)).toEqual([PEOPLE.student.name]);
  });
});
