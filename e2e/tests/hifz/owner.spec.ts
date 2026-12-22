// Kazyk · Хифз — владелец: Азамат Владелецов (группа «Стенд Медресе») и Эрмек Ээсиев (владелец платформы без группы).
// Спека specs/hifz.md.
import type { Page } from '@playwright/test';
import { test, expect, loginAs, switchUser, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { GROUP } from '../../stand/people';
import { READS_SEEDED } from '../../stand/seed';

const ROLE = 'owner' as const;
const member = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
/** Действия участника — в «⋯» строки (решение 2026-12-22): открыть шторку и вернуть её. */
async function memberMenu(page: Page, name: string) {
  await member(page, name).getByTestId('member-menu').click();
  return page.getByRole('dialog');
}

test.describe(`hifz · ${ROLE}`, () => {
  test('AC-3: владелец без группы — «Создать группу» (2–80 символов) → код, уроки Вс 18:00 / Чт 21:00, 08:00, цель 30, экран «Ученики»', async ({ page, backend }) => {
    await loginAs(page, 'newowner', '/');
    await expect(page).toHaveURL(/\/onboarding$/);
    const name = page.getByRole('textbox', { name: 'Название группы' });
    await expect(name).toBeVisible();
    await expectNoHScroll(page);
    await name.fill('А');
    await expect(page.getByRole('button', { name: 'Создать группу' })).toBeDisabled(); // меньше 2 символов
    await expectRpcError(backend, 'newowner', 'create_group', { p_name: ' А ' }, 'invalid_name');
    await expectRpcError(backend, 'newowner', 'create_group', { p_name: 'x'.repeat(81) }, 'invalid_name');
    expect(await backend.sql(`select 1 from gym_members where user_id = $1`, [PEOPLE.newowner.id])).toHaveLength(0);
    await name.fill('Вечерняя группа');
    await page.getByRole('button', { name: 'Создать группу' }).click();
    await expect(page).toHaveURL(/\/students$/);
    await expect(page.getByText('В группе пока нет учеников. Отправьте ссылку-приглашение с экрана «Группа».')).toBeVisible();
    const [g] = await backend.sql<{ code: string; sun: string; thu: string; m: string; r: number; role: string }>(
      `select g.invite_code code, g.lesson_sun::text sun, g.lesson_thu::text thu, g.morning_at::text m, g.reps_default r, gm.role
         from gyms g join gym_members gm on gm.gym_id = g.id where gm.user_id = $1`,
      [PEOPLE.newowner.id],
    );
    expect(g.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(g).toMatchObject({ sun: '18:00:00', thu: '21:00:00', m: '08:00:00', r: 30, role: 'owner' });
    await page.getByRole('link', { name: 'Группа' }).click();
    await expect(page.getByRole('heading', { name: 'Вечерняя группа' })).toBeVisible();
    await expect(page.getByText(g.code, { exact: true })).toBeVisible();
    await expect(page.getByLabel('Урок в воскресенье')).toHaveValue('18:00');
    await expect(page.getByLabel('Урок в четверг')).toHaveValue('21:00');
    await expect(page.getByLabel('Утреннее напоминание')).toHaveValue('08:00');
    await expect(page.getByRole('spinbutton', { name: 'Повторений на страницу' })).toHaveValue('30');
  });

  test('AC-6: навигация владельца — Ученики, Прогресс, Группа, Я', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await expect(page).toHaveURL(/\/students$/);
    const nav = page.getByRole('navigation').last();
    for (const tab of ['Ученики', 'Прогресс', 'Группа', 'Я']) await expect(nav.getByRole('link', { name: new RegExp(tab) })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Чтение|Заучивание|Ошибки|Мусхаф/ })).toHaveCount(0);
  });

  test('AC-9: владелец — «Сделать устазом» / «Снять роль устаза» и «Убрать из группы» с подтверждением; себя — cannot_change_own_role', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/group');
    await expect(member(page, PEOPLE.owner.name).getByRole('button')).toHaveCount(0);
    let menu = await memberMenu(page, PEOPLE.ustaz.name);
    await expect(menu.getByRole('button', { name: 'Снять роль устаза' })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Убрать из группы' })).toBeVisible();
    await page.keyboard.press('Escape');
    menu = await memberMenu(page, PEOPLE.student.name);
    await expect(menu.getByRole('button', { name: 'Сделать устазом' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expectNoHScroll(page);
    // Назначить и снять устаза
    await (await memberMenu(page, PEOPLE.nopage.name)).getByRole('button', { name: 'Сделать устазом' }).click();
    await expect(member(page, PEOPLE.nopage.name).getByText('Устаз', { exact: true })).toBeVisible();
    expect((await backend.sql<{ role: string }>(`select role from gym_members where user_id = $1`, [PEOPLE.nopage.id]))[0].role).toBe('ustaz');
    await (await memberMenu(page, PEOPLE.nopage.name)).getByRole('button', { name: 'Снять роль устаза' }).click();
    await expect(member(page, PEOPLE.nopage.name).getByText('Ученик', { exact: true })).toBeVisible();
    // Убрать — с подтверждением «Убрать <имя> из группы?»
    await (await memberMenu(page, PEOPLE.nopage.name)).getByRole('button', { name: 'Убрать из группы' }).click();
    await expect(page.getByText(`Убрать ${PEOPLE.nopage.name} из группы?`)).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Убрать из группы' }).click();
    await expect(member(page, PEOPLE.nopage.name)).toHaveCount(0);
    // Себя понизить или убрать нельзя
    await expectRpcError(backend, ROLE, 'set_member_role', { p_gym: seed.g1, p_user: PEOPLE.owner.id, p_role: 'student' }, 'cannot_change_own_role');
    await expectRpcError(backend, ROLE, 'remove_member', { p_gym: seed.g1, p_user: PEOPLE.owner.id }, 'cannot_change_own_role');
  });

  test('AC-45: удалённый из группы теряет доступ, данные сохраняются; по коду возвращается — всё снова видно', async ({ page, backend, seed }) => {
    const st = PEOPLE.student;
    await rpc(backend, ROLE, 'remove_member', { p_gym: seed.g1, p_user: st.id });
    await loginAs(page, 'student', '/');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expectRpcError(backend, 'student', 'student_week', {}, 'forbidden');
    await expectRpcError(backend, ROLE, 'student_week', { p_user: st.id }, 'forbidden');
    expect((await backend.sql<{ n: number }>(`select count(*)::int n from readings where user_id = $1`, [st.id]))[0].n).toBe(READS_SEEDED);
    // Вернулся по коду
    await page.getByRole('textbox', { name: 'Код группы' }).fill(GROUP.code);
    await page.getByRole('button', { name: 'Вступить' }).click();
    await expect(page.getByRole('button', { name: /^Прочитал страницу: \+1/ })).toBeVisible();
    const w = (await rpc(backend, ROLE, 'student_week', { p_user: st.id })).data as { parts: { A: { count: number }; B: { count: number } } };
    expect(w.parts.A.count + w.parts.B.count).toBe(READS_SEEDED);
    await switchUser(page, ROLE, '/students');
    await expect(page.getByTestId('student-row').filter({ hasText: st.name })).toContainText('Ошибки: 2');
  });

  test('AC-12: у владельца в своей группе — права устаза (карточка, своя страница ученика, страница группы)', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/students');
    await page.getByRole('button', { name: 'Изменить для всех' }).click();
    await page.getByLabel('Номер страницы (1–604)').fill('150');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Назначено: A — 150 · B — 151')).toBeVisible();
    const [g] = await backend.sql<{ page_a: number }>(`select page_a from group_week_pages where gym_id = $1 and week_start = $2`, [seed.g1, seed.week]);
    expect(g.page_a).toBe(150);
    await page.goto(`/students/${PEOPLE.student.id}`);
    await page.getByRole('button', { name: 'Своя страница', exact: true }).click();
    await page.getByLabel('Номер страницы (1–604)').fill('200');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Назначено: A — 200 · B — 201')).toBeVisible();
    const [w] = await backend.sql<{ page_a: number }>(`select page_a from week_pages where user_id = $1 and week_start = $2`, [PEOPLE.student.id, seed.week]);
    expect(w.page_a).toBe(200);
  });

  test('AC-11: у группы нет страницы — большой призыв «Назначить страницу для группы», у учеников «Страница не назначена»', async ({ page, backend, seed }) => {
    await loginAs(page, 'owner2', '/students');
    const block = page.getByTestId('group-page');
    await expect(block.getByRole('button', { name: 'Назначить страницу для группы' })).toBeVisible();
    const st2 = page.getByTestId('student-row').filter({ hasText: PEOPLE.student2.name });
    await expect(st2).toContainText('Страница не назначена');
    await expect(st2.getByRole('button', { name: 'Назначить', exact: true })).toHaveCount(0);
    await expectNoHScroll(page);
    await block.getByRole('button', { name: 'Назначить страницу для группы' }).click();
    await page.getByLabel('Номер страницы (1–604)').fill('604');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Назначено: A — 604 · B — 1')).toBeVisible();
    await expect(block).toContainText('A — 604 · B — 1');
    await expect(st2).toContainText('Стр. 604 · 1');
    const [g] = await backend.sql<{ page_a: number; page_b: number }>(`select page_a, page_b from group_week_pages where gym_id = $1`, [seed.g2]);
    expect(g).toEqual({ page_a: 604, page_b: 1 });
  });

  test('AC-20: владелец не видит чужую группу — forbidden', async ({ backend, seed }) => {
    await expectRpcError(backend, ROLE, 'group_students', { p_gym: seed.g2 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'student_week', { p_user: PEOPLE.student2.id }, 'forbidden');
    await expectRpcError(backend, ROLE, 'update_group_settings', { p_gym: seed.g2, p_lesson_sun: '18:00', p_lesson_thu: '21:00', p_morning_at: '08:00', p_reps: 30 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'set_member_role', { p_gym: seed.g2, p_user: PEOPLE.student2.id, p_role: 'ustaz' }, 'forbidden');
    await expectRpcError(backend, ROLE, 'set_group_page', { p_gym: seed.g2, p_page: 5 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_page', { p_gym: seed.g2 }, 'forbidden');
  });

  test('AC-36: «Ещё» владельца — язык, тема, вид, «Как пользоваться», «Выйти»; «Выйти» ведёт на вход', async ({ page }) => {
    await loginAs(page, ROLE, '/more');
    for (const t of ['Как пользоваться', 'Русский', 'Кыргызча', 'Бумага', 'Ночь', 'Как в системе', 'Вид и размер шрифта'])
      await expect(page.getByText(t, { exact: true }).first(), t).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Напоминания' })).toHaveCount(0);
    await expect(page.getByText('Загрузить данные из старого приложения')).toHaveCount(0);
    await page.getByRole('button', { name: 'Выйти' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('AC-47: старые адреса TopTeam уводят на «Ученики»', async ({ page }) => {
    await loginAs(page, ROLE, '/students');
    for (const path of ['/feed', '/leaderboard', '/profile', '/athlete/1', '/stats', '/wod/new']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/students$/);
    }
  });

  test('390px: экраны владельца без горизонтального скролла', async ({ page }) => {
    await loginAs(page, ROLE, '/students');
    for (const path of ['/students', `/students/${PEOPLE.student.id}`, '/group', '/mushaf', '/more']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expectNoHScroll(page);
    }
  });
});
