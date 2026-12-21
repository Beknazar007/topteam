// progress-catchup — устаз группы «Стенд Медресе» (Айгерим Устазова). Спека specs/progress-catchup.md.
// Устаз видит компактный «Прогресс группы» и статусы «Позже · дата», но не дочитывает за ученика и не видит «Дочитать».
import { test, expect, loginAs, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { NP, ST, ddmm, goToWeek, openWeeks, partReads, range, reads, seedPast, sp, syncOp } from './data';

const ROLE = 'ustaz' as const;
const STU = PEOPLE.student.id;

test.describe(`progress-catchup · ${ROLE}`, () => {
  test('AC-1, AC-2, AC-3, AC-4: шапка устаза — без подзаголовка, «Части | Недели» и кнопка порядка в одном ряду; «Недели» ≤ 180px', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    await expect(page.getByTestId('progress-title')).toHaveText('Прогресс группы');
    await expect(page.getByText('Кто сколько прочитал')).toHaveCount(0);
    const order = page.getByTestId('progress-order');
    await expect(page.getByTestId('progress-head').getByTestId('progress-order')).toBeVisible();
    await openWeeks(page);
    await goToWeek(page, w.w1);
    // Нурлан (0 дошедших) — сверху при «Меньше всех»; одно нажатие — Бакыт сверху
    await expect(page.getByTestId('week-row').first()).toContainText(NP);
    await order.click();
    await expect(order).toHaveText('↓ Больше всех');
    await expect(page.getByTestId('week-row').first()).toContainText(ST);
    // AC-4: без кнопки «Дочитать» итог — одна строка 13px
    const sum = page.getByTestId('week-summary');
    await expect(sum).toHaveText('✓ Вовремя 1 · ⏱ Позже 0 · ✗ Не дошли 3');
    expect((await sum.boundingBox())!.height).toBeLessThan(24);
    const t0 = (await page.getByTestId('progress-title').boundingBox())!.y;
    const r0 = (await page.getByTestId('week-row').first().boundingBox())!.y;
    expect(r0 - t0).toBeLessThanOrEqual(180);
    await expectNoHScroll(page);
  });

  test('AC-6, AC-16: у устаза кнопки «Дочитать» нет; дочитанная часть — «⏱ Позже · дата» в «Неделях»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await reads(backend, seed.g1, 'student', w.w1, 'A', 8, 'after'); // Бакыт дочитал A на следующий день после урока
    const [{ d: day }] = await backend.sql<{ d: string }>(
      `select to_char(bishkek_date(hifz_part_end($1, $2::date, 'A') + interval '16 hours'), 'YYYY-MM-DD') d`,
      [seed.g1, w.w1],
    );
    const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
    const dayLabel = `${DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${ddmm(day)}`;
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await goToWeek(page, w.w1);
    await expect(page.getByTestId('week-label')).toHaveText(range(w.w1));
    // У Нурлана две «✗» — но у устаза кнопки нет
    await expect(page.getByTestId('catch-up-week')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Дочитать/ })).toHaveCount(0);
    const st = page.getByTestId('week-row').filter({ hasText: ST });
    await expect(st.getByTestId('week-cell-A')).toHaveAttribute('data-status', 'late');
    await expect(st.getByTestId('week-cell-A').getByTestId('week-date')).toHaveText(sp(dayLabel));
    await expect(st.getByTestId('week-cell-A')).toHaveAttribute('aria-label', `Часть A: Позже, ${dayLabel}, 30 из 30`);
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Вовремя 1 · ⏱ Позже 1 · ✗ Не дошли 2');
  });

  test('AC-15: устаз не жмёт +1 и не отменяет за ученика, не читает недели «Чтения» — forbidden', async ({ backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    expect(await syncOp(backend, ROLE, 'add', w.w1, 'A')).toBe('forbidden');
    expect(await syncOp(backend, ROLE, 'undo', w.w1, 'A')).toBe('forbidden');
    await expectRpcError(backend, ROLE, 'student_reading_weeks', {}, 'forbidden');
    await expectRpcError(backend, ROLE, 'student_week_at', { p_week: w.w1 }, 'forbidden');
    expect((await partReads(backend, 'student', w.w1, 'A')).n).toBe(22);
    // RLS readings и week_pages не ослаблена: политик на запись нет — только RPC
    const pol = await backend.sql<{ cmd: string }>(`select cmd from pg_policies where tablename in ('readings', 'week_pages')`);
    expect(pol.map((x) => x.cmd).sort()).toEqual(['SELECT', 'SELECT']);
  });

  test('AC-17: карточка ученика — «Прошлые недели» со статусом каждой части, без кнопок «Дочитать»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, `/students/${STU}`);
    const missedA = page.getByTestId('past-status-A').filter({ hasText: 'Не дошёл' });
    await expect(missedA).toHaveText('A ✗ Не дошёл · 22/30');
    await expect(page.getByTestId('past-parts').filter({ has: missedA }).getByTestId('past-status-B')).toHaveText('B ✓ Вовремя');
    await expect(page.getByTestId('past-status-B').filter({ hasText: 'Не дошёл' })).toHaveText('B ✗ Не дошёл · 10/30');
    await expect(page.getByTestId('catch-up-A')).toHaveCount(0);
    await expect(page.getByTestId('catch-up-B')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Дочитать/ })).toHaveCount(0);
    await expectNoHScroll(page);
  });

  test('AC-18: «Задания за период» ученика у устаза — «⏱ позже · dd.mm» и «✗ не дошёл»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await reads(backend, seed.g1, 'student', w.w1, 'A', 8, 'after');
    const [{ d: day }] = await backend.sql<{ d: string }>(
      `select to_char(bishkek_date(hifz_part_end($1, $2::date, 'A') + interval '16 hours'), 'YYYY-MM-DD') d`,
      [seed.g1, w.w1],
    );
    await loginAs(page, ROLE, `/progress/${STU}`);
    await page.getByTestId('sprog-label').click();
    await page.getByTestId('period-from').fill(w.w3);
    await page.getByTestId('period-to').fill(w.today);
    await page.getByRole('button', { name: 'Показать' }).click();
    const part = (pg: number) => page.getByTestId('sprog-part').filter({ hasText: `Стр. ${pg}` });
    await expect(part(62)).toContainText(sp(`⏱ позже · ${ddmm(day)}`));
    await expect(part(59)).toContainText('✗ не дошёл');
    await expect(part(63)).toContainText('✓ вовремя');
  });

  test('AC-20: дочитывание не ставит «Сдал»; окно отметки не продлевается — неделя старше следующей → verdict_closed', async ({ backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    // Дочитаны w1 A и w3 B
    await reads(backend, seed.g1, 'student', w.w1, 'A', 8, 'after');
    await reads(backend, seed.g1, 'student', w.w3, 'B', 20, 'after');
    const rows = await backend.sql<{ a: boolean | null; b: boolean | null }>(`select a_passed a, b_passed b from week_pages where user_id = $1 and week_start in ($2, $3)`, [STU, w.w1, w.w3]);
    for (const r of rows) expect(r).toEqual({ a: null, b: null });
    // Прошлая неделя (cur−7) — ещё можно; w3 (cur−21) — окно закрыто
    const ok = await rpc(backend, ROLE, 'set_part_verdict', { p_gym: seed.g1, p_user: STU, p_week: w.w1, p_part: 'A', p_passed: true, p_comment: null });
    expect(ok.error).toBeNull();
    await expectRpcError(backend, ROLE, 'set_part_verdict', { p_gym: seed.g1, p_user: STU, p_week: w.w3, p_part: 'B', p_passed: true, p_comment: null }, 'verdict_closed');
  });
});
