// student-progress — ученик (Бакыт Окуучуев): свой прогресс за период, цифры одногруппника, порядок «Больше / Меньше
// всех», план группы (смотрит, не правит), переключатель «План группы» в «Ещё». Спека specs/student-progress.md.
// Числа сверяются с ответом настоящих RPC (student_progress, group_plan) на базе стенда.
import { test, expect, loginAs, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { DAYS_RU, MONTHS, NP, ST, addDays, clock, createPlan, ddmm, dowOf, goToWeek, openWeeks, planOf, rowOf, seedLastWeek, seedStatusWeek, showCurrentPart, sprogOf, weekOf, weekTitle } from './data';

const ROLE = 'student' as const;
const ME = PEOPLE.student.id;
const PEER = PEOPLE.nopage.id;

/** Свои даты через шторку «Свои даты» (AC-7). */
async function pickRange(page: import('@playwright/test').Page, from: string, to: string) {
  await page.getByTestId('sprog-label').click();
  await page.getByTestId('period-from').fill(from);
  await page.getByTestId('period-to').fill(to);
  await page.getByRole('button', { name: 'Показать' }).click();
}
const weekLabel = (today: string) => `${ddmm(addDays(today, -6))} – ${ddmm(today)}`;

test.describe(`student-progress · ${ROLE}`, () => {
  // ---------- Этап 1: вход ----------
  test('AC-1: карточка «Мой прогресс» сразу под «Прогрессом группы» (≥ 48px) → /progress/<свой id>', async ({ page }) => {
    await loginAs(page, ROLE, '/week');
    const card = page.getByTestId('my-progress-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Мой прогресс');
    await expect(card).toContainText('Неделя, месяц или свои даты');
    await expect(card).toContainText('›');
    const box = (await card.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    const gp = (await page.getByTestId('progress-card').boundingBox())!;
    expect(box.y).toBeGreaterThan(gp.y);
    // Ни одной карточки между «Прогрессом группы» и «Моим прогрессом»
    const between = await page.locator('.card').evaluateAll(
      (els, [a, b]) => els.filter((e) => { const y = e.getBoundingClientRect().top; return y > a + 1 && y < b - 1; }).length,
      [gp.y, box.y] as const,
    );
    expect(between).toBe(0);
    await expectNoHScroll(page);
    await card.click();
    await expect(page).toHaveURL(new RegExp(`/progress/${ME}$`));
    await expect(page.getByTestId('sprog-title')).toHaveText('Мой прогресс');
  });

  test('AC-2: строки «Прогресса группы» — кнопки и ведут на /progress/<id>, в том числе своя; «Карточки ученика» нет', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    await expect(page.getByTestId('progress-list').getByRole('button')).toHaveCount(2);
    // В ответе group_progress у ученика теперь есть user_id (меняет GP-17)
    const gp = (await rpc(backend, ROLE, 'group_progress', { p_gym: seed.g1, p_week: null, p_part: null })).data as { students: { user_id: string }[] };
    expect(gp.students.map((s) => s.user_id).sort()).toEqual([ME, PEER].sort());
    await rowOf(page, NP).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEER}$`));
    await expect(page.getByTestId('sprog-title')).toHaveText(`Прогресс · ${NP}`);
    await expect(page.getByTestId('sprog-card')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Карточка ученика' })).toHaveCount(0);
    await page.getByTestId('sprog-back').click();
    await expect(page).toHaveURL(/\/progress$/);
    await rowOf(page, ST).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${ME}$`));
    await expect(page.getByTestId('sprog-title')).toHaveText('Мой прогресс');
  });

  // ---------- Порядок в «Прогрессе группы» ----------
  test('AC-2a, AC-2b: переключатель между итогом и списком; по умолчанию «↑ Меньше всех»; переключение меняет первую строку', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    await showCurrentPart(page, backend, ROLE, seed.g1);
    const order = page.getByTestId('progress-order');
    await expect(order).toBeVisible();
    // progress-catchup AC-1, AC-2: одна подписанная кнопка с текущим порядком — в ряду «Части | Недели» над итогом
    await expect(order).toHaveText('↑ Меньше всех');
    await expect(order).toHaveAttribute('aria-label', 'Порядок списка: меньше всех сверху. Нажмите, чтобы изменить');
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const [sw, sum, list, view] = [await y('progress-order'), await y('progress-summary'), await y('progress-list'), await y('progress-view')];
    expect(sw.y).toBeLessThan(sum.y);
    expect(sum.y).toBeLessThan(list.y);
    expect(Math.abs(sw.y + sw.height / 2 - (view.y + view.height / 2))).toBeLessThan(2);
    expect(sw.height).toBeGreaterThanOrEqual(44);
    // Текущая часть: у Бакыта 3 прочтения, у Нурлана 0 → «Меньше всех»: Нурлан сверху, «Вы» не закрепляется сверху
    const rows = page.getByTestId('progress-row');
    await expect(rows.nth(0)).toContainText(NP);
    await expect(rows.nth(1)).toContainText(ST);
    await order.click();
    await expect(order).toHaveText('↓ Больше всех');
    await expect(rows.nth(0)).toContainText(ST);
    await expect(rows.nth(1)).toContainText(NP);
    await expectNoHScroll(page);
  });

  test('AC-2b: при равных числах имена идут А→Я в обоих режимах', async ({ page, backend, seed }) => {
    // Нурлан дочитывает до тех же 3 прочтений в текущей части — числа равны
    const c = await clock(backend, seed.g1);
    const at = Date.now() - 20_000;
    const ops = [0, 1, 2].map((i) => ({ id: crypto.randomUUID(), op: 'add', kind: 'page', week: c.week, part: c.part, at: at + i * 1000 }));
    expect(JSON.stringify((await rpc(backend, 'nopage', 'sync_reps', { p_ops: ops })).data)).toContain('"ok"');
    await loginAs(page, ROLE, '/progress');
    await showCurrentPart(page, backend, ROLE, seed.g1);
    const rows = page.getByTestId('progress-row');
    const d = (await rpc(backend, ROLE, 'group_progress', { p_gym: seed.g1, p_week: c.week, p_part: c.part })).data as { students: { name: string; days: { read: number; total: number }[] }[] };
    const last = (n: string) => d.students.find((s) => s.name === n)!.days.at(-1)!;
    expect(last(ST).total).toBe(last(NP).total);
    // «за день» — второй ключ: если он тоже равен, порядок по имени (Бакыт раньше Нурлана)
    if (last(ST).read === last(NP).read) {
      await expect(rows.nth(0)).toContainText(ST);
      await expect(page.getByTestId('progress-order')).toHaveText('↑ Меньше всех');
      await page.getByTestId('progress-order').click();
      await expect(page.getByTestId('progress-order')).toHaveText('↓ Больше всех');
      await expect(rows.nth(0)).toContainText(ST);
    } else {
      const lessFirst = last(ST).read < last(NP).read ? ST : NP;
      await expect(rows.nth(0)).toContainText(lessFirst);
    }
  });

  test('AC-2c: выбор хранится в kz.prefs и переживает перезагрузку и смену части; неизвестное значение → «Меньше всех»', async ({ page, backend, seed }) => {
    await seedLastWeek(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    const order = page.getByTestId('progress-order');
    await order.click(); // одна кнопка (progress-catchup AC-2): «↑ Меньше всех» → «↓ Больше всех»
    expect(JSON.parse((await page.evaluate(() => localStorage.getItem('kz.prefs')))!).progressOrder).toBe('most');
    await page.reload();
    await expect(order).toHaveText('↓ Больше всех');
    // Смена части — выбор тот же (общий для дня и «Итога части»)
    await page.getByTestId('part-prev').click();
    await expect(order).toHaveText('↓ Больше всех');
    // Тот же выбор — в списке «Ученики» на экране плана (AC-24)
    await createPlan(backend, seed.g1);
    await page.goto('/plan');
    await expect(page.getByTestId('plan-order').getByRole('button', { name: '↓ Больше всех' })).toHaveAttribute('aria-pressed', 'true');
    // Неизвестное значение → «Меньше всех»
    await page.evaluate(() => localStorage.setItem('kz.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('kz.prefs')!), progressOrder: 'zzz' })));
    await page.goto('/progress');
    await expect(order).toHaveText('↑ Меньше всех');
  });

  test('AC-2a: если списка нет (страница группе не назначена) — переключателя тоже нет', async ({ page }) => {
    await loginAs(page, 'student2', '/progress');
    await expect(page.getByText('Устаз ещё не назначил страницу', { exact: false })).toBeVisible();
    await expect(page.getByTestId('progress-order')).toHaveCount(0);
    await expect(page.getByTestId('progress-row')).toHaveCount(0);
  });

  // ---------- Вид экрана ----------
  test('AC-4, AC-5: «← Назад» — откуда пришли, по прямой ссылке — на «Прогресс группы»; блоки сверху вниз', async ({ page }) => {
    await loginAs(page, ROLE, '/week');
    await page.getByTestId('my-progress-card').click();
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    await page.getByTestId('sprog-back').click();
    await expect(page).toHaveURL(/\/week$/);
    // Прямая ссылка: истории нет — «Назад» ведёт на /progress
    await page.goto(`/progress/${ME}`);
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    const order = [await y('sprog-title'), await y('sprog-preset'), await y('sprog-period'), await y('sprog-tiles'), await y('sprog-chart'), await y('sprog-tasks')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const id of ['sprog-prev', 'sprog-next']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByTestId('sprog-back').click();
    await expect(page).toHaveURL(/\/progress$/);
  });

  test('AC-5, AC-6: «Неделя» по умолчанию — 7 дней до сегодня; ‹ › сдвигают на 7 дней; «Месяц» — календарный', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    await loginAs(page, ROLE, `/progress/${ME}`);
    const preset = page.getByTestId('sprog-preset');
    await expect(preset.getByRole('button', { name: 'Неделя' })).toHaveAttribute('aria-pressed', 'true');
    for (const b of await preset.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const label = page.getByTestId('sprog-label');
    await expect(label).toHaveText(weekLabel(today));
    await expect(page.getByTestId('tile-days')).toHaveText(/из 7$/);
    await expect(page.getByTestId('sprog-next')).toBeDisabled();
    await page.getByTestId('sprog-prev').click();
    await expect(label).toHaveText(weekLabel(addDays(today, -7)));
    await expect(page.getByTestId('sprog-next')).toBeEnabled();
    await page.getByTestId('sprog-next').click();
    await expect(label).toHaveText(weekLabel(today));
    // Месяц: текущий — с 1-го по сегодня, «›» неактивна
    const [y, m, d] = today.split('-').map(Number);
    await preset.getByRole('button', { name: 'Месяц' }).click();
    await expect(label).toHaveText(`${MONTHS[m - 1]} ${y}`);
    await expect(page.getByTestId('tile-days')).toHaveText(new RegExp(` из ${d}$`));
    await expect(page.getByTestId('sprog-next')).toBeDisabled();
    // ‹ — прошлый месяц целиком
    await page.getByTestId('sprog-prev').click();
    const pm = m === 1 ? 12 : m - 1;
    const py = m === 1 ? y - 1 : y;
    const daysIn = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    await expect(label).toHaveText(`${MONTHS[pm - 1]} ${py}`);
    await expect(page.getByTestId('tile-days')).toHaveText(new RegExp(` из ${daysIn}$`));
    await expect(page.getByTestId('sprog-next')).toBeEnabled();
    await expectNoHScroll(page);
  });

  test('AC-6, AC-7: дальше 366 дней «‹» неактивна; «Свои даты» — проверки в интерфейсе и в RPC, при ошибке период не меняется', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    await loginAs(page, ROLE, `/progress/${ME}`);
    const label = page.getByTestId('sprog-label');
    await expect(label).toHaveText(weekLabel(today));
    // «Период» открывает шторку «Свои даты»
    await page.getByTestId('sprog-preset').getByRole('button', { name: 'Период' }).click();
    const sheet = page.getByTestId('period-sheet');
    await expect(sheet).toContainText('Свои даты');
    await expect(sheet.getByText('С', { exact: true })).toBeVisible();
    await expect(sheet.getByText('По', { exact: true })).toBeVisible();
    const err = page.getByTestId('period-error');
    const tryRange = async (from: string, to: string) => {
      await page.getByTestId('period-from').fill(from);
      await page.getByTestId('period-to').fill(to);
      await sheet.getByRole('button', { name: 'Показать' }).click();
    };
    await tryRange(addDays(today, -3), addDays(today, -5));
    await expect(err).toHaveText('Дата начала позже даты окончания');
    await tryRange(addDays(today, -3), addDays(today, 1));
    await expect(err).toHaveText('Дата ещё не наступила');
    await tryRange(addDays(today, -400), addDays(today, -1));
    await expect(err).toHaveText('Не больше 366 дней');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(label).toHaveText(weekLabel(today));
    // Те же проверки в RPC
    await expectRpcError(backend, ROLE, 'student_progress', { p_user: ME, p_from: addDays(today, -3), p_to: addDays(today, -5) }, 'invalid_range');
    await expectRpcError(backend, ROLE, 'student_progress', { p_user: ME, p_from: addDays(today, -3), p_to: addDays(today, 1) }, 'invalid_range');
    await expectRpcError(backend, ROLE, 'student_progress', { p_user: ME, p_from: addDays(today, -400), p_to: addDays(today, -1) }, 'range_too_long');
    await expectRpcError(backend, ROLE, 'student_progress', { p_user: ME, p_from: addDays(today, -367), p_to: addDays(today, -300) }, 'range_too_long');
    // Свои даты у края окна: «‹» неактивна
    await pickRange(page, addDays(today, -366), addDays(today, -360));
    // Год в подписи — только если «С» и «По» в разных годах (как «01.11 – 19.12» в AC-5)
    const [f, t] = [addDays(today, -366), addDays(today, -360)];
    await expect(label).toHaveText(f.slice(0, 4) === t.slice(0, 4) ? `${ddmm(f)} – ${ddmm(t)}` : `${ddmm(f)}.${f.slice(2, 4)} – ${ddmm(t)}.${t.slice(2, 4)}`);
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    await expect(page.getByTestId('sprog-prev')).toBeDisabled();
    await expect(page.getByTestId('sprog-preset').getByRole('button', { name: 'Период' })).toHaveAttribute('aria-pressed', 'true');
    // Даты хранятся до конца сессии и общие для чужого прогресса
    await page.goto(`/progress/${PEER}`);
    await expect(label).toHaveText(new RegExp(`^${ddmm(addDays(today, -366)).replace('.', '\\.')}`));
  });

  // ---------- Что считаем ----------
  test('AC-8: плитки итогов за неделю сеткой в 2 колонки — числа как у сервера', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    const s = await sprogOf(backend, ROLE, ME, addDays(today, -6), today);
    expect(s.page_reads).toBe(3);
    expect(s.goal_reads).toBe(0);
    expect(s.marks_new).toBe(2);
    await loginAs(page, ROLE, `/progress/${ME}`);
    const tile = (k: string) => page.getByTestId(`tile-${k}`);
    await expect(tile('pages')).toContainText('Прочтения страниц');
    await expect(tile('pages')).toContainText('3');
    await expect(tile('goals')).toContainText('Повторения заучивания');
    await expect(tile('goals')).toContainText('0');
    await expect(tile('days')).toContainText('Дни с чтением');
    await expect(tile('days')).toContainText(`${s.days_read} из 7`);
    await expect(tile('ontime')).toContainText('Части вовремя');
    await expect(tile('ontime')).toContainText(`${s.parts_on_time} из ${s.parts_total}`);
    await expect(tile('passed')).toContainText('Сдано устазу');
    await expect(tile('passed')).toContainText(`${s.parts_passed} из ${s.parts_total}`);
    await expect(tile('ayahs')).toContainText('Новые аяты');
    await expect(tile('ayahs')).toContainText(String(s.new_ayahs));
    await expect(tile('marks')).toContainText('Ошибки');
    await expect(tile('marks')).toContainText('отмечено 2 · исправлено 0');
    // 2 колонки: первые две плитки на одной строке
    const [a, b] = [(await tile('pages').boundingBox())!, (await tile('goals').boundingBox())!];
    // У «Позже» под значением — день второй строкой, ячейки разной высоты: сравниваем середины (выровнены по центру строки)
    expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(2);
    expect(b.x).toBeGreaterThan(a.x);
    // Исправленная отметка считается в «исправлено»
    expect((await rpc(backend, 'student', 'set_mark_fixed', { p_mark: seed.markOwn, p_fixed: true })).error).toBeNull();
    expect((await sprogOf(backend, ROLE, ME, addDays(today, -6), today)).marks_fixed).toBe(1);
    await page.reload();
    await expect(tile('marks')).toContainText('отмечено 2 · исправлено 1');
    await expectNoHScroll(page);
  });

  test('AC-9: «Прочтения страниц» + «Повторения заучивания» = student_stats.total; одинаковые плитки у себя, одногруппника и устаза', async ({ page, backend, seed }) => {
    await seedLastWeek(backend, seed.g1);
    const { today } = await clock(backend, seed.g1);
    const [{ first }] = await backend.sql<{ first: string }>(
      `select to_char(min(bishkek_date(read_at)), 'YYYY-MM-DD') first from readings where user_id = $1 and undone_at is null`, [ME]);
    const stats = (await rpc(backend, ROLE, 'student_stats', { p_user: null })).data as { total: number };
    const mine = await sprogOf(backend, ROLE, ME, first, today);
    expect(mine.page_reads + mine.goal_reads).toBe(stats.total);
    expect(mine.page_reads).toBe(33);
    // Тот же период у одногруппника и устаза
    const strip = (s: Record<string, unknown>) => { const { me: _m, full: _f, tasks: _t, server_now: _n, ...rest } = s; return rest; };
    const peer = await sprogOf(backend, 'nopage', ME, first, today);
    const ustaz = await sprogOf(backend, 'ustaz', ME, first, today);
    expect(strip(peer)).toEqual(strip(mine));
    expect(strip(ustaz)).toEqual(strip(mine));
    // На экране — те же числа
    await loginAs(page, ROLE, `/progress/${ME}`);
    await pickRange(page, first, today);
    await expect(page.getByTestId('tile-pages')).toContainText(String(mine.page_reads));
    await expect(page.getByTestId('tile-days')).toContainText(`${mine.days_read} из ${mine.days_total}`);
  });

  test('AC-10: график — столбик на день (≤ 31 дня) или на 7 дней; нажатие показывает подпись; пусто — «За этот период прочтений нет»', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    await loginAs(page, ROLE, `/progress/${ME}`);
    const chart = page.getByTestId('sprog-chart');
    await expect(chart).toContainText('Страница');
    await expect(chart).toContainText('Заучивание');
    const bars = page.getByTestId('sprog-bar');
    await expect(bars).toHaveCount(7);
    await bars.last().click();
    await expect(page.getByTestId('sprog-tip')).toHaveText(`${ddmm(today)}: страница 3, заучивание 0`);
    // Цвета: страница — gold, заучивание — teal
    await expect(bars.last().locator('span.bg-gold')).toHaveCount(1);
    await expect(bars.last().locator('span.bg-teal')).toHaveCount(1);
    // Длиннее 31 дня — столбик на каждые 7 дней от «С»: 60 дней → 9 столбиков
    await pickRange(page, addDays(today, -59), today);
    await expect(bars).toHaveCount(9);
    await bars.first().click();
    await expect(page.getByTestId('sprog-tip')).toHaveText(`${ddmm(addDays(today, -59))} – ${ddmm(addDays(today, -53))}: страница 0, заучивание 0`);
    await expectNoHScroll(page);
    // Две недели назад прочтений не было: «За этот период прочтений нет», плитки по 0
    await page.getByTestId('sprog-preset').getByRole('button', { name: 'Неделя' }).click();
    await page.getByTestId('sprog-prev').click();
    await page.getByTestId('sprog-prev').click();
    await expect(page.getByTestId('sprog-noreads')).toHaveText('За этот период прочтений нет');
    await expect(page.getByTestId('tile-pages')).toContainText('0');
    await expect(page.getByTestId('tile-days')).toContainText('0 из 7');
  });

  test('AC-11, AC-12: «Задания за период» — части с цифрами, отметкой и комментарием, фрагменты со сроком → /hifz/:id; текущая часть не входит', async ({ page, backend, seed }) => {
    const w = await seedLastWeek(backend, seed.g1);
    const { today } = await clock(backend, seed.g1);
    // Свой фрагмент «Ан-Наба 1–5» — со сроком вчера, чтобы попасть в период
    await backend.sql(`update hifz_goals set due_date = bishkek_today() - 1 where id = $1`, [seed.goalOwn]);
    const from = addDays(w.lesson, -1);
    const s = await sprogOf(backend, ROLE, ME, from, today);
    // AC-12: ни одной части, урок которой ещё не начался
    for (const p of s.tasks!.parts) expect(p.lesson_at).toBeLessThanOrEqual(s.server_now);
    expect(s.parts_total).toBe(s.tasks!.parts.length);
    await loginAs(page, ROLE, `/progress/${ME}`);
    await pickRange(page, from, today);
    const tasks = page.getByTestId('sprog-tasks');
    await expect(tasks).toContainText('Задания за период');
    await expect(page.getByTestId('sprog-part')).toHaveCount(s.tasks!.parts.length);
    const part = page.getByTestId('sprog-part').filter({ hasText: 'Стр. 62' });
    await expect(part).toContainText(`${ddmm(w.lesson)} · Часть A · Стр. 62`);
    await expect(part).toContainText('30/30');
    await expect(part).toContainText('✓ вовремя');
    await expect(part).toContainText('Сдал ✓');
    await expect(part).toContainText('Хорошо, без пауз');
    // Новые сверху
    const times = s.tasks!.parts.map((p) => p.lesson_at);
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    const goal = page.getByTestId('sprog-goal');
    await expect(goal).toHaveCount(1);
    await expect(goal).toContainText(`1–5 · до ${ddmm(addDays(today, -1))}`);
    await expect(goal).toContainText(/\d+ повторени/);
    await goal.click();
    await expect(page).toHaveURL(new RegExp(`/hifz/${seed.goalOwn}$`));
  });

  test('AC-11: нет заданий — «За этот период заданий нет»', async ({ page }) => {
    await loginAs(page, ROLE, `/progress/${ME}`);
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    await page.getByTestId('sprog-prev').click();
    await page.getByTestId('sprog-prev').click();
    await expect(page.getByTestId('sprog-tasks')).toContainText('За этот период заданий нет');
  });

  test('AC-13: без сети — последние данные периода с плашкой «Нет сети — данные на ЧЧ:ММ»', async ({ page, backend, context }) => {
    await loginAs(page, ROLE, `/progress/${ME}`);
    await expect(page.getByTestId('tile-pages')).toContainText('3');
    await expect(page.getByTestId('sprog-offline')).toHaveCount(0);
    backend.offline = true;
    await context.setOffline(false);
    await page.reload();
    await expect(page.getByTestId('sprog-offline')).toHaveText(/^Нет сети — данные на \d\d:\d\d$/, { timeout: 20_000 });
    await expect(page.getByTestId('tile-pages')).toContainText('3');
    backend.offline = false;
  });

  test('AC-13: без сети и без данных — «Не удалось загрузить» и «Повторить»', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/week');
    await expect(page.getByTestId('my-progress-card')).toBeVisible();
    backend.offline = true;
    await page.getByTestId('my-progress-card').click();
    await expect(page.getByTestId('sprog-fail')).toContainText('Не удалось загрузить', { timeout: 20_000 });
    backend.offline = false;
    await page.getByRole('button', { name: 'Повторить' }).click();
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
  });

  // ---------- Права ----------
  test('AC-14: одногруппник — только имя и цифры: нет «Заданий за период»; ответ RPC — точный набор ключей', async ({ page, backend, seed }) => {
    await seedLastWeek(backend, seed.g1);
    const { today } = await clock(backend, seed.g1);
    const base = ['chart', 'days_read', 'days_total', 'from', 'full', 'goal_reads', 'marks_fixed', 'marks_new', 'me', 'name', 'new_ayahs', 'page_reads', 'parts_on_time', 'parts_passed', 'parts_total', 'server_now', 'to', 'today'];
    // Ученик смотрит другого — без tasks
    const other = await sprogOf(backend, ROLE, PEER, addDays(today, -13), today);
    expect(Object.keys(other).sort()).toEqual(base);
    expect(other.full).toBe(false);
    const js = JSON.stringify(other);
    // «page» в ответе — только счётчик прочтений по дням графика; номеров страниц, отметок и комментариев нет
    for (const k of ['tg_id', 'username', 'page_a', '"tasks"', '"parts"', 'lesson_at', '"passed"', 'comment', 'word', 'note', 'goals', 'user_id', String(PEOPLE.nopage.tg)]) expect(js).not.toContain(k);
    for (const c of other.chart) expect(Object.keys(c).sort()).toEqual(['date', 'goal', 'page']);
    // Ученик смотрит себя — плюс tasks
    const self = await sprogOf(backend, ROLE, ME, addDays(today, -13), today);
    expect(Object.keys(self).sort()).toEqual([...base, 'tasks'].sort());
    // Одногруппник Бакыта (Нурлан) не видит комментарий устаза и страницы
    const peerView = JSON.stringify(await sprogOf(backend, 'nopage', ME, addDays(today, -13), today));
    expect(peerView).not.toContain('Хорошо, без пауз');
    expect(peerView).not.toContain('Тажвид');
    await loginAs(page, ROLE, `/progress/${PEER}`);
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    await expect(page.getByTestId('sprog-chart')).toBeVisible();
    await expect(page.getByTestId('sprog-tasks')).toHaveCount(0);
    await expect(page.getByText('Задания за период')).toHaveCount(0);
  });

  test('AC-15, AC-17: карточка /students/:id закрыта; чужие строки таблиц — пусто; RPC устаза — forbidden; на экране нет кнопок действий', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `/progress/${PEER}`);
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    for (const name of [/\+1/, /^Отмена/, /Своя страница/, /^Сдал/, /Отметить ошибку/]) await expect(page.getByRole('button', { name })).toHaveCount(0);
    await page.goto(`/students/${PEER}`);
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    // RLS не ослаблен: прямой select чужих строк — пусто
    for (const table of ['readings', 'week_pages', 'hifz_goals', 'word_marks']) {
      const rows = await backend.select({ uid: ME }, table, new URLSearchParams({ select: '*', user_id: `eq.${PEER}` }));
      expect(rows, table).toHaveLength(0);
    }
    await expectRpcError(backend, ROLE, 'group_students', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'assign_page', { p_gym: seed.g1, p_user: PEER, p_page: 5 }, 'forbidden');
  });

  // ---------- Этап 2: план ----------
  test('AC-25: плана нет — /plan «У группы нет плана. Его задаёт устаз», кнопки создания нет; карточки плана на «Неделе» нет', async ({ page }) => {
    await loginAs(page, ROLE, '/plan');
    await expect(page.getByTestId('plan-none')).toContainText('У группы нет плана. Его задаёт устаз');
    await expect(page.getByTestId('plan-create')).toHaveCount(0);
    await page.goto('/week');
    await expect(page.getByTestId('progress-card')).toBeVisible();
    await expect(page.getByTestId('plan-card')).toHaveCount(0);
  });

  test('AC-29: карточка «План группы» первой, выше «Прогресса группы» (≥ 48px): название, «дата будет позже», «Вы: r из P» → /plan', async ({ page, backend, seed }) => {
    await createPlan(backend, seed.g1);
    const pl = await planOf(backend, ROLE, seed.g1);
    const me = pl.state!.students.find((s) => s.me)!;
    await loginAs(page, ROLE, '/week');
    const card = page.getByTestId('plan-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('До Орозо');
    await expect(card).toContainText('дата будет позже');
    await expect(card).toContainText(`Вы: ${me.r} из ${pl.state!.p}`);
    const box = (await card.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.y).toBeLessThan((await page.getByTestId('progress-card').boundingBox())!.y);
    const tops = await page.locator('.card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(box.y - 1);
    await expectNoHScroll(page);
    await card.click();
    await expect(page).toHaveURL(/\/plan$/);
  });

  test('AC-29: план с датой — «до dd.mm» и «Осталось X нед., N − P стр.»', async ({ page, backend, seed }) => {
    const { today } = await clock(backend, seed.g1);
    const due = addDays(today, 60);
    await createPlan(backend, seed.g1, { due });
    const st = (await planOf(backend, ROLE, seed.g1)).state!;
    await loginAs(page, ROLE, '/week');
    const card = page.getByTestId('plan-card');
    await expect(card).toContainText(`до ${ddmm(due)}`);
    await expect(card).toContainText(`Осталось ${st.x} нед., ${st.n! - st.p} стр.`);
  });

  test('AC-24, AC-39: /plan у ученика — недели, «Эта неделя», «Вы: прочитано r из P · сдано s», «Ученики» с переключателем; править нельзя', async ({ page, backend, seed }) => {
    await seedLastWeek(backend, seed.g1);
    const c = await clock(backend, seed.g1);
    await createPlan(backend, seed.g1, { start: addDays(c.week, -7) });
    const pl = await planOf(backend, ROLE, seed.g1);
    const st = pl.state!;
    const me = st.students.find((s) => s.me)!;
    expect(st.first).toBe(62);
    expect(me.r).toBeGreaterThanOrEqual(1); // стр. 62 прочитана (30/30)
    await loginAs(page, ROLE, '/plan');
    await expect(page.getByRole('heading', { name: 'До Орозо' })).toBeVisible();
    await expect(page.getByTestId('plan-headline')).toHaveText('Дата окончания пока не задана');
    await expect(page.getByTestId('plan-total')).toHaveCount(0);
    await expect(page.getByTestId('plan-passed')).toHaveText(`Пройдено группой: ${st.p} страниц`);
    await expect(page.getByTestId('plan-you')).toContainText(`Вы: прочитано ${me.r} из ${st.p} · сдано ${me.s}`);
    // Недели: прошедшая — «✓», текущая — «Эта неделя» и видна, без даты — 8 следующих и «Дальше — +2 …»
    const weeks = page.getByTestId('plan-week');
    await expect(weeks).toHaveCount(st.weeks.length);
    expect(st.weeks.filter((w) => !w.past && !w.current)).toHaveLength(8);
    await expect(weeks.first()).toContainText(/^✓ Вс \d\d\.\d\d → Вс \d\d\.\d\d · Стр\. 62–63/);
    const cur = page.locator('[data-testid="plan-week"][data-current="1"]');
    await expect(cur).toContainText('Эта неделя');
    await expect(cur).toContainText('Стр. 64–65');
    await expect(cur).toBeInViewport();
    await expect(page.getByText('Дальше — +2 страницы каждую неделю')).toBeVisible();
    // Ученики — только цифры, тот же переключатель; «Меньше всех» по умолчанию: Нурлан (r меньше) сверху
    const studs = page.getByTestId('plan-student');
    await expect(page.getByTestId('plan-students')).toContainText('Ученики');
    await expect(studs).toHaveCount(2);
    const nr = st.students.find((s) => s.name === NP)!;
    await expect(studs.filter({ hasText: NP })).toContainText(`${nr.r}/${st.p}`);
    await expect(studs.filter({ hasText: NP })).toContainText(`сдано ${nr.s}`);
    if (nr.r < me.r) {
      await expect(studs.nth(0)).toContainText(NP);
      await page.getByTestId('plan-order').getByRole('button', { name: '↓ Больше всех' }).click();
      await expect(studs.nth(0)).toContainText(ST);
    }
    // AC-39: кнопок правки нет, недели не нажимаются
    await expect(page.getByTestId('plan-edit')).toHaveCount(0);
    await expect(page.getByTestId('plan-delete')).toHaveCount(0);
    await expect(page.getByTestId('plan-weeks').getByRole('button')).toHaveCount(0);
    await expectNoHScroll(page);
    // Строка ученика → /progress/<id>
    await studs.filter({ hasText: NP }).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEER}$`));
  });

  test('AC-31: блок «План группы» внизу прогресса — «прочитано r из P · сдано s», виден и одногруппнику', async ({ page, backend, seed }) => {
    await createPlan(backend, seed.g1);
    const st = (await planOf(backend, ROLE, seed.g1)).state!;
    const peer = st.students.find((s) => s.user_id === PEER)!;
    await loginAs(page, ROLE, `/progress/${PEER}`);
    const blk = page.getByTestId('sprog-plan');
    await expect(blk).toContainText('План группы · До Орозо');
    await expect(blk).toContainText(`прочитано ${peer.r} из ${st.p} · сдано ${peer.s}`);
    const chartY = (await page.getByTestId('sprog-chart').boundingBox())!.y;
    expect((await blk.boundingBox())!.y).toBeGreaterThan(chartY);
    await blk.click();
    await expect(page).toHaveURL(/\/plan$/);
  });

  test('AC-39: создание, правка, удаление плана и правка недель — forbidden', async ({ backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await expectRpcError(backend, ROLE, 'create_group_plan', { p_gym: seed.g1, p_title: 'До Орозо', p_due: null, p_start: c.week, p_page: null, p_remind: '13:00' }, 'forbidden');
    await createPlan(backend, seed.g1);
    await expectRpcError(backend, ROLE, 'update_group_plan', { p_gym: seed.g1, p_title: 'Моё', p_due: null, p_remind: '13:00' }, 'forbidden');
    await expectRpcError(backend, ROLE, 'delete_group_plan', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'set_plan_week', { p_gym: seed.g1, p_week: addDays(c.week, 14), p_mode: 'repeat', p_page: null }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_plan_preview', { p_gym: seed.g1, p_start: c.week, p_page: null, p_due: null }, 'forbidden');
    // Чужой план не видит
    await expectRpcError(backend, ROLE, 'group_plan', { p_gym: seed.g2 }, 'forbidden');
    expect((await planOf(backend, ROLE, seed.g1)).plan!.title).toBe('До Орозо');
  });

  test('AC-36: «Ещё» → «План группы» включён; выключить — notify_plan = false, о новом плане сообщения нет; без «Напоминаний» неактивен', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/more');
    const box = page.getByTestId('plan-reminders');
    await expect(box).toContainText('План группы');
    const sw = box.getByRole('switch');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await backend.sql<{ v: boolean }>(`select notify_plan v from profiles where id = $1`, [ME]))[0].v).toBe(false);
    await createPlan(backend, seed.g1);
    const got = await backend.sql<{ user_id: string }>(`select user_id from notifications where kind = 'hifz_plan_new'`);
    expect(got.map((r) => r.user_id)).toEqual([PEER]);
    // «Напоминания» выключены → «План группы» неактивен
    await backend.sql(`update profiles set notify = false, notify_plan = true where id = $1`, [ME]);
    await page.reload();
    await expect(box.getByRole('switch')).toBeDisabled();
    await expect(box.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    await expectNoHScroll(page);
  });
});

test.describe(`student-progress · ${ROLE} · Ночь, ky`, () => {
  test.use({ theme: 'night' });
  test('AC-5, AC-24: прогресс и план на кыргызском в теме «Ночь» — без горизонтального скролла', async ({ page, backend, seed }) => {
    await createPlan(backend, seed.g1);
    await backend.sql(`update profiles set lang = 'ky' where id = $1`, [ME]);
    await loginAs(page, ROLE, `/progress/${ME}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    await expect(page.getByText('Прочтения страниц')).toHaveCount(0);
    await expect(page.getByText('Мой прогресс')).toHaveCount(0);
    await expectNoHScroll(page);
    await page.goto('/plan');
    await expect(page.getByTestId('plan-weeks')).toBeVisible();
    await expect(page.getByText('Дата окончания пока не задана')).toHaveCount(0);
    await expectNoHScroll(page);
    await page.goto('/progress');
    await expect(page.getByTestId('progress-order')).toBeVisible();
    await expect(page.getByTestId('progress-order')).toContainText('↑');
    await expect(page.getByText('↑ Меньше всех')).toHaveCount(0);
    await expectNoHScroll(page);
  });
});

