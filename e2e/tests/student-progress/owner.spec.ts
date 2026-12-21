// student-progress — владелец группы (Азамат Владелецов): всё, что устаз, в своей группе. Спека specs/student-progress.md.
import { test, expect, loginAs, rpc, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { NP, addDays, clock, createPlan, ddmm, goToWeek, openWeeks, planOf, rowOf, seedStatusWeek, sprogOf } from './data';

const ROLE = 'owner' as const;
const PEER = PEOPLE.nopage.id;

test.describe(`student-progress · ${ROLE}`, () => {
  test('AC-2, AC-2a: строка ученика → /progress/<id> с «Карточкой ученика»; переключатель порядка есть', async ({ page }) => {
    await loginAs(page, ROLE, '/progress');
    // Одна кнопка порядка с текущим порядком (progress-catchup AC-2)
    await expect(page.getByTestId('progress-order')).toHaveText('↑ Меньше всех');
    await rowOf(page, NP).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEER}$`));
    await expect(page.getByTestId('sprog-title')).toHaveText(`Прогресс · ${NP}`);
    await page.getByTestId('sprog-card').click();
    await expect(page).toHaveURL(new RegExp(`/students/${PEER}$`));
  });

  test('AC-3, AC-16: «Прогресс за период» в карточке ученика; владелец видит «Задания за период»', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    const s = await sprogOf(backend, ROLE, PEOPLE.student.id, addDays(today, -6), today);
    expect(s.full).toBe(true);
    expect(s.tasks).toBeTruthy();
    await loginAs(page, ROLE, `/students/${PEOPLE.student.id}`);
    const btn = page.getByTestId('card-progress');
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await btn.click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEOPLE.student.id}$`));
    await expect(page.getByTestId('sprog-tasks')).toBeVisible();
    await expectNoHScroll(page);
  });

  test('AC-18, AC-19, AC-24: владелец создаёт план с датой в шторке; на /plan — «Изменить план» и «Удалить план»', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    const due = addDays(c.today, 90);
    await loginAs(page, ROLE, '/students');
    await page.getByTestId('plan-button').click();
    await page.getByTestId('plan-title').fill('К Орозо 2027');
    await page.getByTestId('plan-sheet').getByRole('switch', { name: 'Дата пока неизвестна' }).click();
    await page.getByTestId('plan-due').fill(due);
    await expect(page.getByTestId('plan-preview')).toHaveText(new RegExp(`^К ${ddmm(due).replace('.', '\\.')}: \\d+ недель, \\d+ страниц · стр\\. 64 → стр\\. \\d+$`));
    await page.getByTestId('plan-save').click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.getByRole('heading', { name: 'К Орозо 2027' })).toBeVisible();
    await expect(page.getByTestId('plan-edit')).toBeVisible();
    await expect(page.getByTestId('plan-delete')).toBeVisible();
    // Недели можно править: будущие — кнопки
    await expect(page.getByTestId('plan-weeks').getByRole('button').first()).toBeVisible();
    const pl = await planOf(backend, ROLE, seed.g1);
    expect(pl.staff).toBe(true);
    expect(pl.plan).toMatchObject({ title: 'К Орозо 2027', due_date: due });
    await expectNoHScroll(page);
  });

  test('AC-26, AC-36: владелец правит будущую неделю; сообщений о плане ему не приходит', async ({ backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1, { role: ROLE });
    const r = await rpc(backend, ROLE, 'set_plan_week', { p_gym: seed.g1, p_week: addDays(c.week, 7), p_mode: 'page', p_page: 300 });
    expect(r.error).toBeNull();
    const st = (await planOf(backend, ROLE, seed.g1)).state!;
    const w1 = st.weeks.find((w) => w.week_start === addDays(c.week, 7))!;
    expect([w1.page_a, w1.override]).toEqual([300, 'page']);
    const to = await backend.sql<{ user_id: string }>(`select distinct user_id from notifications where kind like 'hifz_plan%'`);
    expect(to.map((x) => x.user_id)).not.toContain(PEOPLE.owner.id);
    expect(to.map((x) => x.user_id)).not.toContain(PEOPLE.ustaz.id);
  });
});

test.describe(`student-progress · ${ROLE} · недели`, () => {
  test('AC-45, AC-46: владелец переключает «Недели» и видит статусы прошлой недели', async ({ page, backend, seed }) => {
    const w = await seedStatusWeek(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await goToWeek(page, w.week);
    await expect(page.getByTestId('week-row')).toHaveCount(2);
    await expect(page.getByTestId('week-row').filter({ hasText: NP }).getByTestId('week-cell-A')).toHaveAttribute('data-status', 'missed');
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Вовремя 1 · ⏱ Позже 1 · ✗ Не дошли 2');
    await expectNoHScroll(page);
  });
});
