// Kazyk · Хифз — устаз группы «Стенд Медресе» (Айгерим Устазова). Спека specs/hifz.md.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, loginAs, switchUser, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { GROUP } from '../../stand/people';
import { PAGE_A, READS_SEEDED, WORDS } from '../../stand/seed';
import type { Backend } from '../../stand/backend';
import { colorsOf, cssColor, lum, rgb, whiteOrLight } from '../../fixtures/colors';

const ROLE = 'ustaz' as const;
const ST = PEOPLE.student;
const card = `/students/${ST.id}`;
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name, exact: true }) });
const member = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
/** Действия участника — в «⋯» строки (решение 2026-12-22): открыть шторку и вернуть её. */
async function memberMenu(page: Page, name: string) {
  await member(page, name).getByTestId('member-menu').click();
  return page.getByRole('dialog');
}
const weekRow = async (b: Backend, week: string) =>
  (await b.sql<{ page_a: number; page_b: number; reps: number }>(`select page_a, page_b, reps from week_pages where user_id = $1 and week_start = $2`, [ST.id, week]))[0];
// Следующая неделя не хранится заранее: ensure_week выводит её от страницы группы (+2) — как увидит ученик в воскресенье
const nextWeek = async (b: Backend, g: string, week: string) =>
  (await b.sql<{ page_a: number; page_b: number }>(`select page_a, page_b from ensure_week($1, $2, $3)`, [g, ST.id, addDays(week, 7)]))[0];
const groupWeek = async (b: Backend, g: string, week: string) =>
  (await b.sql<{ page_a: number; page_b: number }>(`select page_a, page_b from group_week_pages where gym_id = $1 and week_start = $2`, [g, week]))[0];
const studentReads = async (b: Backend) =>
  (await b.sql<{ n: number }>(`select count(*)::int n from readings where user_id = $1 and kind = 'page' and undone_at is null`, [ST.id]))[0].n;

