// group-progress — устаз (Айгерим Устазова) и владелец группы: вход с «Учеников», итог к уроку, переход в карточку
// ученика (GP-2, GP-9, GP-12, GP-21, GP-22). Спека specs/group-progress.md.
import { test, expect, loginAs, switchUser, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { NP, ST, openCurrent, openPrev, progressOf, rowOf, seedPrevPart } from './data';

const ROLE = 'ustaz' as const;

test.describe(`group-progress · ${ROLE}`, () => {
  test('GP-2: кнопка «Прогресс группы» под страницей группы на «Ученики» (≥ 48px) → /progress; вкладка «Прогресс» в меню', async ({ page }) => {
    await loginAs(page, ROLE, '/students');
    const btn = page.getByTestId('progress-button');
    await expect(btn).toBeVisible();
    await expect(btn).toContainText('Прогресс группы');
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    expect((await btn.boundingBox())!.y).toBeGreaterThan((await page.getByTestId('group-page').boundingBox())!.y);
    await btn.click();
    await expect(page).toHaveURL(/\/progress$/);
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    // Устаз — не ученик: метки «Вы» нет ни у кого, его самого в списке нет
    await expect(page.getByTestId('me-badge')).toHaveCount(0);
    await expect(page.getByText(PEOPLE.ustaz.name)).toHaveCount(0);
    await expect(page.getByText(PEOPLE.owner.name)).toHaveCount(0);
    await expectNoHScroll(page);
    // «Назад» нет: у устаза «Прогресс» — вкладка меню вместо «Мусхафа»
    await expect(page.getByTestId('progress-back')).toHaveCount(0);
    const nav = page.getByRole('navigation').last();
    for (const tab of ['Ученики', 'Прогресс', 'Группа', 'Ещё']) await expect(nav.getByRole('link', { name: new RegExp(tab) })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Мусхаф/ })).toHaveCount(0);
    await nav.getByRole('link', { name: /Ученики/ }).click();
    await expect(page).toHaveURL(/\/students$/);
    await nav.getByRole('link', { name: /Прогресс/ }).click();
    await expect(page).toHaveURL(/\/progress$/);
  });

  test('GP-9, GP-12 (изменены student-progress AC-47, AC-49): итог части — статусы «✓ Вовремя» / «✗ Не дошёл», без колонки дня; строка статусов', async ({ page, backend, seed }) => {
    await seedPrevPart(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    const prev = await openPrev(page, backend, ROLE, seed.g1);
    expect(prev.lesson_done).toBe(true);
    await expect(page.getByTestId('lesson-chip')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('progress-summary')).toHaveText('✓ Вовремя 1 · ⏱ Позже 0 · ✗ Не дошли 1');
    // По умолчанию «↑ Меньше всех» (student-progress AC-2a): Нурлан (5) выше Бакыта (30)
    const rows = page.getByTestId('progress-row');
    await expect(rows.nth(0)).toContainText(NP);
    await expect(rows.nth(0).getByTestId('lesson-mark')).toHaveText('✗ Не дошёл');
    await expect(rows.nth(0).getByTestId('lesson-mark')).toHaveAttribute('data-status', 'missed');
    await expect(rows.nth(0).getByTestId('part-count')).toHaveText('5/30');
    await expect(rows.nth(1)).toContainText(ST);
    await expect(rows.nth(1).getByTestId('lesson-mark')).toHaveText('✓ Вовремя');
    await expect(rows.nth(1).getByTestId('lesson-mark')).toHaveAttribute('data-status', 'on_time');
    await expect(rows.nth(1).getByTestId('part-count')).toHaveText('30/30');
    await expect(page.getByTestId('day-count')).toHaveCount(0);
    // Итог = снимок на начало урока, как в сообщении бота (hifz_chat_roster на том же t_cut)
    const roster = await backend.sql<{ name: string; cnt: number }>(
      `select name, cnt from hifz_chat_roster($1, $2::date, $3, hifz_part_end($1, $2::date, $3), null)`,
      [seed.g1, prev.week_start, prev.part],
    );
    for (const r of roster) expect(prev.students.find((s) => s.name === r.name)!.lesson!.read).toBe(Number(r.cnt));
    await expectNoHScroll(page);
  });

  test('GP-21 (изменён student-progress AC-2): строка ученика → /progress/<id>, оттуда «Карточка ученика» → /students/<id>; user_id есть у всех', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    const p = await progressOf(backend, ROLE, seed.g1);
    expect(p.staff).toBe(true);
    expect(p.students.map((s) => s.user_id).sort()).toEqual([PEOPLE.student.id, PEOPLE.nopage.id].sort());
    // user_id теперь отдаётся и ученику (меняет GP-17)
    const st = await progressOf(backend, 'student', seed.g1);
    expect(st.students.map((s) => s.user_id).sort()).toEqual([PEOPLE.student.id, PEOPLE.nopage.id].sort());
    await expect(page.getByTestId('progress-list').getByRole('button')).toHaveCount(2);
    await rowOf(page, ST).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEOPLE.student.id}$`));
    await page.getByRole('button', { name: 'Карточка ученика' }).click();
    await expect(page).toHaveURL(new RegExp(`/students/${PEOPLE.student.id}$`));
  });

  test('GP-4, GP-13: текущая часть у устаза — те же цифры, что у ученика; «Итог части» неактивен до урока', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    const cur = await openCurrent(page, backend, ROLE, seed.g1);
    const st = await progressOf(backend, 'student', seed.g1, { week: cur.week_start, part: cur.part });
    for (const r of st.students) {
      const d = r.days[r.days.length - 1];
      await expect(rowOf(page, r.name).getByTestId('part-count')).toHaveText(`${d.total}/${r.reps}${d.total >= r.reps ? ' ✓' : ''}`);
      await expect(rowOf(page, r.name).getByTestId('day-count')).toHaveText(`${d.read}/${d.norm}${!d.goal && d.done ? ' ✓' : ''}`);
    }
    await expect(page.getByTestId('lesson-soon')).toBeVisible();
  });

  test('GP-21 (изменён student-progress AC-2): владелец группы видит то же, строка → /progress/<id> → «Карточка ученика»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    await switchUser(page, 'owner', '/students');
    await page.getByTestId('progress-button').click();
    await expect(page).toHaveURL(/\/progress$/);
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    expect((await progressOf(backend, 'owner', seed.g1)).staff).toBe(true);
    await rowOf(page, NP).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEOPLE.nopage.id}$`));
    await page.getByRole('button', { name: 'Карточка ученика' }).click();
    await expect(page).toHaveURL(new RegExp(`/students/${PEOPLE.nopage.id}$`));
  });

  test('GP-22: прогресс чужой группы — forbidden', async ({ backend, seed }) => {
    await expectRpcError(backend, ROLE, 'group_progress', { p_gym: seed.g2 }, 'forbidden');
    await expectRpcError(backend, 'owner2', 'group_progress', { p_gym: seed.g1 }, 'forbidden');
  });
});

test.describe(`group-progress · ${ROLE} · Ночь`, () => {
  test.use({ theme: 'night' });
  test('GP-3: тема «Ночь», 390px — без горизонтального скролла', async ({ page }) => {
    await loginAs(page, ROLE, '/students');
    await page.getByTestId('progress-button').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    await expectNoHScroll(page);
  });
});
