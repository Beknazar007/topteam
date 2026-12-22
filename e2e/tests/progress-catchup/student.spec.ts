// progress-catchup — ученик (Бакыт Окуучуев). Спека specs/progress-catchup.md: компактный «Прогресс группы» (AC-1…AC-7)
// и дочитывание прошлых недель на «Чтении» (AC-8…AC-22). Прошлые недели — seedPast (data.ts): w1 (A 22/30 ✗, B ✓),
// w2 — до вступления, w3 (A ✓, B 10/30 ✗) — самая ранняя, w4 — импортированная.
import type { Page } from '@playwright/test';
import { test, expect, loginAs, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import {
  DAYS_KY, DAYS_RU, NP, ST, addDays, clock, ddmm, dowOf, fakeWeek, goToWeek, openParts, openWeeks, partReads, plus, range, reads,
  seedPast, sp, syncOp, undoBtn, weekRow,
} from './data';

const ROLE = 'student' as const;
const ME = PEOPLE[ROLE].id;
const READY = 'Мааша Аллах! Страница готова. Покажи устазу';
const nameCount = (n: number) => new RegExp(`(^|\\D)${n} / 30$`);
/** Нажать +1 n раз (защита от двойного нажатия — 300 мс, AC-23 hifz: ждём её, а не элемент). */
async function tap(page: Page, n: number) {
  for (let i = 0; i < n; i++) {
    await plus(page).click();
    await page.waitForTimeout(330);
  }
}
const lateDay = (today: string, days = DAYS_RU) => `${days[dowOf(today)]} ${ddmm(today)}`;

test.describe(`progress-catchup · ${ROLE}`, () => {
  // ---------- Часть 1: компактный «Прогресс группы» ----------
  test('AC-1, AC-2, AC-7: шапка — заголовок 24px без подзаголовка, «Части | Недели» и одна кнопка порядка в ряду 44px; порядок меняет первую строку и сохраняется', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    const title = page.getByTestId('progress-title');
    await expect(title).toHaveText('Прогресс группы');
    expect(await title.evaluate((e) => getComputedStyle(e).fontSize)).toBe('24px'); // общая шапка экранов (решение 2026-12-22), было 22px
    expect((await title.boundingBox())!.height).toBeLessThan(40); // одна строка
    await expect(page.getByText('Кто сколько прочитал')).toHaveCount(0);
    const head = page.getByTestId('progress-head');
    const order = page.getByTestId('progress-order');
    await expect(head.getByTestId('progress-view')).toBeVisible();
    await expect(head.getByTestId('progress-order')).toBeVisible();
    const hb = (await head.boundingBox())!;
    expect(hb.height).toBeGreaterThanOrEqual(44);
    expect(hb.height).toBeLessThanOrEqual(46);
    expect((await order.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Переключатель — слева на всё оставшееся место, кнопка порядка — справа
    const vb = (await head.getByTestId('progress-view').boundingBox())!;
    const ob = (await order.boundingBox())!;
    expect(vb.x).toBeLessThan(ob.x);
    expect(ob.x + ob.width).toBeGreaterThan(hb.x + hb.width - 2);
    // Одна кнопка с текущим порядком; отдельного ряда «↓ Больше всех / ↑ Меньше всех» нет
    await expect(order).toHaveText('↑ Меньше всех');
    await expect(order).toHaveAttribute('aria-label', 'Порядок списка: меньше всех сверху. Нажмите, чтобы изменить');
    await expect(page.getByRole('button', { name: /Больше всех/ })).toHaveCount(0);
    // AC-7: строка «Частей» прежняя (ProgressRow), лента дней на месте
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    await expect(page.getByTestId('day-chips')).toBeVisible();
    // «Недели»: «‹ dd.mm – dd.mm ›» без слова «Неделя»
    await openWeeks(page);
    await expect(page.getByTestId('week-label')).toHaveText(range(w.cur));
    await goToWeek(page, w.w1);
    // Нурлан — 0 дошедших частей, Бакыт — 1: «Меньше всех» — Нурлан сверху
    const rows = page.getByTestId('week-row');
    await expect(rows.first()).toContainText(NP);
    await order.click();
    await expect(order).toHaveText('↓ Больше всех');
    await expect(order).toHaveAttribute('aria-label', 'Порядок списка: больше всех сверху. Нажмите, чтобы изменить');
    await expect(rows.first()).toContainText(ST);
    await page.reload();
    await expect(page.getByTestId('progress-order')).toHaveText('↓ Больше всех');
    await expectNoHScroll(page);
  });

  test('AC-4: строка итога одной строкой (ru, и рядом с «⏱ Дочитать») — «✓ Вовремя k · ⏱ Позже m · ✗ Не дошли x», в «Частях» — «Норму выполнили: k из n»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    await expect(page.getByTestId('progress-summary')).toHaveText(/^(Норму выполнили: \d+ из 2|✓ Вовремя \d+ · ⏱ Позже \d+ · ✗ Не дошли \d+)$/);
    await openWeeks(page);
    // Текущая неделя: пока ни один урок не начался — «Неделя идёт: итоги после урока»
    const cur = (await rpc(backend, ROLE, 'group_progress_week', { p_gym: seed.g1, p_week: null })).data as { parts: Record<'A' | 'B', { done: boolean }> };
    if (!cur.parts.A.done) await expect(page.getByTestId('week-summary')).toHaveText('Неделя идёт: итоги после урока');
    else await expect(page.getByTestId('week-summary')).toHaveText(/^✓ Вовремя \d+ · ⏱ Позже \d+ · ✗ Не дошли \d+$/);
    await goToWeek(page, w.w1);
    // w1: Бакыт A ✗, B ✓; Нурлан A ✗, B ✗
    const sum = page.getByTestId('week-summary');
    await expect(sum).toHaveText('✓ Вовремя 1 · ⏱ Позже 0 · ✗ Не дошли 3');
    expect(await sum.evaluate((e) => getComputedStyle(e).fontSize)).toBe('13px');
    // У Бакыта в w1 есть «✗» — справа в строке итога «⏱ Дочитать» (AC-6); итог на ru всё равно в одну строку (AC-4)
    await expect(page.getByTestId('catch-up-week')).toBeVisible();
    expect((await sum.boundingBox())!.height, 'строка итога рядом с «⏱ Дочитать»').toBeLessThan(24); // одна строка 13px
  });

  test('AC-6: «⏱ Дочитать» в строке итога прошлой недели с «✗ Не дошёл» → «Чтение» на первой недочитанной части; на текущей неделе кнопки нет', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await expect(page.getByTestId('week-label')).toHaveText(range(w.cur));
    await expect(page.getByTestId('catch-up-week')).toHaveCount(0);
    await goToWeek(page, w.w1);
    const btn = page.getByTestId('catch-up-week');
    await expect(btn).toHaveText('⏱ Дочитать');
    await expect(btn).toHaveAccessibleName(sp(`Дочитать неделю ${range(w.w1)}`));
    const bb = (await btn.boundingBox())!;
    expect(bb.height).toBeGreaterThanOrEqual(44);
    expect(bb.width).toBeGreaterThanOrEqual(44);
    // Справа в строке итога, на одной высоте с итогом
    const sb = (await page.getByTestId('week-summary').boundingBox())!;
    expect(bb.x).toBeGreaterThan(sb.x + sb.width - 1);
    expect(Math.abs(bb.y + bb.height / 2 - (sb.y + sb.height / 2))).toBeLessThan(12);
    await btn.click();
    await expect(page).toHaveURL(new RegExp(`/\\?week=${w.w1}&part=A$`));
    await expect(page.getByTestId('past-banner')).toBeVisible();
    // w3: A вовремя, B ✗ → первая недочитанная — B
    await page.goto('/progress');
    await openWeeks(page);
    await goToWeek(page, w.w3);
    await page.getByTestId('catch-up-week').click();
    await expect(page).toHaveURL(new RegExp(`/\\?week=${w.w3}&part=B$`));
    await expect(page.getByTestId('parts-toggle')).toContainText('Стр. 59');
  });

  // AC-3 и AC-5 — на подменённом ответе group_progress_week: 10 учеников, все статусы. Обе темы, ru и ky.
  for (const v of [
    { theme: 'paper' as const, lang: 'ru' as const, weeks: 'Недели', parts: 'Части', btn: '⏱ Дочитать', days: DAYS_RU },
    { theme: 'night' as const, lang: 'ky' as const, weeks: 'Апталар', parts: 'Бөлүктөр', btn: '⏱ Бүтүрүү', days: DAYS_KY },
  ]) {
    test.describe(`тема ${v.theme}, ${v.lang}`, () => {
      test.use({ theme: v.theme });
      test(`AC-3, AC-5: 390×844 (${v.theme}, ${v.lang}) — шапка «Недель» ≤ 180px с «${v.btn}», ≥ 7 строк из 10 видны, строки 48–56px, ячейки ровными колонками, «Части» ≤ 250px`, async ({ page, backend, seed }) => {
        await backend.sql(`update profiles set lang = $2 where id = $1`, [ME, v.lang]);
        const { week } = await clock(backend, seed.g1);
        const fw = addDays(week, -7);
        const fake = fakeWeek(fw, 10, { name: ST, missed: true });
        await page.route('**/rest/v1/rpc/group_progress_week', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fake) }));
        await loginAs(page, ROLE, '/progress');
        await expect(page.locator('html')).toHaveAttribute('data-theme', v.theme);
        // «Части» (настоящие данные): от заголовка до первой строки — не больше 250px
        const title = page.getByTestId('progress-title');
        await expect(page.getByTestId('progress-row').first()).toBeVisible();
        const tp = (await title.boundingBox())!.y;
        // soft: при провале проверки «Недель» ниже всё равно выполняются
        expect.soft((await page.getByTestId('progress-row').first().boundingBox())!.y - tp, 'шапка «Частей»').toBeLessThanOrEqual(250);
        await expectNoHScroll(page);
        // «Недели»
        await openWeeks(page, v.weeks);
        await expect(page.getByTestId('week-label')).toHaveText(range(fw));
        await expect(page.getByTestId('week-row')).toHaveCount(10);
        const btn = page.getByTestId('catch-up-week');
        await expect(btn).toHaveText(v.btn);
        expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        const first = (await page.getByTestId('week-row').first().boundingBox())!;
        const t0 = (await title.boundingBox())!.y;
        expect(first.y - t0, 'шапка «Недель» с кнопкой «Дочитать»').toBeLessThanOrEqual(180);
        // Видны целиком над нижним меню, без прокрутки
        const navTop = (await page.getByRole('navigation').last().boundingBox())!.y;
        const boxes = await page.getByTestId('week-row').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ y: r.top, h: r.height, b: r.bottom })));
        const visible = boxes.filter((b) => b.y >= 0 && b.b <= navTop).length;
        expect(visible, `строк видно целиком (меню на ${navTop}px)`).toBeGreaterThanOrEqual(7);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        // AC-5: высота строки 48–56px; ячейки A и B — одинаковой ширины и с одним x во всех строках
        for (const b of boxes) {
          expect(b.h).toBeGreaterThanOrEqual(48);
          expect(b.h).toBeLessThanOrEqual(56);
        }
        for (const pt of ['A', 'B'] as const) {
          const cells = await page.getByTestId(`week-cell-${pt}`).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.left)}:${Math.round(r.width)}`; }));
          expect(new Set(cells).size, `колонка ${pt}`).toBe(1);
        }
        // Имя длинное — с многоточием, без переноса
        const long = page.getByTestId('week-row').filter({ hasText: 'Самат' }).locator('b').first();
        expect(await long.evaluate((e) => getComputedStyle(e).textOverflow)).toBe('ellipsis');
        await expectNoHScroll(page);
        for (const st of await page.getByTestId('week-status').all()) expect(await st.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
        // Метка «Вы» у своей строки
        await expect(page.locator('[data-testid="week-row"][data-me="1"]').getByTestId('me-badge')).toBeVisible();
      });
    });
  }

  test('AC-5: ячейки «Недель» — значок, «n/цель», дата у «Позже» и полное значение в aria-label (подменённый ответ)', async ({ page, backend, seed }) => {
    const { week } = await clock(backend, seed.g1);
    const fw = addDays(week, -7);
    const fake = fakeWeek(fw, 4, { name: ST, missed: false });
    // Четвёртый ученик — часть B «Идёт» (так бывает на текущей неделе)
    fake.students[3].parts = { A: { n: 30, status: 'on_time', reached_on: addDays(fw, 1) }, B: { n: 12, status: 'running', reached_on: null } };
    await page.route('**/rest/v1/rpc/group_progress_week', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fake) }));
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    const late = addDays(fw, 5);
    const row = (i: number) => page.getByTestId('week-row').filter({ hasText: fake.students[i].name });
    // Своя строка (ни одной «✗»): A ✓ Вовремя, B ⏱ Позже с датой
    const me = row(0);
    await expect(me.getByTestId('week-cell-A').getByTestId('week-status')).toHaveText('A ✓ 30/30');
    await expect(me.getByTestId('week-cell-A')).toHaveAttribute('aria-label', 'Часть A: Вовремя, 30 из 30');
    await expect(me.getByTestId('week-cell-B').getByTestId('week-status')).toHaveText('B ⏱ 30/30');
    await expect(me.getByTestId('week-cell-B').getByTestId('week-date')).toHaveText(sp(lateDay(late)));
    await expect(me.getByTestId('week-cell-B')).toHaveAttribute('aria-label', `Часть B: Позже, ${lateDay(late)}, 30 из 30`);
    await expect(me.getByTestId('week-cell-A').getByTestId('week-date')).toHaveCount(0);
    // ✗ Не дошёл и … Идёт
    await expect(row(1).getByTestId('week-cell-A').getByTestId('week-status')).toHaveText('A ✗ 23/30');
    await expect(row(1).getByTestId('week-cell-A')).toHaveAttribute('aria-label', 'Часть A: Не дошёл, 23 из 30');
    await expect(row(3).getByTestId('week-cell-B').getByTestId('week-status')).toHaveText('B … 12/30');
    await expect(row(3).getByTestId('week-cell-B')).toHaveAttribute('aria-label', 'Часть B: Идёт, 12 из 30');
    // Цвет — как statusTone: ✓ ok, ⏱ gold, ✗ err, … muted
    const cls = async (i: number, pt: 'A' | 'B') => (await row(i).getByTestId(`week-cell-${pt}`).getByTestId('week-status').getAttribute('class'))!;
    expect(await cls(0, 'A')).toContain('text-ok');
    expect(await cls(0, 'B')).toContain('text-gold');
    expect(await cls(1, 'A')).toContain('text-err');
    expect(await cls(3, 'B')).toContain('text-muted');
    // Без «✗» у ученика кнопки «Дочитать» нет; строка — кнопка на прогресс ученика
    await expect(page.getByTestId('catch-up-week')).toHaveCount(0);
    await row(1).getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/progress/${fake.students[1].user_id}$`));
  });

  test('AC-4: на ru полный итог рядом с «⏱ Дочитать» не помещается (двузначные числа) — короткий «✓ k · ⏱ m · ✗ x» в одну строку, полный — для диктора', async ({ page, backend, seed }) => {
    const { week } = await clock(backend, seed.g1);
    const fw = addDays(week, -7);
    const fake = fakeWeek(fw, 40, { name: ST, missed: true });
    const all = fake.students.flatMap((s) => [s.parts.A.status, s.parts.B.status]);
    const [k, m, x] = ['on_time', 'late', 'missed'].map((st) => all.filter((v) => v === st).length);
    expect(Math.min(k, m, x)).toBeGreaterThanOrEqual(10); // все три числа двузначные
    await page.route('**/rest/v1/rpc/group_progress_week', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fake) }));
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    await expect(page.getByTestId('catch-up-week')).toHaveText('⏱ Дочитать');
    const sum = page.getByTestId('week-summary');
    await expect(sum).toHaveAttribute('data-short', '1');
    await expect(sum.locator('[aria-hidden]')).toHaveText(`✓ ${k} · ⏱ ${m} · ✗ ${x}`);
    await expect(sum.locator('.sr-only')).toHaveText(`✓ Вовремя ${k} · ⏱ Позже ${m} · ✗ Не дошли ${x}`);
    expect((await sum.boundingBox())!.height, 'короткий итог — одна строка').toBeLessThan(24);
    const t0 = (await page.getByTestId('progress-title').boundingBox())!.y;
    expect((await page.getByTestId('week-row').first().boundingBox())!.y - t0).toBeLessThanOrEqual(180);
    await expectNoHScroll(page);
    // Без кнопки (устаз видит ту же неделю иначе — здесь: своя строка без «✗») — полный итог
    const fake2 = fakeWeek(fw, 40, { name: ST, missed: false });
    await page.unroute('**/rest/v1/rpc/group_progress_week');
    await page.route('**/rest/v1/rpc/group_progress_week', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fake2) }));
    await page.reload();
    await expect(page.getByTestId('catch-up-week')).toHaveCount(0);
    await expect(page.getByTestId('week-summary')).toHaveText(/^✓ Вовремя \d+ · ⏱ Позже \d+ · ✗ Не дошли \d+$/);
    await expect(page.getByTestId('week-summary')).not.toHaveAttribute('data-short', '1');
  });

  // ---------- Часть 2: дочитывание на «Чтении» ----------
  test('AC-8: «‹ Эта неделя ›» в раскрытых карточках — листает по неделям ученика, пропуская неделю до вступления и импортированную', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/');
    await openParts(page);
    const label = page.getByTestId('week-nav-label');
    const prev = page.getByTestId('week-nav-prev');
    const next = page.getByTestId('week-nav-next');
    await expect(label).toHaveText('Эта неделя');
    expect((await page.getByTestId('week-nav').boundingBox())!.height).toBe(44);
    await expect(next).toBeDisabled();
    await prev.click();
    await expect(label).toHaveText(range(w.w1));
    await expect(page).toHaveURL(new RegExp(`\\?week=${w.w1}$`));
    await expect(page.getByTestId('parts-toggle')).toContainText('Стр. 62');
    // w2 (до вступления) пропускается
    await prev.click();
    await expect(label).toHaveText(range(w.w3));
    // Часть по умолчанию — первая недочитанная: в w3 A набрана, B 10/30
    await expect(page.getByTestId('parts-toggle')).toContainText('BСтр. 5910/30');
    // w3 — самая ранняя: w4 импортирована, дальше листать некуда
    await expect(prev).toBeDisabled();
    await next.click();
    await expect(label).toHaveText(range(w.w1));
    await next.click();
    await expect(label).toHaveText('Эта неделя');
    await expect(next).toBeDisabled();
    await expect(page.getByTestId('past-banner')).toHaveCount(0);
    await expectNoHScroll(page);
  });

  test('AC-8: прямая ссылка /?week=&part= открывает неделю и часть; ссылка не на неделю ученика — текущая неделя и тост', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, `/?week=${w.w1}&part=B`);
    await expect(page.getByTestId('past-banner')).toBeVisible();
    await expect(page.getByTestId('parts-toggle')).toContainText('BСтр. 63');
    await expect(page.locator('[data-p="63"]')).toBeVisible();
    for (const bad of [w.w2, w.w4, addDays(w.cur, 7), '2026-13-40']) {
      await page.goto(`/?week=${bad}&part=A`);
      await expect(page.getByText('В эту неделю у вас не было страницы')).toBeVisible();
      await expect(page).not.toHaveURL(/week=/);
      await expect(page.getByTestId('past-banner')).toHaveCount(0);
      await expect(page.getByTestId('today')).toBeVisible();
    }
  });

  test('AC-8: прошлых недель нет — «‹» неактивна сразу', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await openParts(page);
    await expect(page.getByTestId('week-nav-label')).toHaveText('Эта неделя');
    await expect(page.getByTestId('week-nav-prev')).toBeDisabled();
    await expect(page.getByTestId('week-nav-next')).toBeDisabled();
  });

  test('AC-9: режим прошлой недели — плашка «Прошлая неделя», «К этой неделе» 44px, страница и цель той недели, статусы частей, «Осталось k» вместо нормы дня; не запоминается', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    const banner = page.getByTestId('past-banner');
    await expect(banner).toContainText(sp(`Прошлая неделя · ${range(w.w1)}`));
    await expect(banner).toContainText('Прочтения засчитаются как «Позже»');
    const back = page.getByTestId('to-this-week');
    await expect(back).toHaveText('К этой неделе');
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Строка частей — страница, число и цель той недели; лист — страница той части
    await expect(page.getByTestId('parts-toggle')).toContainText('AСтр. 6222/30');
    await expect(page.locator('[data-p="62"]')).toBeVisible();
    await expect(plus(page)).toHaveAccessibleName(nameCount(22));
    // Темпа и нормы дня нет: «Осталось 8»
    await expect(page.getByTestId('past-remain')).toHaveText('Осталось 8');
    await expect(page.getByTestId('today')).toHaveCount(0);
    await expect(page.getByText(/До урока/)).toHaveCount(0);
    // Карточки: вместо «До урока» — статус части
    await openParts(page);
    const cardA = page.getByRole('button', { name: /^A\s*Стр\. 62/ });
    const cardB = page.getByRole('button', { name: /^B\s*Стр\. 63/ });
    await expect(cardA.getByTestId('part-status')).toHaveText('✗ Не дошёл');
    await expect(cardB.getByTestId('part-status')).toHaveText('✓ Вовремя');
    await expect(cardA).toHaveAttribute('aria-pressed', 'true');
    await cardB.click();
    await expect(page.locator('[data-p="63"]')).toBeVisible();
    await expect(page.getByTestId('past-remain')).toHaveText('✓ Готово');
    // Отметка ошибок на словах работает как обычно: шторка слова на стр. 63
    // Шторка слова на «Чтении» — удержанием (решение 2026-12-22)
    await page.locator('[data-p="63"] [data-k]').first().hover();
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(page.getByRole('textbox', { name: 'Заметка или замечание устаза' })).toBeVisible();
    await expect(page.getByText(/Стр\. 63/).last()).toBeVisible();
    await page.keyboard.press('Escape');
    await expectNoHScroll(page);
    // «К этой неделе» — назад к текущей
    await page.goto(`/?week=${w.w1}&part=A`);
    await page.getByTestId('to-this-week').click();
    await expect(page).not.toHaveURL(/week=/);
    await expect(page.getByTestId('past-banner')).toHaveCount(0);
    await expect(page.getByTestId('today')).toBeVisible();
    // Выбранная неделя не запоминается: выбрать ‹, открыть «/» заново — текущая
    await page.getByTestId('week-nav-prev').click();
    await expect(page.getByTestId('past-banner')).toBeVisible();
    await page.goto('/');
    await expect(page.getByTestId('parts-toggle')).toBeVisible();
    await expect(page.getByTestId('past-banner')).toHaveCount(0);
    await expect(page.getByTestId('week-nav-label')).toHaveText('Эта неделя');
    await page.reload();
    await expect(page.getByTestId('week-nav-label')).toHaveText('Эта неделя');
  });

  test('AC-10, AC-16, AC-17, AC-6: +1 в прошлой неделе — сразу 23/30, в БД on_time = false; 30-е — тост и «⏱ Позже · <сегодня>» в «Чтении», «Прогрессе группы» и «Неделе»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    await expect(plus(page)).toHaveAccessibleName(nameCount(22));
    await tap(page, 1);
    await expect(plus(page)).toHaveAccessibleName(nameCount(23));
    await expect.poll(() => partReads(backend, ROLE, w.w1, 'A')).toEqual({ n: 23, on: 22, late: 1 });
    // Прочтение — в ту неделю и часть, время нажатия, «Позже»
    const [last] = await backend.sql<{ week: string; part: string; on_time: boolean; fresh: boolean }>(
      `select to_char(week_start, 'YYYY-MM-DD') week, part, on_time, read_at > now() - interval '2 minutes' fresh from readings
       where user_id = $1 and kind = 'page' order by created_at desc limit 1`,
      [ME],
    );
    expect(last).toEqual({ week: w.w1, part: 'A', on_time: false, fresh: true });
    // Текущая неделя не тронута
    expect((await partReads(backend, ROLE, w.cur, seed.part)).n).toBe(3);
    await tap(page, 6);
    await expect(plus(page)).toHaveAccessibleName(nameCount(29));
    await plus(page).click();
    await expect(page.getByText(READY)).toBeVisible();
    await expect(plus(page)).toHaveAccessibleName(nameCount(30));
    await expect(page.getByTestId('past-remain')).toHaveText('✓ Готово');
    await expect.poll(() => partReads(backend, ROLE, w.w1, 'A')).toEqual({ n: 30, on: 22, late: 8 });
    await page.reload();
    await openParts(page);
    const cardA = page.getByRole('button', { name: /^A\s*Стр\. 62/ });
    await expect(cardA.getByTestId('part-status')).toHaveText(sp(`⏱ Позже · ${lateDay(w.today)}`));
    // После 30 — дальше, статус не меняется
    await page.waitForTimeout(330);
    await tap(page, 1);
    await expect(plus(page)).toHaveAccessibleName(nameCount(31));
    await expect.poll(async () => (await partReads(backend, ROLE, w.w1, 'A')).n).toBe(31);
    await page.reload();
    await openParts(page);
    await expect(cardA.getByTestId('part-status')).toHaveText(sp(`⏱ Позже · ${lateDay(w.today)}`));
    // AC-16: «Прогресс группы», «Недели» — «⏱ 31/30» и сегодняшний день; AC-6: «✗» больше нет — кнопки нет
    await page.goto('/progress');
    await openWeeks(page);
    await goToWeek(page, w.w1);
    const me = page.getByTestId('week-row').filter({ hasText: ST });
    await expect(me.getByTestId('week-cell-A')).toHaveAttribute('data-status', 'late');
    await expect(me.getByTestId('week-cell-A').getByTestId('week-status')).toHaveText('A ⏱ 31/30');
    await expect(me.getByTestId('week-cell-A').getByTestId('week-date')).toHaveText(sp(lateDay(w.today)));
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Вовремя 1 · ⏱ Позже 1 · ✗ Не дошли 2');
    await expect(page.getByTestId('catch-up-week')).toHaveCount(0);
    // AC-16: «Части», «Итог части» A недели w1 считает дочитанное
    await page.getByTestId('progress-view').getByRole('button', { name: 'Части' }).click();
    await expect(page.getByTestId('part-label')).toBeVisible();
    for (let i = 0; i < 3 && !(await page.getByTestId('part-label').textContent())!.startsWith('Часть A'); i++) await page.getByTestId('part-prev').click();
    await expect(page.getByTestId('part-label')).toContainText(`Часть A · ${ddmm(w.w1)}`);
    await expect(page.getByTestId('progress-summary')).toHaveText('✓ Вовремя 0 · ⏱ Позже 1 · ✗ Не дошли 1');
    // AC-17: «Неделя» → «Прошлые недели»: статус каждой части, у w1 «Дочитать» больше нет
    await page.goto('/week');
    const a = page.getByTestId('past-status-A').filter({ hasText: 'Позже' });
    await expect(a).toHaveText(sp(`A ⏱ Позже · ${lateDay(w.today)}`));
    await expect(page.getByTestId('past-parts').filter({ has: a }).getByTestId('catch-up-A')).toHaveCount(0);
  });

  test('AC-11: отмена в прошлой неделе — только для дочитанного после урока; прочтения вовремя не отменяются (forbidden_past_week)', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    // Сервер: только прочтения вовремя — отмена запрещена
    expect(await syncOp(backend, ROLE, 'undo', w.w1, 'A')).toBe('forbidden_past_week');
    expect((await partReads(backend, ROLE, w.w1, 'A')).n).toBe(22);
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    await expect(plus(page)).toHaveAccessibleName(nameCount(22));
    await expect(undoBtn(page)).toBeDisabled();
    await tap(page, 2);
    await expect.poll(() => partReads(backend, ROLE, w.w1, 'A')).toEqual({ n: 24, on: 22, late: 2 });
    await expect(undoBtn(page)).toBeEnabled();
    await undoBtn(page).click();
    await expect(plus(page)).toHaveAccessibleName(nameCount(23));
    await expect.poll(() => partReads(backend, ROLE, w.w1, 'A')).toEqual({ n: 23, on: 22, late: 1 });
    await page.waitForTimeout(330);
    await undoBtn(page).click();
    await expect(plus(page)).toHaveAccessibleName(nameCount(22));
    await expect.poll(() => partReads(backend, ROLE, w.w1, 'A')).toEqual({ n: 22, on: 22, late: 0 });
    // Больше нечего отменять: кнопка неактивна, сервер — forbidden_past_week
    await expect(undoBtn(page)).toBeDisabled();
    expect(await syncOp(backend, ROLE, 'undo', w.w1, 'A')).toBe('forbidden_past_week');
    // Часть B той недели — 30 вовремя: «Отмена» неактивна
    await openParts(page);
    await page.getByRole('button', { name: /^B\s*Стр\. 63/ }).click();
    await expect(plus(page)).toHaveAccessibleName(nameCount(30));
    await expect(undoBtn(page)).toBeDisabled();
  });

  test('AC-11: 30-е прочтение после урока отменено → 29/30 и «✗ Не дошёл»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await reads(backend, seed.g1, ROLE, w.w1, 'A', 8, 'after');
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    await openParts(page);
    const cardA = page.getByRole('button', { name: /^A\s*Стр\. 62/ });
    await expect(cardA.getByTestId('part-status')).toContainText('⏱ Позже');
    await undoBtn(page).click();
    await expect(plus(page)).toHaveAccessibleName(nameCount(29));
    await expect.poll(async () => (await partReads(backend, ROLE, w.w1, 'A')).n).toBe(29);
    await page.reload();
    await openParts(page);
    await expect(cardA.getByTestId('part-status')).toHaveText('✗ Не дошёл');
  });

  test('AC-12: какие недели можно дочитывать — прошлая любая, текущая; будущая — invalid_week; до вступления, без страницы, импортированная — no_page, строка не создаётся', async ({ backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    expect(await syncOp(backend, ROLE, 'add', w.w1, 'A')).toBe('ok');
    expect(await syncOp(backend, ROLE, 'add', w.w3, 'B')).toBe('ok');
    expect(await syncOp(backend, ROLE, 'add', w.cur, seed.part)).toBe('ok');
    expect(await syncOp(backend, ROLE, 'add', addDays(w.cur, 7), 'A')).toBe('invalid_week');
    expect(await syncOp(backend, ROLE, 'add', w.w2, 'A')).toBe('no_page');
    expect(await syncOp(backend, ROLE, 'add', w.w4, 'A')).toBe('no_page');
    const rows = await backend.sql(`select 1 from week_pages where user_id = $1 and week_start = $2`, [ME, w.w2]);
    expect(rows, 'строка недели до вступления не создана').toHaveLength(0);
    // Ученик группы без страницы: прошлой строки нет — no_page
    expect(await syncOp(backend, 'student2', 'add', w.w1, 'A')).toBe('no_page');
    // Список недель для «‹ ›» — только недели ученика: w1, w3 (без w2 и импортированной w4)
    const r = (await rpc(backend, ROLE, 'student_reading_weeks')).data as { current: string; weeks: { week_start: string }[] };
    expect(r.current).toBe(w.cur);
    expect(r.weeks.map((x) => x.week_start)).toEqual([w.w1, w.w3]);
    for (const bad of [w.w2, w.w4]) await expectRpcError(backend, ROLE, 'student_week_at', { p_week: bad }, 'no_page');
    await expectRpcError(backend, ROLE, 'student_week_at', { p_week: w.cur }, 'invalid_week');
  });

  test('AC-13: своя страница в прошлой неделе — «Стр. 50» и дочитывание в свою часть', async ({ page, backend, seed }) => {
    const { week } = await clock(backend, seed.g1);
    const w1 = addDays(week, -7);
    await weekRow(backend, seed.g1, ROLE, w1, 50, { personal: true });
    // У группы в ту неделю — 62/63
    await backend.sql(`update group_week_pages set page_a = 62, page_b = 63 where gym_id = $1 and week_start = $2`, [seed.g1, w1]);
    await loginAs(page, ROLE, `/?week=${w1}&part=A`);
    await expect(page.getByTestId('parts-toggle')).toContainText('AСтр. 500/30');
    await expect(page.locator('[data-p="50"]')).toBeVisible();
    await tap(page, 1);
    await expect.poll(async () => (await partReads(backend, ROLE, w1, 'A')).late).toBe(1);
  });

  test('AC-14: без сети — нажатия прошлой недели в очереди, счётчик не падает после отправки; незагруженная неделя — «Нет сети — эта неделя не загружена»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    await expect(plus(page)).toHaveAccessibleName(nameCount(22));
    await openParts(page);
    backend.offline = true;
    await tap(page, 2);
    await expect(plus(page)).toHaveAccessibleName(nameCount(24));
    await expect(page.getByTestId('pending')).toContainText('Не отправлено: 2');
    expect((await partReads(backend, ROLE, w.w1, 'A')).n).toBe(22);
    // Прошлая неделя, которую на устройстве не открывали, без сети не открывается
    await page.getByTestId('week-nav-prev').click();
    await expect(page.getByTestId('week-not-loaded')).toContainText('Нет сети — эта неделя не загружена');
    await expect(page.getByRole('button', { name: 'Повторить' })).toBeVisible();
    // Назад к w1 (загружена) — счётчик с очередью
    await page.goto(`/?week=${w.w1}&part=A`);
    await expect(plus(page)).toHaveAccessibleName(nameCount(24));
    // Журнал чисел на +1 во время отправки: счётчик не должен уменьшаться ни на миг
    await page.evaluate(() => {
      const w = window as unknown as { __counts: number[] };
      w.__counts = [];
      new MutationObserver(() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label')?.startsWith('Прочитал страницу'));
        const m = b?.getAttribute('aria-label')?.match(/(\d+) \/ \d+$/);
        if (m) w.__counts.push(Number(m[1]));
      }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    backend.offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => partReads(backend, ROLE, w.w1, 'A'), { timeout: 20_000 }).toEqual({ n: 24, on: 22, late: 2 });
    await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 20_000 });
    await expect(plus(page)).toHaveAccessibleName(nameCount(24));
    const counts = await page.evaluate(() => (window as unknown as { __counts: number[] }).__counts);
    expect(Math.min(...counts, 24), `счётчик во время отправки: ${counts.join(',')}`).toBe(24);
    // Текущая неделя не получила нажатий прошлой
    expect((await partReads(backend, ROLE, w.cur, seed.part)).n).toBe(3);
  });

  test('AC-15: ученик пишет только за себя (параметра пользователя нет); аноним не вызывает RPC дочитывания', async ({ backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    // Нурлан жмёт +1 в w1 — пишется ему, у Бакыта не меняется
    expect(await syncOp(backend, 'nopage', 'add', w.w1, 'A')).toBe('ok');
    expect((await partReads(backend, ROLE, w.w1, 'A')).n).toBe(22);
    expect((await partReads(backend, 'nopage', w.w1, 'A')).n).toBe(6);
    // Своя прошлая неделя — только своя: у Нурлана в w1 — его 6 прочтений
    const np = (await rpc(backend, 'nopage', 'student_week_at', { p_week: w.w1 })).data as { parts: { A: { count: number } } };
    expect(np.parts.A.count).toBe(6);
    for (const [fn, args] of [
      ['student_reading_weeks', {}],
      ['student_week_at', { p_week: w.w1 }],
      ['sync_reps', { p_ops: [] }],
    ] as const) {
      const r = await rpc(backend, null, fn, args);
      expect(r.data, `${fn} от анонима`).toBeNull();
      expect(r.error).toMatch(/permission denied|not_authenticated/);
    }
  });

  test('AC-17: «Неделя» → «Прошлые недели» — статус каждой части и «Дочитать A/B» (44px) у «✗ Не дошёл»; импортированная — прежний чип', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/week');
    await expect(page.getByText(/^Прошлые недели$/i)).toBeVisible();
    const missedA = page.getByTestId('past-status-A').filter({ hasText: 'Не дошёл' });
    await expect(missedA).toHaveText('A ✗ Не дошёл · 22/30');
    const parts1 = page.getByTestId('past-parts').filter({ has: missedA });
    await expect(parts1.getByTestId('past-status-B')).toHaveText('B ✓ Вовремя');
    await expect(parts1.getByTestId('catch-up-B')).toHaveCount(0);
    const btnA = parts1.getByTestId('catch-up-A');
    await expect(btnA).toHaveText('Дочитать A');
    expect((await btnA.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // w3: A ✓, B ✗ 10/30 → «Дочитать B»
    const missedB = page.getByTestId('past-status-B').filter({ hasText: 'Не дошёл' });
    await expect(missedB).toHaveText('B ✗ Не дошёл · 10/30');
    await expect(page.getByTestId('past-parts').filter({ has: missedB }).getByTestId('catch-up-B')).toHaveText('Дочитать B');
    // Импортированная w4 — чип «не успел» без кнопок
    await expect(page.getByText('не успел')).toBeVisible();
    await expect(page.getByTestId('catch-up-A')).toHaveCount(1);
    await expect(page.getByTestId('catch-up-B')).toHaveCount(1);
    await expectNoHScroll(page);
    await btnA.click();
    await expect(page).toHaveURL(new RegExp(`/\\?week=${w.w1}&part=A$`));
    await expect(page.getByTestId('past-banner')).toBeVisible();
  });

  test('AC-18: «Задания за период» — три статуса: «✓ вовремя», «⏱ позже · dd.mm», «✗ не дошёл»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await reads(backend, seed.g1, ROLE, w.w3, 'B', 20, 'after'); // w3 B дочитана на следующий день после урока
    const [{ d: day }] = await backend.sql<{ d: string }>(
      `select to_char(bishkek_date(hifz_part_end($1, $2::date, 'B') + interval '16 hours'), 'YYYY-MM-DD') d`,
      [seed.g1, w.w3],
    );
    await loginAs(page, ROLE, `/progress/${ME}`);
    await page.getByTestId('sprog-label').click();
    await page.getByTestId('period-from').fill(w.w3);
    await page.getByTestId('period-to').fill(w.today);
    await page.getByRole('button', { name: 'Показать' }).click();
    const part = (pg: number) => page.getByTestId('sprog-part').filter({ hasText: `Стр. ${pg}` });
    await expect(part(62)).toContainText('22/30');
    await expect(part(62)).toContainText('✗ не дошёл');
    await expect(part(63)).toContainText('✓ вовремя');
    await expect(part(58)).toContainText('✓ вовремя');
    await expect(part(59)).toContainText('30/30');
    await expect(part(59)).toContainText(sp(`⏱ позже · ${ddmm(day)}`));
    // У частей этой группы «не успел» больше нет (у импортированной w4 статуса нет — прежний чип, вне рамок спеки)
    for (const pg of [58, 59, 62, 63]) await expect(part(pg)).not.toContainText('не успел');
    // Плитка «Части вовремя» не считает дочитанную часть
    const s = (await rpc(backend, ROLE, 'student_progress', { p_user: ME, p_from: w.w3, p_to: w.today })).data as { parts_on_time: number; parts_total: number };
    expect(s.parts_on_time).toBe(2);
  });

  test('AC-19: план группы — дочитанная страница засчитывается в «Вы: прочитано r из P»', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    const created = await rpc(backend, 'ustaz', 'create_group_plan', { p_gym: seed.g1, p_title: 'До Орозо', p_due: null, p_start: w.w1, p_page: null, p_remind: '13:00' });
    expect(created.error, 'create_group_plan').toBeNull();
    const rOf = async () => ((await rpc(backend, ROLE, 'group_plan', { p_gym: seed.g1 })).data as { state: { students: { me: boolean; r: number }[]; p: number } }).state;
    const before = await rOf();
    const r0 = before.students.find((s) => s.me)!.r;
    await loginAs(page, ROLE, '/plan');
    await expect(page.getByText(new RegExp(`Вы: прочитано ${r0} из ${before.p}`))).toBeVisible();
    // Дочитать стр. 62 (w1 A) с 22 до 30
    await page.goto(`/?week=${w.w1}&part=A`);
    await expect(plus(page)).toHaveAccessibleName(nameCount(22));
    await tap(page, 8);
    await expect.poll(async () => (await partReads(backend, ROLE, w.w1, 'A')).n).toBe(30);
    const after = await rOf();
    expect(after.students.find((s) => s.me)!.r).toBe(r0 + 1);
    await page.goto('/plan');
    await expect(page.getByText(new RegExp(`Вы: прочитано ${r0 + 1} из ${before.p}`))).toBeVisible();
    // «Сдано» дочитывание не ставит (AC-20)
    const [v] = await backend.sql<{ a: boolean | null }>(`select a_passed a from week_pages where user_id = $1 and week_start = $2`, [ME, w.w1]);
    expect(v.a).toBeNull();
  });

  test('AC-21, AC-22: отчёт 23:59 — дочитавший в блоке caught_up со страницей той недели; список «Имя — x/цель» не меняется', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await backend.sql(`insert into group_chats (gym_id, chat_id, chat_type, title) values ($1, -1001234567890, 'supergroup', 'Шакирттер стенда')`, [seed.g1]);
    // Ближайший день отчёта (в Вс и Чт отчёта 23:59 нет)
    let day = w.today;
    while ([0, 4].includes(dowOf(day))) day = addDays(day, 1);
    const at = `(('${day}'::date + time '23:59') at time zone 'Asia/Bishkek')`;
    type Daily = { done: unknown[]; missed: unknown[]; caught_up: { name: string; pages: number[] }[] };
    const report = async () => {
      await backend.sql(`delete from chat_reports where kind = 'daily'`);
      await backend.sql(`select hifz_chat_reports(${at})`);
      const [r] = await backend.sql<{ payload: Daily }>(`select payload from chat_reports where kind = 'daily' and gym_id = $1`, [seed.g1]);
      return r.payload;
    };
    const before = await report();
    expect(before.caught_up).toEqual([]);
    // Дочитывает w1 A (стр. 62) через «Чтение»
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    await expect(plus(page)).toHaveAccessibleName(nameCount(22));
    await tap(page, 8);
    await expect.poll(async () => (await partReads(backend, ROLE, w.w1, 'A')).n).toBe(30);
    const after = await report();
    expect(after.caught_up).toEqual([expect.objectContaining({ name: ST, pages: [62] })]);
    expect(JSON.stringify(after.caught_up)).not.toContain('tg_id'); // без упоминания (AC-23)
    // AC-21: основной список (текущая часть) — те же числа и состав
    expect(after.done).toEqual(before.done);
    expect(after.missed).toEqual(before.missed);
  });
});