test.describe(`hifz · ${ROLE}`, () => {
  test('AC-6: навигация устаза — Ученики, Прогресс, Группа, Ещё; главный экран — «Ученики»', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await expect(page).toHaveURL(/\/students$/);
    const nav = page.getByRole('navigation').last();
    for (const tab of ['Ученики', 'Прогресс', 'Группа', 'Я']) await expect(nav.getByRole('link', { name: new RegExp(tab) })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Чтение|Заучивание|Ошибки/ })).toHaveCount(0);
    // Экраны ученика уводят на «Ученики»
    for (const path of ['/week', '/hifz', '/errors']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/students$/);
    }
  });

  test('AC-7: «Группа» — название, код, ссылка, «Скопировать ссылку», «Поделиться», уроки, напоминание, цель; сохраняется', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/group');
    await expect(page.getByRole('heading', { name: GROUP.name })).toBeVisible();
    await expect(page.getByText(GROUP.code, { exact: true })).toBeVisible();
    // Ссылка, «Поделиться» и QR — иконками; сама ссылка и QR — в шторке «QR-код» (решение 2026-12-22)
    await expect(page.getByRole('button', { name: 'Скопировать ссылку' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Поделиться' })).toBeVisible();
    await page.getByRole('button', { name: 'QR-код' }).click();
    await expect(page.getByRole('dialog').getByText(new RegExp(`https://t\\.me/\\w+\\?startapp=${GROUP.code}`))).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Урок в воскресенье')).toHaveValue('18:00');
    await expect(page.getByLabel('Урок в четверг')).toHaveValue('21:00');
    await expect(page.getByLabel('Утреннее напоминание')).toHaveValue('08:00');
    const reps = page.getByRole('spinbutton', { name: 'Повторений на страницу' });
    await expect(reps).toHaveValue('30');
    await expectNoHScroll(page);
    await page.getByLabel('Урок в воскресенье').fill('17:30');
    await page.getByLabel('Утреннее напоминание').fill('07:15');
    await page.getByRole('button', { name: 'Повторений на страницу: Больше' }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Сохранено')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Урок в воскресенье')).toHaveValue('17:30');
    await expect(page.getByLabel('Утреннее напоминание')).toHaveValue('07:15');
    await expect(page.getByRole('spinbutton', { name: 'Повторений на страницу' })).toHaveValue('31');
    const [g] = await backend.sql<{ s: string; m: string; r: number }>(`select lesson_sun::text s, morning_at::text m, reps_default r from gyms where id = $1`, [seed.g1]);
    expect(g).toEqual({ s: '17:30:00', m: '07:15:00', r: 31 });
  });

  test('AC-8: смена времени урока пересчитывает границы частей и цель, прочтения не теряются', async ({ page, backend }) => {
    const before = (await rpc(backend, 'student', 'student_week', {})).data as { parts: { A: { to: number; count: number }; B: { count: number } }; reps: number };
    await loginAs(page, ROLE, '/group');
    await page.getByLabel('Урок в четверг').fill('22:30');
    await page.getByRole('button', { name: 'Повторений на страницу: Больше' }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Сохранено')).toBeVisible();
    const after = (await rpc(backend, 'student', 'student_week', {})).data as typeof before;
    expect(after.parts.A.to - before.parts.A.to).toBe(90 * 60_000); // Чт 21:00 → 22:30
    expect(after.reps).toBe(31);
    expect(after.parts.A.count + after.parts.B.count).toBe(before.parts.A.count + before.parts.B.count);
    expect(await studentReads(backend)).toBe(READS_SEEDED);
  });

  test('AC-9: устаз видит только «Убрать из группы» и только у учеников; смена роли — forbidden', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/group');
    await expect(member(page, PEOPLE.owner.name).getByRole('button')).toHaveCount(0);
    await expect(member(page, PEOPLE.ustaz.name).getByRole('button')).toHaveCount(0);
    const menu = await memberMenu(page, ST.name);
    await expect(menu.getByRole('button', { name: 'Убрать из группы' })).toBeVisible();
    await expect(menu.getByRole('button', { name: /Сделать устазом|Снять роль устаза/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expectRpcError(backend, ROLE, 'set_member_role', { p_gym: seed.g1, p_user: ST.id, p_role: 'ustaz' }, 'forbidden');
    await expectRpcError(backend, ROLE, 'remove_member', { p_gym: seed.g1, p_user: PEOPLE.owner.id }, 'forbidden');
    await expectRpcError(backend, ROLE, 'remove_member', { p_gym: seed.g1, p_user: PEOPLE.ustaz.id }, 'cannot_change_own_role');
    // Убрать ученика — с подтверждением
    await (await memberMenu(page, PEOPLE.nopage.name)).getByRole('button', { name: 'Убрать из группы' }).click();
    await expect(page.getByText(`Убрать ${PEOPLE.nopage.name} из группы?`)).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Убрать из группы' }).click(); // кнопка в шторке подтверждения
    await expect(member(page, PEOPLE.nopage.name)).toHaveCount(0);
    expect(await backend.sql(`select 1 from gym_members where user_id = $1`, [PEOPLE.nopage.id])).toHaveLength(0);
  });

  test('AC-10: «Ученики» — строка ≥ 64px: имя, «Стр. A · B», часть n/цель, «Сегодня», чип, ошибки, «К сдаче»; сортировка', async ({ page, backend, seed }) => {
    await rpc(backend, 'student', 'set_goal_ready', { p_id: seed.goalOwn, p_ready: true });
    await loginAs(page, ROLE, '/students');
    const r = row(page, ST.name);
    await expect(r).toContainText(`Стр. ${PAGE_A} · ${PAGE_A + 1}`);
    await expect(r).toContainText(`${seed.part} ${READS_SEEDED}/30`);
    await expect(r).toContainText(/Сегодня \d+\/\d+|✓ Готово|Готово/);
    // Чип темпа зависит от дня части: «по плану» — только если норма на сегодня набрана (Сегодня n/норма)
    const m = (await r.textContent())!.match(/Сегодня (\d+)\/(\d+)/);
    if (m && Number(m[1]) < Number(m[2])) await expect(r).not.toContainText('по плану');
    else await expect(r).toContainText(/по плану|последний день|срок прошёл|Готово/);
    await expect(r).toContainText('Ошибки: 2');
    await expect(r).toContainText('К сдаче: 1');
    const box = await r.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(64);
    // Порядок — одна кнопка в шапке «⇅ Отстают / По имени» (решение 2026-12-22)
    const sort = page.getByTestId('students-sort');
    await expect(sort).toHaveText('⇅ Отстают');
    await expect(sort).toHaveAccessibleName(/^Отстают первыми/);
    await sort.click();
    await expect(sort).toHaveText('⇅ По имени');
    const names = await page.getByTestId('student-row').locator('b').first().allTextContents();
    expect(names[0]).toBe(ST.name); // «Бакыт» раньше «Нурлан»
    await expect(page.getByTestId('student-row').first()).toContainText(ST.name);
    await expectNoHScroll(page);
  });

  test('AC-11: страница группы сверху «Учеников»; «Изменить для всех» — сразу у всех учеников, прочтения на месте', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/students');
    const block = page.getByTestId('group-page');
    await expect(block).toContainText('Страница группы на эту неделю');
    await expect(block).toContainText(`A — ${PAGE_A} · B — ${PAGE_A + 1}`);
    // У всех учеников — страница группы, кнопки «Назначить» в строках нет
    for (const n of [ST.name, PEOPLE.nopage.name]) await expect(row(page, n)).toContainText(`Стр. ${PAGE_A} · ${PAGE_A + 1}`);
    await expect(page.getByText('Страница не назначена')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Назначить', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Изменить для всех' }).click(); // ✎ в шапке (решение 2026-12-22)
    await expect(page.getByTestId('group-sheet')).toContainText('Страница группы');
    await page.getByLabel('Номер страницы (1–604)').fill('10');
    await expect(page.getByTestId('group-sheet')).toContainText('A — 10');
    await expectNoHScroll(page);
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Назначено: A — 10 · B — 11')).toBeVisible();
    await expect(block).toContainText('A — 10 · B — 11');
    for (const n of [ST.name, PEOPLE.nopage.name]) await expect(row(page, n)).toContainText('Стр. 10 · 11');
    expect(await groupWeek(backend, seed.g1, seed.week)).toEqual({ page_a: 10, page_b: 11 });
    expect(await studentReads(backend)).toBe(READS_SEEDED);
    // Ученик сразу видит новую страницу, следующая неделя — +2 от группы
    await switchUser(page, 'nopage', '/');
    await expect(page.getByText(`Стр. ${seed.part === 'A' ? 10 : 11}`).first()).toBeVisible(); // текущая часть зависит от дня
    expect(await nextWeek(backend, seed.g1, seed.week)).toEqual({ page_a: 12, page_b: 13 });
    // Страница группы — только устазу и владельцу этой группы
    await expectRpcError(backend, ROLE, 'set_group_page', { p_gym: seed.g2, p_page: 5 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_page', { p_gym: seed.g2 }, 'forbidden');
    for (const p of [0, 605]) await expectRpcError(backend, ROLE, 'set_group_page', { p_gym: seed.g1, p_page: p }, 'invalid_page');
  });

  test('AC-11: вступивший позже сразу на странице группы', async ({ page, backend }) => {
    await rpc(backend, 'newbie', 'join_group', { p_code: GROUP.code });
    await loginAs(page, ROLE, '/students');
    await expect(row(page, PEOPLE.newbie.name)).toContainText(`Стр. ${PAGE_A} · ${PAGE_A + 1}`);
    await switchUser(page, 'newbie', '/');
    await expect(page.getByRole('button', { name: /^Прочитал страницу: \+1/ })).toBeVisible();
  });

  test('AC-12: карточка ученика — «Неделя» только для чтения, кнопки, «Сдача», «Заучивание»', async ({ page }) => {
    await loginAs(page, ROLE, '/students');
    await page.getByRole('button', { name: ST.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${card}$`));
    await expect(page.getByRole('heading', { name: ST.name })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Своя страница', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Цель ученика · 30/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ошибки (2)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Сдача$/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Заучивание$/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Неделя$/i })).toBeVisible();
    for (const l of ['Серия дней', 'Всего повторений', 'Недель вовремя', 'Выучено аятов', 'Выучено сур']) await expect(page.getByText(l, { exact: true })).toBeVisible();
    await expectNoHScroll(page);
  });

  test('AC-13: «Своя страница» 604 → A 604, B 1 только у ученика и на эту неделю; «Как у группы» снимает; 0 и 605 — отказ', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, card);
    await page.getByRole('button', { name: 'Своя страница', exact: true }).click();
    await expect(page.getByTestId('assign-sheet')).toContainText(`Сейчас у группы: A — ${PAGE_A} · B — ${PAGE_A + 1}`);
    await page.getByLabel('Номер страницы (1–604)').fill('604');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Назначено: A — 604 · B — 1')).toBeVisible();
    await expect(page.getByTestId('card-own-page')).toContainText('Своя страница на эту неделю');
    expect(await weekRow(backend, seed.week)).toMatchObject({ page_a: 604, page_b: 1 });
    expect(await studentReads(backend)).toBe(READS_SEEDED);
    // Группа и другие ученики — на прежней странице; со следующей недели и этот ученик снова по группе
    expect(await groupWeek(backend, seed.g1, seed.week)).toEqual({ page_a: PAGE_A, page_b: PAGE_A + 1 });
    expect(await nextWeek(backend, seed.g1, seed.week)).toEqual({ page_a: PAGE_A + 2, page_b: PAGE_A + 3 });
    await page.getByRole('link', { name: /Ученики/ }).first().click();
    await expect(row(page, ST.name)).toContainText('Своя страница');
    await expect(row(page, PEOPLE.nopage.name)).toContainText(`Стр. ${PAGE_A} · ${PAGE_A + 1}`);
    await expect(page.getByTestId('group-page')).toContainText('Своя страница у учеников: 1');
    // «Как у группы»
    await page.goto(card);
    await page.getByRole('button', { name: 'Своя страница', exact: true }).click();
    await page.getByTestId('as-group').click();
    await expect(page.getByText(`Как у группы: A — ${PAGE_A} · B — ${PAGE_A + 1}`)).toBeVisible();
    await expect(page.getByTestId('card-own-page')).toHaveCount(0);
    expect(await weekRow(backend, seed.week)).toMatchObject({ page_a: PAGE_A, page_b: PAGE_A + 1 });
    for (const p of [0, 605]) await expectRpcError(backend, ROLE, 'assign_page', { p_gym: seed.g1, p_user: ST.id, p_page: p }, 'invalid_page');
  });

  test('AC-14: мусхаф из карточки — «Сделать частью A этой недели для <имя>» (своя страница)', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `${card}/page/100`);
    await page.getByRole('button', { name: `Сделать частью A этой недели для ${ST.name}` }).click();
    await expect(page.getByText('Назначено: A — 100 · B — 101').first()).toBeVisible();
    expect(await weekRow(backend, seed.week)).toMatchObject({ page_a: 100, page_b: 101 });
    expect(await groupWeek(backend, seed.g1, seed.week)).toEqual({ page_a: PAGE_A, page_b: PAGE_A + 1 });
    await expectNoHScroll(page);
  });

  test('AC-14: мусхаф из «Изменить для всех» — «Сделать частью A этой недели для всей группы»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/students');
    await page.getByRole('button', { name: 'Изменить для всех' }).click();
    await page.getByLabel('Номер страницы (1–604)').fill('120');
    await page.getByRole('link', { name: 'Выбрать в мусхафе' }).click();
    await expect(page).toHaveURL(/\/students\/group\/page\/120$/);
    await page.getByRole('button', { name: 'Сделать частью A этой недели для всей группы' }).click();
    await expect(page.getByText('Назначено: A — 120 · B — 121').first()).toBeVisible();
    expect(await groupWeek(backend, seed.g1, seed.week)).toEqual({ page_a: 120, page_b: 121 });
    expect(await weekRow(backend, seed.week)).toMatchObject({ page_a: 120, page_b: 121 });
    await expectNoHScroll(page);
    await page.getByRole('link', { name: /Ученики/ }).first().click();
    await expect(page.getByTestId('group-page')).toContainText('A — 120 · B — 121');
  });

  test('AC-15: «Цель ученика» — степпер и «Как у группы»; действует с текущей недели', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, card);
    await page.getByRole('button', { name: /Цель ученика · 30/ }).click();
    const asGroup = page.getByRole('switch', { name: 'Как у группы' });
    await expect(asGroup).toHaveAttribute('aria-checked', 'true');
    await asGroup.click();
    await page.getByRole('button', { name: 'Цель ученика: Больше' }).click();
    await page.getByRole('button', { name: 'Цель ученика: Больше' }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Цель: 32')).toBeVisible();
    await expect(page.getByRole('button', { name: /Цель ученика · 32/ })).toBeVisible();
    expect((await weekRow(backend, seed.week)).reps).toBe(32);
    await page.getByRole('button', { name: /Цель ученика · 32/ }).click();
    await page.getByRole('switch', { name: 'Как у группы' }).click();
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByRole('button', { name: /Цель ученика · 30/ })).toBeVisible();
  });

  test('AC-16: «Сдача» — «Сдал» с комментарием; ученик видит «Сдано устазу ✓» и комментарий', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, card);
    await page.getByRole('button', { name: /^Эта неделя · / }).click();
    const a = page.getByTestId('verdict-A');
    await a.getByRole('textbox', { name: /Комментарий/ }).fill('Хорошо, без ошибок');
    await a.getByRole('button', { name: '✓ Сдал' }).click();
    await expect(a.getByRole('button', { name: '✓ Сдал' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await backend.sql<{ p: boolean; c: string }>(`select a_passed p, a_comment c from week_pages where user_id = $1 and week_start = $2`, [ST.id, seed.week]))[0]).toEqual({ p: true, c: 'Хорошо, без ошибок' });
    // Ученик видит отметку на «Неделе»
    await switchUser(page, 'student', '/week');
    await expect(page.getByText('Сдано устазу ✓')).toBeVisible();
    await expect(page.getByText('Хорошо, без ошибок')).toBeVisible();
    // «Не сдал» у B — чип «Не сдано»
    await rpc(backend, ROLE, 'set_part_verdict', { p_gym: seed.g1, p_user: ST.id, p_week: seed.week, p_part: 'B', p_passed: false, p_comment: null });
    await page.reload();
    await expect(page.getByText('Не сдано', { exact: true })).toBeVisible();
    // Прошлую неделю (W−1) ещё можно менять; ученик сам — forbidden
    await expectRpcError(backend, 'student', 'set_part_verdict', { p_gym: seed.g1, p_user: ST.id, p_week: seed.week, p_part: 'A', p_passed: false, p_comment: null }, 'forbidden');
  });

  test('AC-16a (изменено): «Не сдал» страницу не меняет — группа идёт вместе, следующая неделя +2', async ({ page, backend, seed }) => {
    expect(await nextWeek(backend, seed.g1, seed.week)).toEqual({ page_a: PAGE_A + 2, page_b: PAGE_A + 3 });
    await loginAs(page, ROLE, card);
    await page.getByRole('button', { name: /^Эта неделя · / }).click();
    await expect(page.getByText('Отметка не меняет страницу: группа идёт вместе. Повторить страницу — кнопка «Своя страница».')).toBeVisible();
    await page.getByTestId('verdict-B').getByRole('button', { name: '✗ Не сдал' }).click();
    await expect(page.getByTestId('verdict-B').getByRole('button', { name: '✗ Не сдал' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await backend.sql<{ p: boolean }>(`select b_passed p from week_pages where user_id = $1 and week_start = $2`, [ST.id, seed.week]))[0].p).toBe(false);
    expect(await nextWeek(backend, seed.g1, seed.week)).toEqual({ page_a: PAGE_A + 2, page_b: PAGE_A + 3 });
    expect(await weekRow(backend, seed.week)).toMatchObject({ page_a: PAGE_A, page_b: PAGE_A + 1 });
    expect(await groupWeek(backend, seed.g1, seed.week)).toEqual({ page_a: PAGE_A, page_b: PAGE_A + 1 });
    await page.getByTestId('verdict-B').getByRole('button', { name: '✓ Сдал' }).click();
    await page.getByTestId('verdict-A').getByRole('button', { name: '✓ Сдал' }).click();
    await expect(page.getByTestId('verdict-A').getByRole('button', { name: '✓ Сдал' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => nextWeek(backend, seed.g1, seed.week)).toEqual({ page_a: PAGE_A + 2, page_b: PAGE_A + 3 });
    // Неделя W−2 закрыта
    await expectRpcError(backend, ROLE, 'set_part_verdict', { p_gym: seed.g1, p_user: ST.id, p_week: addDays(seed.week, -14), p_part: 'A', p_passed: true, p_comment: null }, /verdict_closed|bad_week/);
  });

  test('AC-17: шторка слова на листе ученика — «Замечание устаза», «Отметить ошибку»; у ученика слово красное и «Устаз» в «Ошибках»', async ({ page, backend }) => {
    await loginAs(page, ROLE, `${card}/page/${PAGE_A}`);
    await page.locator(`[data-k="${WORDS.free.key}"]`).first().click();
    // Слово в шторке — то же, что на листе
    await expect(page.getByTestId('word-big')).toHaveText((await page.locator(`[data-k="${WORDS.free.key}"]`).first().textContent())!);
    await expect(page.getByText(`Аль Имран · 3:109 · Стр. ${PAGE_A}`)).toBeVisible();
    await page.getByRole('textbox', { name: 'Замечание устаза' }).fill('Ошибка в огласовке');
    await page.getByRole('button', { name: 'Отметить ошибку' }).click();
    await expect(page.locator(`[data-k="${WORDS.free.key}"]`).first()).toHaveClass(/\bmk\b/);
    const [m] = await backend.sql<{ author: string; note: string }>(`select author, note from word_marks where user_id = $1 and word_key = $2`, [ST.id, WORDS.free.key]);
    expect(m).toEqual({ author: 'ustaz', note: 'Ошибка в огласовке' });
    // AC-40a: ученику поставлено уведомление (бот на стенде не вызывается)
    const n = await backend.sql<{ text: string }>(`select coalesce(text, '') as text from notifications where user_id = $1 and kind = 'hifz_remark'`, [ST.id]);
    expect(n.map((x) => x.text).join('\n')).toContain('Ошибка в огласовке');
    // Ученик видит её в «Ошибках» с пометкой «Устаз» и красное слово на листе
    await switchUser(page, 'student', '/errors');
    const r = page.getByTestId('error-row').filter({ hasText: 'Ошибка в огласовке' });
    await expect(r).toContainText('Устаз');
    await page.goto(`/mushaf?p=${PAGE_A}`);
    await expect(page.locator(`[data-k="${WORDS.free.key}"]`).first()).toHaveClass(/\bmk\b/);
  });

  test('AC-18: устаз видит ошибки ученика (свои и его), отмечает «Исправлено» / «Вернуть», удаляет', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, card);
    await page.getByRole('button', { name: 'Ошибки (2)' }).click();
    const list = page.getByTestId('student-errors');
    await expect(list).toContainText(WORDS.ustaz.note);
    await expect(list).toContainText(WORDS.own.note);
    const ownRow = list.getByTestId('error-row').filter({ hasText: WORDS.own.note });
    await ownRow.getByRole('button', { name: 'Отметить «Исправлено»' }).click();
    await expect.poll(async () => (await backend.sql<{ fixed: boolean }>(`select fixed from word_marks where id = $1`, [seed.markOwn]))[0].fixed).toBe(true);
    await expect(page.getByRole('button', { name: 'Ошибки (1)' })).toBeVisible();
    // «Вернуть» и удаление — в шторке слова на листе ученика
    await page.goto(`${card}/page/${PAGE_A}`);
    await page.locator(`[data-k="${WORDS.own.key}"]`).first().click();
    await page.getByRole('button', { name: 'Вернуть' }).click();
    await expect.poll(async () => (await backend.sql<{ fixed: boolean }>(`select fixed from word_marks where id = $1`, [seed.markOwn]))[0].fixed).toBe(false);
    await page.locator(`[data-k="${WORDS.own.key}"]`).first().click();
    await page.getByRole('button', { name: 'Удалить' }).click();
    await expect.poll(async () => (await backend.sql(`select 1 from word_marks where id = $1`, [seed.markOwn])).length).toBe(0);
  });

  test('AC-19: в карточке нет +1; прочтение за ученика (страница и фрагмент) — forbidden', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, card);
    await expect(page.getByRole('heading', { name: ST.name })).toBeVisible();
    await expect(page.getByRole('button', { name: /\+1/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Отменить последнее/ })).toHaveCount(0);
    await page.goto(`/hifz/${seed.goalOwn}`);
    await expect(page.getByTestId('goal-head')).toContainText('Ан-Наба');
    await expect(page.getByRole('button', { name: /\+1/ })).toHaveCount(0);
    await expectRpcError(backend, ROLE, 'sync_reps', { p_ops: [{ id: randomUUID(), op: 'add', kind: 'page', week: seed.week, part: seed.part, at: Date.now() }] }, 'forbidden');
    await expectRpcError(backend, ROLE, 'sync_reps', { p_ops: [{ id: randomUUID(), op: 'add', kind: 'goal', goal: seed.goalOwn, at: Date.now() }] }, 'forbidden');
    expect(await studentReads(backend)).toBe(READS_SEEDED);
  });

  test('AC-20: устаз не видит другую группу — её нет в списке, карточка «не найден», RPC — forbidden', async ({ page, backend, seed }) => {
    const g = (await rpc(backend, 'student2', 'save_goal', { p_id: null, p_user: null, p_surah: 112, p_from: 1, p_to: 4, p_due: null, p_reps: null })).data as { id: string };
    await loginAs(page, ROLE, '/students');
    await expect(row(page, ST.name)).toBeVisible();
    await expect(page.getByText(PEOPLE.student2.name)).toHaveCount(0);
    await page.goto(`/students/${PEOPLE.student2.id}`);
    await expect(page.getByText('Ученик не найден в группе')).toBeVisible();
    for (const [fn, args] of [
      ['group_students', { p_gym: seed.g2 }],
      ['student_week', { p_user: PEOPLE.student2.id }],
      ['student_goals', { p_user: PEOPLE.student2.id }],
      ['goal_detail', { p_id: g.id }],
      ['assign_page', { p_gym: seed.g2, p_user: PEOPLE.student2.id, p_page: 5 }],
      ['assign_page', { p_gym: seed.g1, p_user: PEOPLE.student2.id, p_page: 5 }],
      ['set_group_page', { p_gym: seed.g2, p_page: 5 }],
      ['group_page', { p_gym: seed.g2 }],
      ['clear_student_page', { p_gym: seed.g2, p_user: PEOPLE.student2.id }],
      ['clear_student_page', { p_gym: seed.g1, p_user: PEOPLE.student2.id }],
      ['set_goal_verdict', { p_id: g.id, p_passed: true }],
      ['mark_word', { p_user: PEOPLE.student2.id, p_word_key: '1:1:1', p_page: 1, p_word: 'x', p_note: '' }],
      ['update_group_settings', { p_gym: seed.g2, p_lesson_sun: '18:00', p_lesson_thu: '21:00', p_morning_at: '08:00', p_reps: 30 }],
    ] as const)
      await expectRpcError(backend, ROLE, fn, args as Record<string, unknown>, /forbidden|not_a_student/);
    expect(await backend.select({ uid: PEOPLE.ustaz.id }, 'word_marks', new URLSearchParams({ user_id: `eq.${PEOPLE.student2.id}` }))).toEqual([]);
  });

  test('AC-43: устаз не читает за ученика, не видит другие группы и не меняет роли', async ({ backend, seed }) => {
    await expectRpcError(backend, ROLE, 'sync_reps', { p_ops: [{ id: randomUUID(), op: 'add', kind: 'page', week: seed.week, part: seed.part, at: Date.now() }] }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_students', { p_gym: seed.g2 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'set_member_role', { p_gym: seed.g1, p_user: PEOPLE.nopage.id, p_role: 'ustaz' }, 'forbidden');
    const [m] = await backend.sql<{ role: string }>(`select role from gym_members where user_id = $1`, [PEOPLE.nopage.id]);
    expect(m.role).toBe('student');
  });

  test('AC-40a: новое замечание устаза ставит ученику сообщение; правка — без нового; при notify = false — нет', async ({ backend, seed }) => {
    const remarks = async () => backend.sql<{ text: string }>(`select text from notifications where user_id = $1 and kind = 'hifz_remark' order by id`, [ST.id]);
    const before = (await remarks()).length;
    const mark = (note: string, key = WORDS.free.key) =>
      rpc(backend, ROLE, 'mark_word', { p_user: ST.id, p_word_key: key, p_page: PAGE_A, p_word: WORDS.free.word, p_note: note });
    await mark('Новое замечание');
    let n = await remarks();
    expect(n).toHaveLength(before + 1);
    expect(n.at(-1)!.text).toContain('✍️ Устаз оставил замечание: Аль Имран 3:109 — «Новое замечание»');
    await mark('Новое замечание, правка');
    expect(await remarks()).toHaveLength(before + 1);
    // Общее замечание к фрагменту — вместо аята «с–по»
    await rpc(backend, ROLE, 'set_goal_note', { p_id: seed.goalOwn, p_note: 'Учи 2-й аят' });
    n = await remarks();
    expect(n).toHaveLength(before + 2);
    expect(n.at(-1)!.text).toContain('1–5');
    // Ученик выключил напоминания — замечания не приходят
    await backend.sql(`update profiles set notify = false where id = $1`, [ST.id]);
    await mark('', '3:109:5');
    expect(await remarks()).toHaveLength(before + 2);
  });

  test('AC-55: фрагмент «Готов к сдаче» у ученика — устаз видит «К сдаче: 1»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/students');
    await expect(row(page, ST.name)).not.toContainText('К сдаче');
    await rpc(backend, 'student', 'set_goal_ready', { p_id: seed.goalOwn, p_ready: true });
    await page.reload();
    await expect(row(page, ST.name)).toContainText('К сдаче: 1');
  });

  test('AC-58: блок «Заучивание» в карточке — фрагменты ученика, «Задать фрагмент» с пометкой «Поставил устаз», правка', async ({ page, backend }) => {
    await loginAs(page, ROLE, card);
    const goals = page.getByTestId('student-goals');
    await expect(goals.getByRole('link', { name: /Аль-Мульк · аяты 1–10/ })).toContainText('Поставил устаз');
    await expect(goals.getByRole('link', { name: /Ан-Наба · аяты 1–5/ })).toContainText('0/10 повторений');
    await goals.getByRole('button', { name: /Задать фрагмент/ }).click();
    await expect(page.getByText('Задать фрагмент', { exact: true }).last()).toBeVisible();
    await page.getByRole('textbox', { name: 'Название или номер суры' }).fill('112');
    await page.getByTestId('surah-list').getByRole('button', { name: /Аль-Ихлас/ }).click();
    await page.getByLabel('Аят с').fill('1');
    await page.getByLabel('Аят по').fill('4');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(goals.getByRole('link', { name: /Аль-Ихлас · аяты 1–4/ })).toContainText('Поставил устаз');
    const [g] = await backend.sql<{ id: string; by_ustaz: boolean }>(`select id, by_ustaz from hifz_goals where user_id = $1 and surah = 112`, [ST.id]);
    expect(g.by_ustaz).toBe(true);
    // Устаз правит несданный фрагмент ученика (в т. ч. поставленный учеником)
    await goals.getByRole('link', { name: /Ан-Наба · аяты 1–5/ }).click();
    await page.getByRole('button', { name: 'Изменить' }).click();
    await page.getByLabel('Аят по').fill('6');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByTestId('goal-head')).toContainText('Ан-Наба · аяты 1–6');
    await expectNoHScroll(page);
  });

  test('AC-59: на экране фрагмента — «Сдал» / «Не сдал», «Замечание к заучиванию»; через 7 дней — goal_closed', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `/hifz/${seed.goalOwn}`);
    await page.getByRole('textbox', { name: 'Замечание к заучиванию' }).fill('Повтори 3-й аят');
    await page.getByRole('button', { name: 'Сохранить замечание' }).click();
    await expect.poll(async () => (await backend.sql<{ n: string }>(`select ustaz_note n from hifz_goals where id = $1`, [seed.goalOwn]))[0].n).toBe('Повтори 3-й аят');
    await page.getByRole('button', { name: /^Сдал$/ }).click();
    await expect(page.getByTestId('goal-head')).toContainText('Сдал ✓');
    await page.getByRole('button', { name: /^Не сдал$/ }).click();
    await expect(page.getByTestId('goal-head')).toContainText('Не сдал');
    await page.getByRole('button', { name: /^Сдал$/ }).click();
    await expect(page.getByTestId('goal-head')).toContainText('Сдал ✓');
    // Замечание на слове внутри фрагмента — с привязкой к фрагменту
    await page.locator('[data-k="78:2:1"]').first().click();
    await page.getByRole('textbox', { name: 'Замечание устаза' }).fill('мадд');
    await page.getByRole('button', { name: 'Отметить ошибку' }).click();
    await expect.poll(async () => (await backend.sql<{ g: string }>(`select goal_id::text g from word_marks where word_key = '78:2:1'`))[0]?.g).toBe(seed.goalOwn);
    // Ученику — сообщения о замечаниях (AC-40a; доставку делает бот, на стенде не вызывается)
    const kinds = await backend.sql<{ kind: string }>(`select kind from notifications where user_id = $1`, [ST.id]);
    expect(kinds.map((k) => k.kind)).toContain('hifz_remark');
    // Ученик видит вердикт, замечание и красное слово во фрагменте
    await switchUser(page, 'student', `/hifz/${seed.goalOwn}`);
    await expect(page.getByTestId('goal-head')).toContainText('Сдал ✓');
    await expect(page.getByTestId('goal-note')).toContainText('Повтори 3-й аят');
    await expect(page.locator('[data-k="78:2:1"]').first()).toHaveClass(/\bmk\b/);
    // Через 8 дней после вердикта сменить нельзя
    await backend.sql(`update hifz_goals set verdict_at = now() - interval '8 days' where id = $1`, [seed.goalOwn]);
    await expectRpcError(backend, ROLE, 'set_goal_verdict', { p_id: seed.goalOwn, p_passed: false }, 'goal_closed');
  });

  test('AC-60: устаз не отмечает повторения фрагмента за ученика', async ({ backend, seed }) => {
    await expectRpcError(backend, ROLE, 'sync_reps', { p_ops: [{ id: randomUUID(), op: 'add', kind: 'goal', goal: seed.goalUstaz, at: Date.now() }] }, 'forbidden');
    expect(await backend.sql(`select 1 from readings where goal_id = $1`, [seed.goalUstaz])).toHaveLength(0);
  });

  test('AC-61: итоги ученика в карточке — «Выучено аятов», «Выучено сур»', async ({ page, backend }) => {
    for (const [from, to] of [
      [1, 15],
      [10, 30],
    ]) {
      const g = (await rpc(backend, ROLE, 'save_goal', { p_id: null, p_user: ST.id, p_surah: 67, p_from: from, p_to: to, p_due: null, p_reps: null })).data as { id: string };
      await rpc(backend, ROLE, 'set_goal_verdict', { p_id: g.id, p_passed: true });
    }
    await loginAs(page, ROLE, card);
    const summary = page.getByTestId('summary');
    await expect(summary.locator('div', { hasText: 'Выучено аятов' }).locator('b')).toHaveText('30');
    await expect(summary.locator('div', { hasText: 'Выучено сур' }).locator('b')).toHaveText('1');
  });

  test('AC-36: «Ещё» устаза — язык, тема, вид, «Как пользоваться», «Выйти»; без напоминаний и импорта', async ({ page }) => {
    await loginAs(page, ROLE, '/more');
    for (const t of ['Как пользоваться', 'Русский', 'Кыргызча', 'Бумага', 'Ночь', 'Как в системе', 'Вид и размер шрифта', 'Выйти'])
      await expect(page.getByText(t, { exact: true }).first(), t).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Напоминания' })).toHaveCount(0);
    for (const t of ['Загрузить данные из старого приложения', 'Вибрация', 'Звук нажатия', 'Повторений на страницу']) await expect(page.getByText(t), t).toHaveCount(0);
    await expectNoHScroll(page);
  });

  test('AC-47: старые адреса TopTeam уводят на «Ученики»', async ({ page }) => {
    await loginAs(page, ROLE, '/students');
    for (const path of ['/feed', '/leaderboard', '/profile', '/athlete/1', '/stats', '/wod/new']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/students$/);
    }
  });

  test('390px: экраны устаза без горизонтального скролла', async ({ page, seed }) => {
    await loginAs(page, ROLE, '/students');
    for (const path of ['/students', card, `${card}/page/${PAGE_A}`, `/students/group/page/${PAGE_A}`, `/hifz/${seed.goalOwn}`, '/mushaf', '/group', '/more']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expectNoHScroll(page);
    }
  });
});

test.describe(`hifz · ${ROLE} · темы`, () => {
  test('AC-62: лист ученика у устаза (/students/:id/page/:p) — тёплая «Бумага», без чисто белого', async ({ page }) => {
    await loginAs(page, ROLE, `${card}/page/${PAGE_A}`);
    await expect(page.locator('[data-p]').first()).toBeVisible();
    for (const v of ['--sheet', '--sheet-hi']) {
      const bg = rgb(await cssColor(page, '[data-p]', v));
      expect(bg[0] - bg[2], `${v} ${bg}`).toBeGreaterThanOrEqual(20);
    }
    for (const path of [`${card}/page/${PAGE_A}`, '/students', card, '/group']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await whiteOrLight(page, { lightBg: false }), path).toEqual([]);
    }
  });
});

test.describe(`hifz · ${ROLE} · «Ночь»`, () => {
  test.use({ theme: 'night' });
  test('AC-63: экраны устаза и шторки в «Ночи» — тёмный фон, без белого текста и светлых фонов', async ({ page }) => {
    await loginAs(page, ROLE, '/students');
    for (const path of ['/students', card, `${card}/page/${PAGE_A}`, '/group', '/more']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(lum((await colorsOf(page, 'body')).bg), path).toBeLessThanOrEqual(0.12);
      expect(await whiteOrLight(page, { lightBg: true }), path).toEqual([]);
    }
    await page.goto(card);
    await page.getByRole('button', { name: 'Своя страница', exact: true }).click();
    await expect(page.getByLabel('Номер страницы (1–604)')).toBeVisible();
    expect(await whiteOrLight(page, { lightBg: true }), 'шторка «Своя страница»').toEqual([]);
    await page.goto('/students');
    await page.getByRole('button', { name: 'Изменить для всех' }).click();
    await expect(page.getByLabel('Номер страницы (1–604)')).toBeVisible();
    expect(await whiteOrLight(page, { lightBg: true }), 'шторка «Изменить для всех»').toEqual([]);
  });
});