test.describe(`student-progress · ${ROLE} · Бумага`, () => {
  test.use({ theme: 'paper' });
  test('AC-5: экран прогресса и плана в теме «Бумага», 390px — без горизонтального скролла', async ({ page, backend, seed }) => {
    await createPlan(backend, seed.g1);
    await loginAs(page, ROLE, `/progress/${PEER}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
    await expect(page.getByTestId('sprog-tiles')).toBeVisible();
    await expectNoHScroll(page);
    await page.goto('/plan');
    await expect(page.getByTestId('plan-weeks')).toBeVisible();
    await expectNoHScroll(page);
  });
});

// ---------- Этап 1b: «Прогресс группы» по неделям и статусы частей (AC-45…AC-54) ----------
test.describe(`student-progress · ${ROLE} · недели`, () => {
  test('AC-45: переключатель «Части / Недели» под заголовком (≥ 44px), по умолчанию «Части»; выбор хранится в kz.prefs', async ({ page }) => {
    await loginAs(page, ROLE, '/progress');
    const sw = page.getByTestId('progress-view');
    await expect(page.getByRole('group', { name: 'Вид списка' })).toBeVisible();
    const parts = sw.getByRole('button', { name: 'Части' });
    const weeks = sw.getByRole('button', { name: 'Недели' });
    await expect(parts).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('part-label')).toBeVisible();
    for (const b of [parts, weeks]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Под заголовком; по ширине — всё место ряда, кроме кнопки порядка справа (progress-catchup AC-1)
    const h = (await page.getByRole('heading', { name: 'Прогресс группы' }).boundingBox())!;
    const box = (await sw.boundingBox())!;
    const ob = (await page.getByTestId('progress-order').boundingBox())!;
    expect(box.y).toBeGreaterThan(h.y);
    expect(box.x + box.width).toBeLessThanOrEqual(ob.x);
    expect(box.width + ob.width).toBeGreaterThanOrEqual(330);
    await expectNoHScroll(page);
    await weeks.click();
    await expect(weeks).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('week-label')).toBeVisible();
    await expect(page.getByTestId('part-label')).toHaveCount(0);
    expect(JSON.parse((await page.evaluate(() => localStorage.getItem('kz.prefs')))!).progressView).toBe('weeks');
    await page.reload();
    await expect(sw.getByRole('button', { name: 'Недели' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('week-list')).toBeVisible();
    await expectNoHScroll(page);
    // Неизвестное значение → «Части»
    await page.evaluate(() => localStorage.setItem('kz.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('kz.prefs')!), progressView: 'zzz' })));
    await page.reload();
    await expect(sw.getByRole('button', { name: 'Части' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('AC-46, AC-49, AC-50: прошлая неделя — «‹ dd.mm – dd.mm ›», итог статусов, порядок, строки 48–56px с ячейками A и B', async ({ page, backend, seed }) => {
    const w = await seedStatusWeek(backend, seed.g1);
    const r = await weekOf(backend, ROLE, seed.g1, w.week);
    expect(r.students.map((s) => [s.name, s.parts.A.status, s.parts.B.status])).toEqual([[ST, 'on_time', 'late'], [NP, 'missed', 'missed']]);
    expect(r.students[0].parts.B.reached_on).toBe(w.late);
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await goToWeek(page, w.week);
    await expect(page.getByTestId('week-label')).toHaveText(weekTitle(w.week));
    // Сверху вниз: порядок (в ряду «Части | Недели», progress-catchup AC-1), строка недели, итог, список
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    const order = [await y('progress-order'), await y('week-switch'), await y('week-summary'), await y('week-list')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const id of ['week-prev', 'week-next']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Вовремя 1 · ⏱ Позже 1 · ✗ Не дошли 2');
    // «Меньше всех» по умолчанию: Нурлан (0 дошедших частей) выше Бакыта (2); «Больше всех» — наоборот
    const rows = page.getByTestId('week-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(NP);
    await expect(rows.nth(1)).toContainText(ST);
    const me = page.getByTestId('week-row').filter({ hasText: ST });
    await expect(me.getByTestId('me-badge')).toHaveText('Вы');
    // progress-catchup AC-5: строка в одну линию 48–56px; в ячейке значок статуса и «n/цель», у «Позже» — день второй строкой
    const mh = (await me.boundingBox())!.height;
    expect(mh).toBeGreaterThanOrEqual(48);
    expect(mh).toBeLessThanOrEqual(56);
    await expect(me.getByTestId('week-cell-A')).toHaveAttribute('data-status', 'on_time');
    await expect(me.getByTestId('week-cell-A').getByTestId('week-status')).toHaveText('A ✓ 30/30');
    await expect(me.getByTestId('week-cell-A')).toHaveAttribute('aria-label', 'Часть A: Вовремя, 30 из 30');
    await expect(me.getByTestId('week-cell-B')).toHaveAttribute('data-status', 'late');
    await expect(me.getByTestId('week-cell-B').getByTestId('week-status')).toHaveText('B ⏱ 30/30');
    await expect(me.getByTestId('week-cell-B').getByTestId('week-date')).toHaveText(new RegExp(`^${DAYS_RU[dowOf(w.late)]}\\s${ddmm(w.late).replace('.', '\\.')}$`));
    await expect(me.getByTestId('week-cell-B')).toHaveAttribute('aria-label', `Часть B: Позже, ${DAYS_RU[dowOf(w.late)]} ${ddmm(w.late)}, 30 из 30`);
    const np = page.getByTestId('week-row').filter({ hasText: NP });
    await expect(np.getByTestId('week-cell-A').getByTestId('week-status')).toHaveText('A ✗ 5/30');
    await expect(np.getByTestId('week-cell-A')).toHaveAttribute('aria-label', 'Часть A: Не дошёл, 5 из 30');
    await expect(np.getByTestId('week-cell-B')).toHaveAttribute('data-status', 'missed');
    await expect(np.getByTestId('week-cell-B').getByTestId('week-status')).toHaveText('B ✗ 0/30');
    // Ячейки в одну линию с именем, статус не обрезан
    const [a, b] = [(await me.getByTestId('week-cell-A').boundingBox())!, (await me.getByTestId('week-cell-B').boundingBox())!];
    // У «Позже» под значением — день второй строкой, ячейки разной высоты: сравниваем середины (выровнены по центру строки)
    expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(2);
    for (const st of await page.getByTestId('week-status').all()) {
      expect(await st.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    }
    await page.getByTestId('progress-order').click();
    await expect(page.getByTestId('progress-order')).toHaveText('↓ Больше всех');
    await expect(rows.nth(0)).toContainText(ST);
    await expectNoHScroll(page);
    // Строка открывает прогресс ученика (AC-53, AC-2)
    await np.getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${PEER}$`));
  });

  test('AC-46, AC-49: текущая неделя — часть, урок которой не начался, — «… n/цель» без статуса; итог считает только начавшиеся части', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    const r = await weekOf(backend, ROLE, seed.g1, c.week);
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    // По умолчанию может открыться только что сданная неделя (AC-52) — тогда «›» к текущей
    if ((await page.getByTestId('week-label').textContent()) !== weekTitle(c.week)) await page.getByTestId('week-next').click();
    await expect(page.getByTestId('week-label')).toHaveText(weekTitle(c.week));
    await expect(page.getByTestId('week-next')).toBeDisabled();
    for (const s of r.students) {
      const row = page.getByTestId('week-row').filter({ hasText: s.name });
      for (const pt of ['A', 'B'] as const) {
        const cell = s.parts[pt];
        await expect(row.getByTestId(`week-cell-${pt}`)).toHaveAttribute('data-status', cell.status);
        if (cell.status === 'running') await expect(row.getByTestId(`week-cell-${pt}`).getByTestId('week-status')).toHaveText(`${pt} … ${cell.n}/${s.reps}`); // progress-catchup AC-5: «… 12/30» — Идёт
      }
    }
    // Урок B текущей недели — в будущем всегда
    expect(r.parts.B.done).toBe(false);
    expect(r.students.every((s) => s.parts.B.status === 'running')).toBe(true);
    const started = (['A', 'B'] as const).filter((pt) => r.parts[pt].done).length;
    if (started === 0) await expect(page.getByTestId('week-summary')).toHaveText('Неделя идёт: итоги после урока');
    else {
      const all = r.students.flatMap((s) => (['A', 'B'] as const).filter((pt) => r.parts[pt].done).map((pt) => s.parts[pt].status));
      const k = all.filter((x) => x === 'on_time').length, m = all.filter((x) => x === 'late').length, x = all.filter((v) => v === 'missed').length;
      expect(k + m + x).toBe(r.students.length * started);
      await expect(page.getByTestId('week-summary')).toHaveText(`✓ Вовремя ${k} · ⏱ Позже ${m} · ✗ Не дошли ${x}`);
    }
    await expectNoHScroll(page);
  });

  test('AC-47, AC-52: «Недели» → «Части» — часть B этой недели с «Итогом части» и статусами; «Части» → «Недели» — неделя выбранной части', async ({ page, backend, seed }) => {
    const w = await seedStatusWeek(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await goToWeek(page, w.week);
    await page.getByTestId('progress-view').getByRole('button', { name: 'Части' }).click();
    await expect(page.getByTestId('part-label')).toHaveText(new RegExp(`^Часть B · `));
    await expect(page.getByTestId('lesson-chip')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('progress-summary')).toHaveText('✓ Вовремя 0 · ⏱ Позже 1 · ✗ Не дошли 1');
    await expect(rowOf(page, ST).getByTestId('lesson-mark')).toHaveAttribute('data-status', 'late');
    await expect(rowOf(page, ST).getByTestId('lesson-mark')).toHaveText(new RegExp(`^⏱ Позже · ${DAYS_RU[dowOf(w.late)]}\\s${ddmm(w.late).replace('.', '\\.')}$`));
    await expect(rowOf(page, ST).getByTestId('part-count')).toHaveText(/^30\/30/);
    await expect(rowOf(page, NP).getByTestId('lesson-mark')).toHaveText('✗ Не дошёл');
    await expect(rowOf(page, NP).getByTestId('lesson-mark')).toHaveAttribute('data-status', 'missed');
    await expectNoHScroll(page);
    // Часть A той же недели — «✓ Вовремя»
    await page.getByTestId('part-prev').click();
    await expect(page.getByTestId('part-label')).toHaveText(/^Часть A · /);
    await expect(page.getByTestId('progress-summary')).toHaveText('✓ Вовремя 1 · ⏱ Позже 0 · ✗ Не дошли 1');
    await expect(rowOf(page, ST).getByTestId('lesson-mark')).toHaveText('✓ Вовремя');
    // «Части» → «Недели»: та же неделя
    await page.getByTestId('progress-view').getByRole('button', { name: 'Недели' }).click();
    await expect(page.getByTestId('week-label')).toHaveText(weekTitle(w.week));
  });

  test('AC-48: отменил прочтение после урока — снова «✗ Не дошёл» и n − 1', async ({ page, backend, seed }) => {
    const w = await seedStatusWeek(backend, seed.g1);
    await backend.sql(
      `update readings set undone_at = now() where id = (select id from readings where user_id = $1 and week_start = $2 and part = 'A' order by read_at desc limit 1)`,
      [ME, w.week],
    );
    const r = await weekOf(backend, ROLE, seed.g1, w.week);
    expect(r.students.find((s) => s.me)!.parts.A).toEqual({ n: 29, status: 'missed', reached_on: null });
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await goToWeek(page, w.week);
    const me = page.getByTestId('week-row').filter({ hasText: ST });
    await expect(me.getByTestId('week-cell-A')).toHaveAttribute('data-status', 'missed');
    await expect(me.getByTestId('week-cell-A').getByTestId('week-status')).toHaveText('A ✗ 29/30');
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Вовремя 0 · ⏱ Позже 1 · ✗ Не дошли 3');
  });

  test('AC-51: недели листаются до 8 назад, на самой ранней «‹» неактивна, на текущей — «›»; RPC — out_of_range', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    if ((await page.getByTestId('week-label').textContent()) !== weekTitle(c.week)) await page.getByTestId('week-next').click();
    await expect(page.getByTestId('week-next')).toBeDisabled();
    await goToWeek(page, addDays(c.week, -56));
    await expect(page.getByTestId('week-prev')).toBeDisabled();
    await expect(page.getByTestId('week-next')).toBeEnabled();
    // Самая ранняя неделя: ни страницы группы, ни учеников со страницей — «Устаз не назначал страницу на эту неделю»
    await expect(page.getByTestId('week-nopage')).toHaveText('Устаз не назначал страницу на эту неделю');
    await expect(page.getByTestId('week-list')).toHaveCount(0);
    for (const week of [addDays(c.week, -63), addDays(c.week, 7), '2020-01-05']) {
      const r = await rpc(backend, ROLE, 'group_progress_week', { p_gym: seed.g1, p_week: week });
      expect(r.error, week).toBe('out_of_range');
    }
    expect((await rpc(backend, ROLE, 'group_progress_week', { p_gym: seed.g1, p_week: addDays(c.week, -56) })).error).toBeNull();
    // Вид «Части» — тоже 16 частей: самая ранняя часть 8 недель назад доступна, раньше — out_of_range
    expect((await rpc(backend, ROLE, 'group_progress', { p_gym: seed.g1, p_week: addDays(c.week, -63), p_part: 'B' })).error).toBe('out_of_range');
  });

  test('AC-52: при открытии «Недели» — текущая неделя, в воскресенье после начала урока — только что сданная', async ({ page, backend, seed }) => {
    const c = await clock(backend, seed.g1);
    const [{ justDone }] = await backend.sql<{ justDone: boolean }>(
      `select now() >= hifz_part_end($1, $2::date - 7, 'B') and bishkek_date(hifz_part_end($1, $2::date - 7, 'B')) = bishkek_today() "justDone"`,
      [seed.g1, c.week],
    );
    const expected = justDone ? addDays(c.week, -7) : c.week;
    expect((await weekOf(backend, ROLE, seed.g1)).week_start).toBe(expected);
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await expect(page.getByTestId('week-label')).toHaveText(weekTitle(expected));
  });

  test('AC-53: ученику в ответе — только n, цель, статус, дата и user_id; чужая группа — forbidden', async ({ backend, seed }) => {
    const w = await seedStatusWeek(backend, seed.g1);
    const r = await weekOf(backend, ROLE, seed.g1, w.week);
    expect(r.staff).toBe(false);
    for (const s of r.students) {
      expect(Object.keys(s).sort()).toEqual(['me', 'name', 'parts', 'reps', 'user_id']);
      for (const pt of ['A', 'B'] as const) expect(Object.keys(s.parts[pt]).sort()).toEqual(['n', 'reached_on', 'status']);
    }
    const js = JSON.stringify(r.students);
    for (const k of ['page', 'tg_id', 'personal', 'passed', 'comment', 'read_at', 'reached_at']) expect(js).not.toContain(k);
    // Дата без времени
    expect(r.students.find((s) => s.me)!.parts.B.reached_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // «Итог части» по частям: lesson ученика — read, reached, status, reached_on
    const gp = (await rpc(backend, ROLE, 'group_progress', { p_gym: seed.g1, p_week: w.week, p_part: 'B' })).data as { students: { lesson: Record<string, unknown> }[] };
    for (const s of gp.students) expect(Object.keys(s.lesson).sort()).toEqual(['reached', 'reached_on', 'read', 'status']);
    await expectRpcError(backend, ROLE, 'group_progress_week', { p_gym: seed.g2 }, 'forbidden');
  });

  test('AC-46: ученик со своей страницей виден в «Неделях» и без страницы группы', async ({ page, backend, seed }) => {
    expect((await rpc(backend, 'owner2', 'assign_page', { p_gym: seed.g2, p_user: PEOPLE.student2.id, p_page: 10 })).error).toBeNull();
    const r = await weekOf(backend, 'student2', seed.g2);
    expect(r.group_assigned).toBe(false);
    await loginAs(page, 'student2', '/progress');
    await openWeeks(page);
    await expect(page.getByTestId('week-row')).toHaveCount(r.students.length);
    await expect(page.getByTestId('week-row').first()).toContainText(PEOPLE.student2.name);
    await expect(page.getByTestId('week-nopage')).toHaveCount(0);
  });
});