test.describe(`progress-catchup · ${ROLE} · Ночь, ky`, () => {
  test.use({ theme: 'night' });
  test('AC-8, AC-9: «Чтение» в прошлой неделе на кыргызском, тема «Ночь» — «Өткөн апта», «Бул аптага», «Калды 8», без горизонтального скролла', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await backend.sql(`update profiles set lang = 'ky' where id = $1`, [ME]);
    await loginAs(page, ROLE, `/?week=${w.w1}&part=A`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    const banner = page.getByTestId('past-banner');
    await expect(banner).toContainText(sp(`Өткөн апта · ${range(w.w1)}`));
    await expect(page.getByTestId('to-this-week')).toHaveText('Бул аптага');
    await expect(page.getByTestId('past-remain')).toHaveText('Калды 8');
    await openParts(page);
    await expect(page.getByTestId('week-nav-label')).toHaveText(range(w.w1));
    await expect(page.locator('#parts [aria-pressed="true"]').getByTestId('part-status')).toHaveText('✗ Жеткен жок');
    await expectNoHScroll(page);
    await page.getByTestId('week-nav-next').click();
    await expect(page.getByTestId('week-nav-label')).toHaveText('Бул апта');
    // «Прогресс группы» на ky: «⏱ Бүтүрүү», итог одной строкой без горизонтального скролла
    await page.goto('/progress');
    await openWeeks(page, 'Апталар');
    await goToWeek(page, w.w1);
    await expect(page.getByTestId('week-summary')).toHaveText('✓ Убагында 1 · ⏱ Кечигип 0 · ✗ Жеткен жок 3');
    await expect(page.getByTestId('catch-up-week')).toHaveText('⏱ Бүтүрүү');
    await expect(page.getByTestId('catch-up-week')).toHaveAccessibleName(sp(`${range(w.w1)} аптасын бүтүрүү`));
    await expect(page.getByTestId('progress-order')).toHaveText('↑ Эң аз');
    await expectNoHScroll(page);
  });
});

