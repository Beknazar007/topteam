// progress-catchup — владелец группы «Стенд Медресе» (Азамат Владелецов): всё как у устаза.
// Спека specs/progress-catchup.md. Плюс удалённый из группы ученик (удаляет владелец).
import { test, expect, loginAs, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { goToWeek, openWeeks, partReads, seedPast, syncOp } from './data';

const ROLE = 'owner' as const;
const STU = PEOPLE.student.id;

test.describe(`progress-catchup · ${ROLE}`, () => {
  test('AC-1, AC-6: компактная шапка; у владельца кнопок «Дочитать» нет ни в «Неделях», ни в карточке ученика', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    await expect(page.getByText('Кто сколько прочитал')).toHaveCount(0);
    await expect(page.getByTestId('progress-order')).toHaveText('↑ Меньше всех');
    await openWeeks(page);
    await goToWeek(page, w.w1);
    await expect(page.getByTestId('week-row')).toHaveCount(2);
    await expect(page.getByTestId('catch-up-week')).toHaveCount(0);
    await expectNoHScroll(page);
    await page.goto(`/students/${STU}`);
    await expect(page.getByTestId('past-status-A').filter({ hasText: 'Не дошёл' })).toHaveText('A ✗ Не дошёл · 22/30');
    await expect(page.getByRole('button', { name: /Дочитать/ })).toHaveCount(0);
  });

  test('AC-15: владелец не дочитывает за ученика — forbidden; удалённый из группы — forbidden на запись и на недели', async ({ backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    expect(await syncOp(backend, ROLE, 'add', w.w1, 'A')).toBe('forbidden');
    await expectRpcError(backend, ROLE, 'student_reading_weeks', {}, 'forbidden');
    await expectRpcError(backend, ROLE, 'student_week_at', { p_week: w.w1 }, 'forbidden');
    // Нурлан удалён из группы: его прошлая неделя w1 больше недоступна
    expect(await syncOp(backend, 'nopage', 'add', w.w1, 'A')).toBe('ok');
    expect((await rpc(backend, ROLE, 'remove_member', { p_gym: seed.g1, p_user: PEOPLE.nopage.id })).error).toBeNull();
    expect(await syncOp(backend, 'nopage', 'add', w.w1, 'A')).toBe('forbidden');
    await expectRpcError(backend, 'nopage', 'student_reading_weeks', {}, 'forbidden');
    await expectRpcError(backend, 'nopage', 'student_week_at', { p_week: w.w1 }, 'forbidden');
    expect((await partReads(backend, 'nopage', w.w1, 'A')).n).toBe(6);
  });
});