test.describe(`student-progress · ${ROLE} · недели · Ночь, ky`, () => {
  test.use({ theme: 'night' });
  test('AC-45, AC-46: «Апталар» на кыргызском в теме «Ночь» — статусы не обрезаны, без горизонтального скролла', async ({ page, backend, seed }) => {
    const w = await seedStatusWeek(backend, seed.g1);
    await backend.sql(`update profiles set lang = 'ky' where id = $1`, [ME]);
    await loginAs(page, ROLE, '/progress');
    await page.getByTestId('progress-view').getByRole('button', { name: 'Апталар' }).click();
    const label = page.getByTestId('week-label');
    // Без слова «Апта» (progress-catchup AC-1): вид уже выбран переключателем
    await expect(label).toHaveText(/^\d\d\.\d\d – \d\d\.\d\d$/);
    const title = `${ddmm(w.week)} – ${ddmm(addDays(w.week, 7))}`;
    for (let i = 0; i < 4 && (await label.textContent()) !== title; i++) {
      const before = await label.textContent();
      await page.getByTestId('week-prev').click();
      await expect(label).not.toHaveText(before!);
    }
    await expect(label).toHaveText(title);
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Убагында 1 · ⏱ Кечигип 1 · ✗ Жеткен жок 2');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    for (const st of await page.getByTestId('week-status').all()) expect(await st.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await expectNoHScroll(page);
  });
});