// Строка «⏱ Долг» на «Чтении» (решение человека 2026-12-22: листать недели стрелками было сложно)
test.describe(`progress-catchup · ${ROLE} · строка «Долг»`, () => {
  test('долг виден над листом сразу, одно нажатие открывает самую старую недочитанную страницу; там — следующий долг', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/');
    const row = page.getByTestId('debt-row');
    // Долги: w3 B 10/30 (самая старая), затем w1 A 22/30; карточки частей раскрывать не нужно
    await expect(row).toContainText(sp('⏱ Долг: стр. 59 — 10/30'));
    await expect(row).toContainText('ещё 1');
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expectNoHScroll(page);
    await page.screenshot({ path: 'test-results/debt-row-current.png' });
    await row.click();
    await expect(page).toHaveURL(new RegExp(`week=${w.w3}&part=B`));
    await expect(page.getByTestId('past-banner')).toBeVisible();
    await expect(row).toContainText(sp('⏱ Следующий долг: стр. 62 — 22/30'));
    await expect(row).not.toContainText('ещё');
    await row.click();
    await expect(page).toHaveURL(new RegExp(`week=${w.w1}&part=A`));
    // На w1 A следующий долг — снова самый старый, w3 B
    await expect(row).toContainText(sp('⏱ Следующий долг: стр. 59 — 10/30'));
  });

  test('свайп по листу листает страницы ученика: влево — предыдущая (B → A → прошлые недели), вправо — обратно', async ({ page, backend, seed }) => {
    const w = await seedPast(backend, seed.g1);
    await loginAs(page, ROLE, '/');
    const toggle = page.getByTestId('parts-toggle');
    // Свайп пальцем: touchstart → touchend по листу со сдвигом dx (как на экране «Мусхаф»)
    const swipe = async (dx: number) => {
      await page.getByTestId('reading-sheet').evaluate((el, d) => {
        const mk = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 });
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [mk(200)], changedTouches: [mk(200)] }));
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [mk(200 + d)] }));
      }, dx);
    };
    // В части B «Чтение» открывается на B (стр. 65) — свайп влево ведёт на A этой же недели, без смены адреса
    if (seed.part === 'B') {
      await expect(toggle).toContainText('Стр. 65');
      await swipe(-120);
      await expect(page).not.toHaveURL(/week=/);
    }
    await expect(toggle).toContainText('Стр. 64');
    await swipe(-120);
    await expect(page).toHaveURL(new RegExp(`week=${w.w1}&part=B`));
    await expect(toggle).toContainText('Стр. 63');
    await expect(page.getByTestId('past-banner')).toBeVisible();
    await swipe(-120);
    await expect(page).toHaveURL(new RegExp(`week=${w.w1}&part=A`));
    await expect(toggle).toContainText('Стр. 62');
    // w2 — до вступления: сразу w3 B
    await swipe(-120);
    await expect(page).toHaveURL(new RegExp(`week=${w.w3}&part=B`));
    await swipe(120);
    await swipe(120);
    await swipe(120);
    await expect(page).not.toHaveURL(/week=/);
    await expect(toggle).toContainText('Стр. 64');
    await expect(page.getByTestId('past-banner')).toHaveCount(0);
    // Короткий или вертикальный жест — не листает
    await swipe(30);
    await expect(toggle).toContainText('Стр. 64');
  });

  test('чистый лист: по умолчанию меню и док скрыты, видна маленькая +1; нажатие на лист показывает и прячет их; удержание слова — шторка', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('kz.prefs', JSON.stringify({ guideAuto: true })));
    await loginAs(page, ROLE, '/');
    const nav = page.locator('nav.bottom-nav');
    const small = page.getByTestId('plus-small');
    await expect(small).toBeVisible();
    await expect(undoBtn(page)).toHaveCount(0);
    await expect.poll(async () => (await nav.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(844);
    const box = (await small.getByTestId('plus').boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(70);
    expect(box.width).toBeLessThan(100);
    // +1 работает и в маленьком виде
    const before = Number((await small.getByTestId('plus').getAttribute('aria-label'))!.match(/(\d+) \//)![1]);
    await small.getByTestId('plus').click();
    await expect(small.getByTestId('plus')).toHaveAttribute('aria-label', new RegExp(` ${before + 1} /`));
    await page.screenshot({ path: 'test-results/reading-immersive.png' });
    // Нажатие на лист — меню и док
    const w0 = page.locator('[data-p] [data-k]').first();
    await w0.click();
    await expect(undoBtn(page)).toBeVisible();
    await expect(small).toHaveCount(0);
    await expect.poll(async () => (await nav.boundingBox())!.y).toBeLessThan(844);
    await page.screenshot({ path: 'test-results/reading-chrome.png' });
    // Короткое нажатие на слово шторку не открывает; удержание — открывает, меню при этом не переключается
    await expect(page.getByRole('textbox', { name: 'Заметка или замечание устаза' })).toHaveCount(0);
    await w0.hover();
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(page.getByRole('textbox', { name: 'Заметка или замечание устаза' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(undoBtn(page)).toBeVisible();
    // Ещё нажатие — снова чистый лист; выбор запоминается
    await w0.click();
    await expect(small).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('plus-small')).toBeVisible();
  });

  test('долгов нет — строки нет', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await expect(page.getByTestId('parts-toggle')).toBeVisible();
    await expect(page.getByTestId('debt-row')).toHaveCount(0);
  });
});
