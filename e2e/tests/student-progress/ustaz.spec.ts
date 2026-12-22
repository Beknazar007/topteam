// student-progress — устаз группы (Айгерим Устазова): прогресс любого ученика своей группы за период, «Карточка ученика»,
// порядок «Больше / Меньше всех», план страниц: создание, раскладка, правка недель и даты, удаление, сообщения бота
// и недельный отчёт в Telegram-группу (на базе стенда; Telegram не открывается). Спека specs/student-progress.md.
import type { Page } from '@playwright/test';
import { test, expect, loginAs, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { NP, ST, addDays, clock, createPlan, ddmm, goToWeek, openWeeks, planOf, rowOf, seedLastWeek, seedStatusWeek, showCurrentPart, sprogOf, weekOf } from './data';

const ROLE = 'ustaz' as const;
const STU = PEOPLE.student.id;
const PEER = PEOPLE.nopage.id;

const weekByStart = (page: Page, start: string) => page.getByTestId('plan-week').filter({ hasText: new RegExp(`^(✓ )?Вс ${ddmm(start).replace('.', '\\.')} →`) });

test.describe(`student-progress · ${ROLE}`, () => {
  // ---------- Этап 1 ----------
  test('AC-2, AC-2a: строка «Прогресса группы» → /progress/<id>, там «Карточка ученика» → /students/<id>; переключатель порядка у устаза', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    await showCurrentPart(page, backend, ROLE, seed.g1);
    const order = page.getByTestId('progress-order');
    // Одна кнопка порядка с текущим порядком; нажатие — другой порядок (progress-catchup AC-2)
    await expect(order).toHaveText('↑ Меньше всех');
    const rows = page.getByTestId('progress-row');
    await expect(rows.nth(0)).toContainText(NP);
    await order.click();
    await expect(order).toHaveText('↓ Больше всех');
    await expect(rows.nth(0)).toContainText(ST);
    await rowOf(page, ST).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${STU}$`));
    await expect(page.getByTestId('sprog-title')).toHaveText(`Прогресс · ${ST}`);
    const card = page.getByTestId('sprog-card');
    await expect(card).toHaveAccessibleName('Карточка ученика'); // иконка в шапке (решение 2026-12-22)
    expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expectNoHScroll(page);
    await card.click();
    await expect(page).toHaveURL(new RegExp(`/students/${STU}$`));
  });

  test('AC-3, AC-4: в карточке ученика иконка «Прогресс за период» (≥ 48px с подписью) → /progress/<id>; «← Назад» возвращает в карточку', async ({ page }) => {
    await loginAs(page, ROLE, `/students/${PEER}`);
    const btn = page.getByTestId('card-progress');
    // Ряд иконок с подписью (решение 2026-12-22): «Страница / Цель / Ошибки / Прогресс»
    await expect(btn).toHaveAccessibleName('Прогресс за период');
    await expect(btn).toHaveText('Прогресс');
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    for (const name of [/Своя страница/, /Цель ученика/, /Ошибки \(\d+\)/]) await expect(page.getByRole('button', { name })).toBeVisible();
    await btn.click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEER}$`));
    await expect(page.getByTestId('sprog-title')).toHaveText(`Прогресс · ${NP}`);
    await page.getByTestId('sprog-back').click();
    await expect(page).toHaveURL(new RegExp(`/students/${PEER}$`));
  });

  test('AC-11, AC-16: устаз видит всё — плитки и «Задания за период» с отметкой и комментарием', async ({ page, backend, seed }) => {
    const w = await seedLastWeek(backend, seed.g1);
    const { today } = await clock(backend, seed.g1);
    const s = await sprogOf(backend, ROLE, STU, addDays(w.lesson, -1), today);
    expect(s.full).toBe(true);
    expect(s.me).toBe(false);
    expect(s.tasks!.parts.some((p) => p.page === 62 && p.passed === true && p.comment === 'Хорошо, без пауз')).toBe(true);
    await loginAs(page, ROLE, `/progress/${STU}`);
    await page.getByTestId('sprog-label').click();
    await page.getByTestId('period-from').fill(addDays(w.lesson, -1));
    await page.getByTestId('period-to').fill(today);
    await page.getByRole('button', { name: 'Показать' }).click();
    const part = page.getByTestId('sprog-part').filter({ hasText: 'Стр. 62' });
    await expect(part).toContainText('Сдал ✓');
    await expect(part).toContainText('Хорошо, без пауз');
    await expect(page.getByTestId('tile-passed')).toContainText(`${s.parts_passed} из ${s.parts_total}`);
    await expectNoHScroll(page);
  });

  test('AC-16, AC-17: прогресс устаза или владельца — not_a_student; ученик другой группы — forbidden; на экране нет кнопок действий', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    const args = (u: string) => ({ p_user: u, p_from: addDays(today, -6), p_to: today });
    await expectRpcError(backend, ROLE, 'student_progress', args(PEOPLE.ustaz.id), 'not_a_student');
    await expectRpcError(backend, ROLE, 'student_progress', args(PEOPLE.owner.id), 'not_a_student');
    await expectRpcError(backend, ROLE, 'student_progress', args(PEOPLE.student2.id), 'forbidden');
    await loginAs(page, ROLE, `/progress/${PEOPLE.student2.id}`);
    await expect(page.getByTestId('sprog-denied')).toBeVisible();
    await expect(page.getByTestId('sprog-tiles')).toHaveCount(0);
    expect(seed.g2).toBeTruthy();
    await page.goto(`/progress/${STU}`);
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    for (const name of [/\+1/, /Своя страница/, /^Сдал/, /Отметить ошибку/]) await expect(page.getByRole('button', { name })).toHaveCount(0);
  });

  // ---------- Этап 2: создание ----------
  test('AC-18, AC-19: «План» на «Учениках» (≥ 44px) → шторка с умолчаниями; сохранение → /plan и «План сохранён»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/students');
    const btn = page.getByTestId('plan-button');
    await expect(btn).toHaveText('План');
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44); // чип с календарём (решение 2026-12-22)
    // В блоке «Страница группы на эту неделю»
    await expect(page.getByTestId('group-page').getByTestId('plan-button')).toHaveCount(1);
    await btn.click();
    const sheet = page.getByTestId('plan-sheet');
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId('plan-title')).toHaveValue('До Орозо');
    await expect(sheet.getByRole('switch', { name: 'Дата пока неизвестна' })).toHaveAttribute('aria-checked', 'true');
    await expect(sheet).toContainText('Например, начало Орозо. Дату можно поставить позже');
    await expect(sheet).toContainText('Первая неделя плана');
    const c = await clock(backend, seed.g1);
    await expect(page.getByTestId('plan-start')).toHaveValue(c.week);
    await expect(page.getByTestId('plan-page')).toHaveValue('64');
    await expect(sheet).toContainText('Темп: 2 страницы в неделю (A и B)');
    await expect(page.getByTestId('plan-remind')).toHaveValue('13:00');
    await expect(page.getByTestId('plan-preview')).toHaveText('Каждую неделю +2 страницы. Итог появится, когда будет дата');
    await expectNoHScroll(page);
    // С датой — живой итог считает сервер
    const due = addDays(c.today, 60);
    await sheet.getByRole('switch', { name: 'Дата пока неизвестна' }).click();
    await page.getByTestId('plan-due').fill(due);
    const pv = (await rpc(backend, ROLE, 'group_plan_preview', { p_gym: seed.g1, p_start: c.week, p_page: 64, p_due: due })).data as { w: number; n: number; first: number; last: number };
    await expect(page.getByTestId('plan-preview')).toHaveText(`К ${ddmm(due)}: ${pv.w} недель, ${pv.n} страниц · стр. ${pv.first} → стр. ${pv.last}`);
    await page.getByTestId('plan-save').click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.getByText('План сохранён')).toBeVisible();
    const pl = await planOf(backend, ROLE, seed.g1);
    expect(pl.plan).toMatchObject({ title: 'До Орозо', due_date: due, remind_at: '13:00', start_week: c.week, status: 'active' });
    // Теперь «План» на «Учениках» ведёт на /plan
    await page.goto('/students');
    await expect(page.getByTestId('plan-button')).toContainText('План · До Орозо');
    await page.getByTestId('plan-button').click();
    await expect(page).toHaveURL(/\/plan$/);
  });

  test('AC-20: проверки — в шторке и в RPC; при ошибке ничего не сохраняется', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await loginAs(page, ROLE, '/students');
    await page.getByTestId('plan-button').click();
    await page.getByTestId('plan-title').fill('Я');
    await page.getByTestId('plan-save').click();
    await expect(page.getByTestId('plan-error')).toHaveText('Название — от 2 до 80 символов');
    await expect(page).toHaveURL(/\/students$/);
    expect(await backend.sql(`select 1 from group_plans`)).toHaveLength(0);
    const base = { p_gym: seed.g1, p_title: 'До Орозо', p_due: null as string | null, p_start: c.week, p_page: null as number | null, p_remind: '13:00' };
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_title: 'Я' }, 'invalid_name');
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_title: 'x'.repeat(81) }, 'invalid_name');
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_due: c.today }, 'invalid_due');
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_due: addDays(c.today, 367) }, 'range_too_long');
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_start: addDays(c.week, 7) }, 'invalid_week');
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_start: addDays(c.week, -63) }, 'invalid_week');
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_page: 605 }, 'invalid_page');
    await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_page: 0 }, 'invalid_page');
    // «До этой даты нет ни одного урока»: дата раньше первого урока плана. Сервер считает уроки с недели старта плана,
    // в том числе уже прошедший сегодня (часть A этой недели), а не только будущие
    const [{ next }] = await backend.sql<{ next: string }>(
      `select to_char(bishkek_date(hifz_part_end($1, hifz_week_at($1, now()), 'A')), 'YYYY-MM-DD') next`,
      [seed.g1],
    );
    if (next > addDays(c.today, 1)) await expectRpcError(backend, ROLE, 'create_group_plan', { ...base, p_due: addDays(c.today, 1) }, 'invalid_due');
    // Урок сегодня или завтра: «завтра» — самая ранняя допустимая дата (сегодня — invalid_due), и урок до неё есть
    else expect((await rpc(backend, ROLE, 'group_plan_preview', { p_gym: seed.g1, p_start: c.week, p_page: null, p_due: addDays(c.today, 1) })).error).toBeNull();
    expect(await backend.sql(`select 1 from group_plans`)).toHaveLength(0);
    // Второй действующий план — plan_exists
    await createPlan(backend, seed.g1);
    await expectRpcError(backend, ROLE, 'create_group_plan', base, 'plan_exists');
    await expectRpcError(backend, 'owner', 'create_group_plan', base, 'plan_exists');
    expect(await backend.sql(`select 1 from group_plans`)).toHaveLength(1);
  });

  test('AC-21: страница A первой недели ≠ странице группы — как «Изменить для всех»; прошлая неделя — страницы как были', async ({ backend, seed }) => {
    const c = await clock(backend, seed.g1);
    // Прошлая неделя без страницы группы — первой может быть только текущая
    await expectRpcError(backend, ROLE, 'create_group_plan', { p_gym: seed.g1, p_title: 'До Орозо', p_due: null, p_start: addDays(c.week, -7), p_page: null, p_remind: '13:00' }, 'invalid_week');
    const pl = await createPlan(backend, seed.g1, { page: 100 });
    expect(pl.state!.first).toBe(100);
    const [cur] = await backend.sql<{ a: number }>(`select page_a a from group_week_pages where gym_id = $1 and week_start = $2`, [seed.g1, c.week]);
    expect(cur.a).toBe(100);
    // Ученики получают её на «Чтении» (AC-23)
    const wk = (await rpc(backend, 'student', 'student_week', {})).data as Record<string, unknown>;
    expect(JSON.stringify(wk)).toContain('100');
  });

  test('AC-21: первая неделя — прошлая: берутся страницы группы той недели, прошлые строки не меняются', async ({ backend, seed }) => {
    const w = await seedLastWeek(backend, seed.g1);
    const before = await backend.sql(`select * from group_week_pages where gym_id = $1 order by week_start`, [seed.g1]);
    const opts = (await planOf(backend, ROLE, seed.g1)).start_options!;
    expect(opts.map((o) => o.week)).toContain(w.week);
    expect(opts.find((o) => o.week === w.week)!.page_a).toBe(62);
    const pl = await createPlan(backend, seed.g1, { start: w.week, page: 300 });
    expect(pl.state!.first).toBe(62);
    expect(pl.state!.weeks.slice(0, 2).map((x) => [x.page_a, x.page_b])).toEqual([[62, 63], [64, 65]]);
    expect(await backend.sql(`select * from group_week_pages where gym_id = $1 order by week_start`, [seed.g1])).toEqual(before);
  });

  // ---------- Раскладка и экран ----------
  test('AC-22, AC-24: план с датой — цепочка +2, N и последняя страница; недели после «До» не в плане; «Пройдено группой: P из N»', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    const due = addDays(c.today, 30);
    await createPlan(backend, seed.g1, { due });
    const st = (await planOf(backend, ROLE, seed.g1)).state!;
    // Цепочка: A каждой следующей недели = A + 2, B = A + 1
    st.weeks.forEach((w, i) => {
      expect(w.page_b).toBe(w.page_a + 1);
      expect(w.page_a).toBe(64 + 2 * i);
    });
    const inPlan = new Set<number>();
    for (const w of st.weeks) { if (w.a_in) inPlan.add(w.page_a); if (w.b_in) inPlan.add(w.page_b); }
    expect(st.n).toBe(inPlan.size);
    expect(st.first).toBe(64);
    expect(st.last).toBe(Math.max(...inPlan));
    await loginAs(page, ROLE, '/plan');
    await expect(page.getByTestId('plan-headline')).toHaveText(`до ${ddmm(due)} · осталось ${st.x} нед.`);
    await expect(page.getByTestId('plan-total')).toHaveText(`К ${ddmm(due)}: ${st.n} страниц · стр. 64 → стр. ${st.last}`);
    await expect(page.getByTestId('plan-passed')).toHaveText(`Пройдено группой: ${st.p} из ${st.n}`);
    await expect(page.getByTestId('plan-week')).toHaveCount(st.weeks.length);
    await expect(page.getByText('Дальше — +2 страницы каждую неделю')).toHaveCount(0);
    // Часть B последней недели после «До» — «после dd.mm, не в плане»
    const afterB = st.weeks.filter((w) => !w.b_in).length;
    await expect(page.getByTestId('plan-after-due')).toHaveCount(afterB);
    if (afterB) await expect(page.getByTestId('plan-after-due').first()).toHaveText(`B · после ${ddmm(due)}, не в плане`);
    // У устаза: «Изменить план», «Удалить план»; строки «Вы» нет
    // Иконки ✎ и корзина в шапке (решение 2026-12-22)
    await expect(page.getByTestId('plan-edit')).toHaveAccessibleName('Изменить план');
    await expect(page.getByTestId('plan-delete')).toHaveAccessibleName('Удалить план');
    await expect(page.getByTestId('plan-you')).toHaveCount(0);
    await expect(page.locator('[data-testid="plan-week"][data-current="1"]')).toBeInViewport();
    await expectNoHScroll(page);
  });

  test('AC-23: «Изменить для всех» на текущей неделе (нажатие на «Эта неделя») сдвигает будущие недели плана', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1, { due: addDays(c.today, 30) });
    await loginAs(page, ROLE, '/plan');
    await page.locator('[data-testid="plan-week"][data-current="1"]').getByRole('button').click();
    const sheet = page.getByTestId('group-sheet');
    await expect(sheet).toContainText('Страница группы');
    await sheet.getByRole('spinbutton').fill('100');
    await sheet.getByRole('button', { name: 'Сохранить' }).click();
    await expect(sheet).toHaveCount(0);
    const st = (await planOf(backend, ROLE, seed.g1)).state!;
    expect(st.first).toBe(100);
    expect(st.weeks[1].page_a).toBe(102);
    await expect(page.locator('[data-testid="plan-week"][data-current="1"]')).toContainText('Стр. 100–101');
    await expect(weekByStart(page, addDays(c.week, 7))).toContainText('Стр. 102–103');
    await expect(page.getByTestId('plan-total')).toContainText(`стр. 100 → стр. ${st.last}`);
  });

  test('AC-26: будущая неделя — шторка «Неделя Вс dd.mm»: повтор, своя страница, «Как по плану»; текущая и прошлые — week_closed', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1, { due: addDays(c.today, 60) });
    const n0 = (await planOf(backend, ROLE, seed.g1)).state!.n!;
    const w2 = addDays(c.week, 14);
    await loginAs(page, ROLE, '/plan');
    await weekByStart(page, w2).getByRole('button').click();
    const sheet = page.getByTestId('plan-week-sheet');
    await expect(sheet).toContainText(`Неделя Вс ${ddmm(w2)}`);
    await expect(sheet.getByRole('button', { name: 'Страница A' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Повтор' }).click();
    await expect(sheet).toContainText('Повтор — те же страницы, что на прошлой неделе');
    await expect(sheet.getByRole('button', { name: 'Как по плану' })).toBeVisible();
    await page.getByTestId('plan-week-save').click();
    await expect(sheet).toHaveCount(0);
    // Повтор: неделя w2 = страницы недели w1 (66–67), дальше +2 от неё; N меньше на 2
    await expect(weekByStart(page, w2)).toContainText('Стр. 66–67');
    await expect(weekByStart(page, w2)).toContainText('Повтор');
    await expect(weekByStart(page, addDays(w2, 7))).toContainText('Стр. 68–69');
    expect((await planOf(backend, ROLE, seed.g1)).state!.n).toBe(n0 - 2);
    // Другая страница — «Изменено»
    await weekByStart(page, addDays(w2, 7)).getByRole('button').click();
    await page.getByTestId('plan-week-page').fill('200');
    await page.getByTestId('plan-week-save').click();
    await expect(weekByStart(page, addDays(w2, 7))).toContainText('Стр. 200–201');
    await expect(weekByStart(page, addDays(w2, 7))).toContainText('Изменено');
    await expect(weekByStart(page, addDays(w2, 14))).toContainText('Стр. 202–203');
    // «Как по плану» снимает поправку
    await weekByStart(page, w2).getByRole('button').click();
    await page.getByTestId('plan-week-auto').click();
    await expect(weekByStart(page, w2)).toContainText('Стр. 68–69');
    await expect(weekByStart(page, w2)).not.toContainText('Повтор');
    // Текущая и прошлые недели — нельзя
    await expectRpcError(backend, ROLE, 'set_plan_week', { p_gym: seed.g1, p_week: c.week, p_mode: 'repeat', p_page: null }, 'week_closed');
    await expectRpcError(backend, ROLE, 'set_plan_week', { p_gym: seed.g1, p_week: addDays(c.week, -7), p_mode: 'page', p_page: 5 }, 'week_closed');
    await expectNoHScroll(page);
  });

  test('AC-27: «Изменить план» — поставить дату: строка срока, итог и одно сообщение ученикам о дате; проверки как в AC-20', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1);
    await loginAs(page, ROLE, '/plan');
    await expect(page.getByTestId('plan-headline')).toHaveText('Дата окончания пока не задана');
    await page.getByTestId('plan-edit').click();
    const sheet = page.getByTestId('plan-sheet');
    await expect(sheet).toContainText('Изменить план');
    // Первая неделя и её страница не меняются — полей нет
    await expect(page.getByTestId('plan-start')).toHaveCount(0);
    await expect(page.getByTestId('plan-page')).toHaveCount(0);
    const due = addDays(c.today, 45);
    await sheet.getByRole('switch', { name: 'Дата пока неизвестна' }).click();
    await page.getByTestId('plan-due').fill(due);
    await page.getByTestId('plan-save').click();
    await expect(sheet).toHaveCount(0);
    const st = (await planOf(backend, ROLE, seed.g1)).state!;
    await expect(page.getByTestId('plan-headline')).toHaveText(`до ${ddmm(due)} · осталось ${st.x} нед.`);
    await expect(page.getByTestId('plan-total')).toHaveText(`К ${ddmm(due)}: ${st.n} страниц · стр. 64 → стр. ${st.last}`);
    const msgs = await backend.sql<{ user_id: string; text: string }>(`select user_id, text from notifications where kind = 'hifz_plan_due' order by user_id`);
    expect(msgs.map((m) => m.user_id).sort()).toEqual([STU, PEER].sort());
    expect(msgs[0].text).toBe(`📅 До Орозо: дата — ${ddmm(due)}. К ней — ${st.n} стр. (стр. 64 → ${st.last}).`);
    // Проверки
    await expectRpcError(backend, ROLE, 'update_group_plan', { p_gym: seed.g1, p_title: 'Я', p_due: due, p_remind: '13:00' }, 'invalid_name');
    await expectRpcError(backend, ROLE, 'update_group_plan', { p_gym: seed.g1, p_title: 'До Орозо', p_due: c.today, p_remind: '13:00' }, 'invalid_due');
    await expectRpcError(backend, ROLE, 'update_group_plan', { p_gym: seed.g1, p_title: 'До Орозо', p_due: addDays(c.today, 367), p_remind: '13:00' }, 'range_too_long');
    // Снова «Дата пока неизвестна»
    expect((await rpc(backend, ROLE, 'update_group_plan', { p_gym: seed.g1, p_title: 'До Орозо', p_due: null, p_remind: '13:00' })).error).toBeNull();
    expect((await planOf(backend, ROLE, seed.g1)).plan!.due_date).toBeNull();
  });

  test('AC-28: «Удалить план» — вопрос с названием; поправки недель и прочтения остаются; новый план можно создать', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1);
    expect((await rpc(backend, ROLE, 'set_plan_week', { p_gym: seed.g1, p_week: addDays(c.week, 14), p_mode: 'repeat', p_page: null })).error).toBeNull();
    const reads = await backend.sql(`select count(*)::int n from readings`);
    await loginAs(page, ROLE, '/plan');
    await page.getByTestId('plan-delete').click();
    await expect(page.getByTestId('plan-delete-confirm')).toContainText('Удалить план «До Орозо»? Страницы недель останутся как есть, напоминания прекратятся');
    await page.getByTestId('plan-delete-yes').click();
    await expect(page.getByTestId('plan-none')).toContainText('У группы нет плана');
    expect(await backend.sql(`select kind from group_week_overrides where gym_id = $1`, [seed.g1])).toEqual([{ kind: 'repeat' }]);
    expect(await backend.sql(`select count(*)::int n from readings`)).toEqual(reads);
    // Запись не стёрта, а скрыта (решение 13)
    expect(await backend.sql(`select 1 from group_plans where deleted_at is not null`)).toHaveLength(1);
    await page.goto('/students');
    await expect(page.getByTestId('plan-button')).toHaveText('План');
    await createPlan(backend, seed.g1, { title: 'Новый план' });
  });

  test('AC-28: «До» прошла — план завершён: строка на «Учениках», /plan открывается, правка — plan_closed, новый план создать можно', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1, { due: addDays(c.today, 30) });
    await backend.sql(`update group_plans set due_date = bishkek_today() - 1`);
    const pl = await planOf(backend, ROLE, seed.g1);
    expect(pl.plan!.status).toBe('done');
    await loginAs(page, ROLE, '/students');
    await expect(page.getByTestId('plan-done')).toHaveText(`План «До Орозо» завершён: ${pl.state!.p} страниц`);
    await page.getByTestId('plan-done').click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.getByTestId('plan-headline')).toHaveText(`План «До Орозо» завершён: ${pl.state!.p} страниц`);
    await expect(page.getByTestId('plan-edit')).toHaveCount(0);
    await expect(page.getByTestId('plan-weeks').getByRole('button')).toHaveCount(0);
    await expectRpcError(backend, ROLE, 'update_group_plan', { p_gym: seed.g1, p_title: 'До Орозо', p_due: null, p_remind: '13:00' }, 'plan_closed');
    await createPlan(backend, seed.g1, { title: 'Второй план' });
    expect((await planOf(backend, ROLE, seed.g1)).plan!.title).toBe('Второй план');
  });

  // ---------- Бот и отчёт (база стенда; в Telegram ничего не уходит) ----------
  test('AC-32, AC-36: новый план — одно сообщение каждому ученику с напоминаниями; устазу и владельцу — нет', async ({ backend, seed }) => {
    await createPlan(backend, seed.g1);
    const msgs = await backend.sql<{ user_id: string; text: string }>(`select user_id, text from notifications where kind = 'hifz_plan_new'`);
    expect(msgs.map((m) => m.user_id).sort()).toEqual([STU, PEER].sort());
    for (const m of msgs) expect(m.text).toBe('📅 План группы «До Орозо»: каждую неделю 2 страницы, начиная со стр. 64. Дату окончания устаз поставит позже.');
    // С датой (после удаления первого)
    await rpc(backend, ROLE, 'delete_group_plan', { p_gym: seed.g1 });
    const c = await clock(backend, seed.g1);
    const due = addDays(c.today, 60);
    const st = (await createPlan(backend, seed.g1, { title: 'К экзамену', due })).state!;
    const [m] = await backend.sql<{ text: string }>(`select text from notifications where kind = 'hifz_plan_new' and user_id = $1 and text like '%К экзамену%'`, [STU]);
    expect(m.text).toBe(`📅 План группы «К экзамену»: до ${ddmm(due)} — ${st.w} нед., ${st.n} стр. (стр. 64 → ${st.last}).`);
  });

  test('AC-33, AC-34: ежедневное напоминание во «Время напоминания» (окно 3 ч), не больше одного в день; текст как в спеке', async ({ backend, seed }) => {
    const c = await clock(backend, seed.g1);
    const due = addDays(c.today, 60);
    await createPlan(backend, seed.g1, { due });
    const at = (hm: string) => `(('${c.today}'::date + time '${hm}') at time zone 'Asia/Bishkek')`;
    const tick = async (hm: string) => (await backend.sql<{ n: number }>(`select hifz_plan_reminders(${at(hm)}) n`))[0].n;
    expect(await tick('12:59')).toBe(0);
    expect(await tick('16:01')).toBe(0); // опоздали больше чем на 3 часа
    expect(await tick('13:05')).toBe(2);
    expect(await tick('14:00')).toBe(0); // второй раз в этот день — нет
    const [{ s }] = await backend.sql<{ s: { x: number; n: number; p: number; weeks: { current: boolean; page_a: number; page_b: number }[]; students: { user_id: string; r: number }[] } }>(
      `select hifz_plan_state(p, ${at('13:05')}, null) s from group_plans p`,
    );
    const cur = s.weeks.find((w) => w.current)!;
    const [m] = await backend.sql<{ text: string }>(`select text from notifications where kind = 'hifz_plan_day' and user_id = $1`, [STU]);
    const r = s.students.find((x) => x.user_id === STU)!.r;
    expect(m.text).toBe(`📅 До Орозо: до ${ddmm(due)} осталось ${s.x} нед., ${s.n - s.p} стр. Эта неделя — стр. ${cur.page_a}–${cur.page_b}. Вы прочитали ${r} из ${s.p}.`);
    // Остальные напоминания этой фичей не порождаются
    expect(await backend.sql(`select distinct kind from notifications where kind like 'hifz_plan%' order by kind`)).toEqual([{ kind: 'hifz_plan_day' }, { kind: 'hifz_plan_new' }]);
  });

  test('AC-37, AC-38, AC-43: недельный отчёт в Telegram-группу — Вс 23:59, «прочитали / не прочитали» с упоминаниями, один на неделю', async ({ backend, seed }) => {
    const w = await seedLastWeek(backend, seed.g1);
    // Бакыт дочитал и часть B прошлой недели (30) — прочитал все страницы, пройденные к воскресенью (62, 63)
    await backend.sql(
      `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at, on_time)
       select $1, gen_random_uuid(), $2, 'page', $3::date, 'B', t, t, true from generate_series(1, 30) i,
         lateral (select hifz_part_start($2, $3::date, 'B') + interval '2 hours' t) x`,
      [PEOPLE.student.id, seed.g1, w.week],
    );
    await createPlan(backend, seed.g1, { start: w.week });
    // Неделя группы — с воскресенья по субботу; отчёт — в воскресенье 23:59, когда урок B (Вс 18:00) уже прошёл
    const sunday = addDays(w.week, 7);
    const at = (d: string, hm: string) => `(('${d}'::date + time '${hm}') at time zone 'Asia/Bishkek')`;
    const tick = async (d: string, hm: string) => (await backend.sql<{ n: number }>(`select hifz_plan_chat_reports(${at(d, hm)}) n`))[0].n;
    // Чат не привязан — сообщения нет
    expect(await tick(sunday, '23:59')).toBe(0);
    expect(await backend.sql(`select 1 from chat_reports where kind = 'plan'`)).toHaveLength(0);
    // Привязан и включён (CR-1…CR-8); второй чат — у другой группы, без плана
    await backend.sql(`insert into group_chats (gym_id, chat_id, chat_type, title) values ($1, -1001234567890, 'supergroup', 'Шакирттер стенда'), ($2, -1001234567891, 'supergroup', 'Чужой чат')`, [seed.g1, seed.g2]);
    expect(await tick(sunday, '23:58')).toBe(0);
    expect(await tick(sunday, '23:59')).toBe(1);
    expect(await tick(addDays(sunday, 1), '00:10')).toBe(0); // не больше одного в неделю
    const rows = await backend.sql<{ gym_id: string; payload: { title: string; first: number; done: { name: string; tg_id: number }[]; missed: { name: string; tg_id: number }[] } }>(
      `select gym_id, payload from chat_reports where kind = 'plan'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].gym_id).toBe(seed.g1);
    const p = rows[0].payload;
    expect(p.title).toBe('До Орозо');
    expect(p.first).toBe(62);
    // Бакыт набрал 30 на стр. 62 → прочитал; Нурлан — 5 → не прочитал. Упоминания — по tg_id
    expect(p.done).toEqual([{ name: ST, tg_id: PEOPLE.student.tg }]);
    expect(p.missed).toEqual([{ name: NP, tg_id: PEOPLE.nopage.tg }]);
    expect(JSON.stringify(p)).not.toMatch(/"r"|"s"|"page/);
    // Отчёт выключен — нет
    await backend.sql(`update group_chats set enabled = false where gym_id = $1`, [seed.g1]);
    expect(await tick(addDays(sunday, 7), '23:59')).toBe(0);
  });

  // ---------- Права ----------
  test('AC-40: устаз другой группы — forbidden на чтение и правку плана; этот устаз — на план чужой группы', async ({ backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1);
    await expectRpcError(backend, 'owner2', 'group_plan', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, 'owner2', 'update_group_plan', { p_gym: seed.g1, p_title: 'Чужой', p_due: null, p_remind: '13:00' }, 'forbidden');
    await expectRpcError(backend, 'owner2', 'delete_group_plan', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, 'owner2', 'set_plan_week', { p_gym: seed.g1, p_week: addDays(c.week, 14), p_mode: 'repeat', p_page: null }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_plan', { p_gym: seed.g2 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'create_group_plan', { p_gym: seed.g2, p_title: 'Чужой', p_due: null, p_start: c.week, p_page: 5, p_remind: '13:00' }, 'forbidden');
    expect((await planOf(backend, ROLE, seed.g1)).plan!.title).toBe('До Орозо');
  });
});

test.describe(`student-progress · ${ROLE} · Ночь`, () => {
  test.use({ theme: 'night' });
  test('AC-19, AC-24: шторка плана и /plan в теме «Ночь», 390px — без горизонтального скролла', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/students');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await page.getByTestId('plan-button').click();
    await expect(page.getByTestId('plan-sheet')).toBeVisible();
    await expectNoHScroll(page);
    await page.getByTestId('plan-save').click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.getByTestId('plan-weeks')).toBeVisible();
    await expectNoHScroll(page);
    await page.goto(`/progress/${STU}`);
    await expect(page.getByTestId('sprog-tasks')).toBeVisible();
    await expectNoHScroll(page);
    expect((await planOf(backend, ROLE, seed.g1)).plan).not.toBeNull();
  });
});

test.describe(`student-progress · ${ROLE} · недели`, () => {
  test('AC-45, AC-46, AC-53: устаз видит «Недели» с теми же статусами; строка → /progress/<id> → «Карточка ученика»', async ({ page, backend, seed }) => {
    const w = await seedStatusWeek(backend, seed.g1);
    const r = await weekOf(backend, ROLE, seed.g1, w.week);
    expect(r.staff).toBe(true);
    const st = await weekOf(backend, 'student', seed.g1, w.week);
    // Статусы и числа у устаза и ученика совпадают
    const strip = (x: typeof r) => x.students.map((s) => ({ name: s.name, parts: s.parts }));
    expect(strip(r)).toEqual(strip(st));
    await loginAs(page, ROLE, '/progress');
    await expect(page.getByTestId('progress-view').getByRole('button', { name: 'Части' })).toHaveAttribute('aria-pressed', 'true');
    await openWeeks(page);
    await goToWeek(page, w.week);
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Вовремя 1 · ⏱ Позже 1 · ✗ Не дошли 2');
    await expect(page.getByTestId('me-badge')).toHaveCount(0);
    await expectNoHScroll(page);
    await page.getByTestId('week-row').filter({ hasText: ST }).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${STU}$`));
    await page.getByTestId('sprog-card').click();
    await expect(page).toHaveURL(new RegExp(`/students/${STU}$`));
  });

  test('AC-53: group_progress_week чужой группы — forbidden и устазу', async ({ backend, seed }) => {
    await expectRpcError(backend, ROLE, 'group_progress_week', { p_gym: seed.g2 }, 'forbidden');
    await expectRpcError(backend, 'owner2', 'group_progress_week', { p_gym: seed.g1 }, 'forbidden');
  });
});
