// Kazyk · Хифз — ученик (Бакыт Окуучуев: страница 64/65, 3 прочтения в текущей части сида (до урока в Чт — A, после — B), 2 ошибки, 2 фрагмента).
// Спека specs/hifz.md. Данные стенда — e2e/stand/seed.ts.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, loginAs, switchUser, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { GROUP2 } from '../../stand/people';
import { PAGE_A, READS_SEEDED, WORDS } from '../../stand/seed';
import type { Backend } from '../../stand/backend';
import { colorsOf, contrast, cssColor, lum, over, rgb, whiteOrLight } from '../../fixtures/colors';

const ROLE = 'student' as const;
const ME = PEOPLE[ROLE].id;

const plus = (page: Page) => page.getByRole('button', { name: /^Прочитал страницу: \+1/ });
const undo = (page: Page) => page.getByRole('button', { name: 'Отменить последнее прочтение' });
const word = (page: Page, key: string) => page.locator(`[data-k="${key}"]`).first(); // слово листа: у слов нет текста-подписи, только ключ «сура:аят:слово»
// На «Чтении» шторка слова открывается удержанием (решение 2026-12-22), короткое нажатие показывает / прячет меню
const hold = async (page: Page, loc: ReturnType<Page['locator']>) => {
  await loc.hover();
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
};
const stat = (page: Page, label: string) => page.getByTestId('summary').locator('div', { hasText: label }).locator('b');
const pageReads = async (b: Backend) =>
  (await b.sql<{ n: number }>(`select count(*)::int n from readings where user_id = $1 and kind = 'page' and undone_at is null`, [ME]))[0].n;
/** Свайп пальцем по листу (настоящие touch-события через CDP, как на телефоне). */
async function swipe(page: Page, dir: 'left' | 'right') {
  const box = (await page.locator('[data-p]').first().boundingBox())!;
  const y = box.y + box.height / 2;
  const [x0, x1] = dir === 'right' ? [box.x + 60, box.x + box.width - 60] : [box.x + box.width - 60, box.x + 60];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (x0 + x1) / 2, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
/** Сменить часть на «Чтении»: карточки A/B свёрнуты в одну строку (reading-compact) — раскрыть её, если закрыта. */
async function pickPart(page: Page, part: 'A' | 'B') {
  const bar = page.getByTestId('parts-toggle');
  if ((await bar.getAttribute('aria-expanded')) !== 'true') await bar.click();
  await page.getByRole('button', { name: new RegExp(`^${part}\\s*Стр\\.`) }).click();
}
const otherPart = (p: 'A' | 'B') => (p === 'A' ? 'B' : 'A');
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

test.describe(`hifz · ${ROLE}`, () => {
  test('AC-6: нижняя навигация ученика — Чтение, Заучивание, Прогресс, Ошибки, Я', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    const nav = page.getByRole('navigation').last();
    for (const tab of ['Чтение', 'Заучивание', 'Прогресс', 'Ошибки', 'Я']) await expect(nav.getByRole('link', { name: new RegExp(tab) })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Ученики|Группа|Мусхаф/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Неделя' })).toBeVisible();
  });

  test('AC-21: «Чтение» — строка части (раскрывается в карточки A/B), темп, «До урока», лист, +1 ≥ 96px, отмена ≥ 48px, «Сегодня» и «Осталось»', async ({ page, seed }) => {
    await loginAs(page, ROLE, '/');
    // reading-compact: по умолчанию — одна тонкая строка «A · Стр. 64 · n/30 ▾», карточек нет
    const bar = page.getByTestId('parts-toggle');
    const cur = seed.part === 'A' ? PAGE_A : PAGE_A + 1;
    await expect(bar).toHaveAttribute('aria-expanded', 'false');
    await expect(bar).toContainText(`${seed.part}Стр. ${cur}`);
    await expect(bar).toContainText('/30');
    const h = (await page.getByTestId('parts-bar').boundingBox())!.height;
    expect(h).toBeLessThanOrEqual(48);
    await expect(page.getByRole('link', { name: 'Неделя' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Вид и размер шрифта' })).toBeVisible();
    const cardA = page.getByRole('button', { name: new RegExp(`^A\\s*Стр\\. ${PAGE_A}`) });
    const cardB = page.getByRole('button', { name: new RegExp(`^B\\s*Стр\\. ${PAGE_A + 1}`) });
    await expect(cardA).toHaveCount(0);
    await expect(page.locator(`[data-p="${cur}"]`)).toBeVisible(); // лист текущей страницы
    const p = await plus(page).boundingBox();
    expect(Math.min(p!.width, p!.height)).toBeGreaterThanOrEqual(96);
    const u = await undo(page).boundingBox();
    expect(Math.min(u!.width, u!.height)).toBeGreaterThanOrEqual(48);
    await expect(plus(page)).toHaveAccessibleName(new RegExp(`${READS_SEEDED} / 30$`));
    await expect(page.getByText('Сегодня', { exact: true })).toBeVisible();
    await expect(page.getByText(/Осталось \d+|✓ Готово/)).toBeVisible();
    await expectNoHScroll(page);
    // Нажатие на строку раскрывает карточки A/B, темп и «До урока»
    await bar.click();
    await expect(bar).toHaveAttribute('aria-expanded', 'true');
    await expect(cardA).toContainText('/30');
    await expect(cardB).toContainText('/30');
    await expect(seed.part === 'A' ? cardA : cardB).toHaveAttribute('aria-pressed', 'true');
    // Темп части: «по плану» положен, только когда норма на сегодня набрана; иначе — «последний день» / «срок прошёл»
    // или без отметки (зависит от дня части, поэтому сверяемся с «Сегодня n/норма» на экране)
    const today = (await page.getByTestId('today').locator('b').textContent())!.match(/(\d+)\/(\d+)/);
    if (today && Number(today[1]) < Number(today[2])) await expect(page.getByText('по плану', { exact: true })).toHaveCount(0);
    else await expect(page.getByText(/по плану|последний день|срок прошёл|Готово/).first()).toBeVisible();
    await expect(page.getByText(/До урока:/)).toBeVisible();
    await expectNoHScroll(page);
    // Нажатие на карточку переключает часть
    await (seed.part === 'A' ? cardB : cardA).click();
    await expect(seed.part === 'A' ? cardB : cardA).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`[data-p="${seed.part === 'A' ? PAGE_A + 1 : PAGE_A}"]`)).toBeVisible();
    await expect(bar).toContainText(`Стр. ${seed.part === 'A' ? PAGE_A + 1 : PAGE_A}`);
    // Раскрытое состояние запоминается на устройстве; повторное нажатие сворачивает
    await page.reload();
    await expect(page.getByTestId('parts-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(cardA).toBeVisible();
    await page.getByTestId('parts-toggle').click();
    await expect(cardA).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kz.prefs') ?? '{}').partsOpen)).toBe(false);
  });

  test('reading-compact: чип листа на «Чтении» и фрагменте открывает «Мусхаф» на этой странице', async ({ page, seed }) => {
    await loginAs(page, ROLE, '/');
    const cur = seed.part === 'A' ? PAGE_A : PAGE_A + 1;
    await page.getByRole('button', { name: /Открыть в мусхафе$/ }).click();
    await expect(page).toHaveURL(new RegExp(`/mushaf\\?p=${cur}$`));
    await expect(page.getByText(`Стр. ${cur} / 604`)).toBeVisible();
    await page.goto(`/hifz/${seed.goalOwn}`);
    await page.getByTestId('page-chip').getByRole('button').click();
    await expect(page).toHaveURL(/\/mushaf\?p=582$/);
    await expect(page.getByText('Стр. 582 / 604')).toBeVisible();
  });

  test('AC-22: страница не назначена (у группы нет страницы) — текст, кнопки +1 нет, «Заучивание» работает', async ({ page }) => {
    await loginAs(page, 'student2', '/');
    await expect(page.getByText('Устаз ещё не назначил страницу на эту неделю')).toBeVisible();
    await expect(plus(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'Заучивание' }).click();
    await expect(page.getByText('Выбери суру и аяты, которые подготовишь к уроку')).toBeVisible();
    await expect(page.getByRole('button', { name: /Новая цель/ })).toBeEnabled();
    await expectNoHScroll(page);
  });

  test('AC-23: +1 растёт сразу и сохраняется; два нажатия быстрее 300 мс — одно; цель — тост «Мааша Аллах!»', async ({ page, backend, seed }) => {
    // Цель 4 (устаз), чтобы дойти до неё за одно нажатие
    await rpc(backend, 'ustaz', 'set_student_reps', { p_gym: seed.g1, p_user: ME, p_reps: 4 });
    await loginAs(page, ROLE, '/');
    await expect(plus(page)).toHaveAccessibleName(/3 \/ 4$/);
    await plus(page).evaluate((b: HTMLElement) => {
      b.click();
      b.click(); // второе нажатие в тот же миг — дребезг
    });
    await expect(plus(page)).toHaveAccessibleName(/4 \/ 4$/);
    await expect(page.getByText('Мааша Аллах! Страница готова. Покажи устазу')).toBeVisible();
    await expect.poll(() => pageReads(backend)).toBe(READS_SEEDED + 1);
    await page.waitForTimeout(500); // переждать: второго прочтения не появилось
    expect(await pageReads(backend)).toBe(READS_SEEDED + 1);
    // Время нажатия сохранено с клиента (а не время прихода на сервер) — не старше минуты
    const [r] = await backend.sql<{ age: number }>(`select extract(epoch from now() - max(read_at))::int age from readings where user_id = $1`, [ME]);
    expect(r.age).toBeLessThan(60);
  });

  test('AC-24: «Отмена» убирает последнее прочтение; при 0 кнопка неактивна; прошлую неделю — forbidden_past_week', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/'); // открыта текущая часть — в ней 3 прочтения сида
    await expect(plus(page)).toHaveAccessibleName(/3 \/ 30$/);
    await undo(page).click();
    await expect(plus(page)).toHaveAccessibleName(/2 \/ 30$/);
    await expect.poll(() => pageReads(backend)).toBe(READS_SEEDED - 1);
    await pickPart(page, otherPart(seed.part));
    await expect(plus(page)).toHaveAccessibleName(/0 \/ 30$/);
    await expect(undo(page)).toBeDisabled();
    const r = await rpc(backend, ROLE, 'sync_reps', {
      p_ops: [{ id: randomUUID(), op: 'undo', kind: 'page', week: addDays(seed.week, -7), part: 'A', at: Date.now() }],
    });
    expect(JSON.stringify(r.data)).toContain('forbidden_past_week');
  });

  test('AC-25: без сети нажатия копятся («Не отправлено: n») и уходят после сети без дублей', async ({ page, backend, context, seed }) => {
    await loginAs(page, ROLE, '/'); // открыта текущая часть — в ней 3 прочтения сида
    await expect(plus(page)).toHaveAccessibleName(/3 \/ 30$/);
    backend.offline = true;
    await context.setOffline(true);
    await plus(page).click();
    await page.waitForTimeout(350); // между нажатиями больше 300 мс — это разные прочтения
    await plus(page).click();
    await page.waitForTimeout(350);
    await plus(page).click();
    await undo(page).click();
    await expect(plus(page)).toHaveAccessibleName(/5 \/ 30$/);
    await expect(page.getByText('Не отправлено: 4')).toBeVisible();
    // Перезагрузка без сети: очередь на устройстве не теряется
    expect(await pageReads(backend)).toBe(READS_SEEDED);
    backend.calls = [];
    backend.offline = false;
    await context.setOffline(false);
    await expect(page.getByText(/Не отправлено/)).toHaveCount(0, { timeout: 15_000 });
    await expect.poll(() => pageReads(backend)).toBe(READS_SEEDED + 2);
    const sent = backend.calls.filter((c) => c.fn === 'sync_reps').flatMap((c) => (c.args as { p_ops: { id: string }[] }).p_ops.map((o) => o.id));
    expect(new Set(sent).size, 'каждое нажатие отправлено со своим id').toBe(4);
    // Повтор тех же операций (например, из второй вкладки) сервер отбрасывает как дубли
    const again = await rpc(backend, ROLE, 'sync_reps', { p_ops: sent.slice(0, 1).map((id) => ({ id, op: 'add', kind: 'page', week: seed.week, part: seed.part, at: Date.now() })) });
    expect(JSON.stringify(again.data)).toContain('dup');
    expect(await pageReads(backend)).toBe(READS_SEEDED + 2);
    await expect(plus(page)).toHaveAccessibleName(/5 \/ 30$/);
  });

  test('AC-25: офлайн-очередь переживает перезагрузку страницы', async ({ page, backend, context, seed }) => {
    await loginAs(page, ROLE, '/'); // открыта текущая часть — в ней 3 прочтения сида
    await expect(plus(page)).toHaveAccessibleName(/3 \/ 30$/);
    backend.offline = true;
    await context.setOffline(true);
    await plus(page).click();
    await expect(page.getByText('Не отправлено: 1')).toBeVisible();
    backend.offline = false;
    await context.setOffline(false);
    await page.reload();
    await expect.poll(() => pageReads(backend)).toBe(READS_SEEDED + 1);
    await expect(page.getByText(/Не отправлено/)).toHaveCount(0);
  });

  test('AC-26: нажатие из будущего (> 5 мин) или старше 14 дней — invalid_time', async ({ backend, seed }) => {
    const r = await rpc(backend, ROLE, 'sync_reps', {
      p_ops: [
        { id: randomUUID(), op: 'add', kind: 'page', week: seed.week, part: seed.part, at: Date.now() + 10 * 60_000 },
        { id: randomUUID(), op: 'add', kind: 'page', week: addDays(seed.week, -21), part: 'A', at: Date.now() - 15 * 864e5 },
      ],
    });
    const statuses = (r.data as { results: { status: string }[] }).results.map((x) => x.status);
    expect(statuses).toEqual(['invalid_time', 'invalid_time']);
    expect(await pageReads(backend)).toBe(READS_SEEDED);
  });

  test('AC-28: «Сегодня x/норма» на «Чтении» = ceil((цель − прочитано до сегодня) / дней до урока включительно)', async ({ page, backend }) => {
    type Part = { to: number; from: number; today: number; before_today: number; count: number };
    const w = (await rpc(backend, ROLE, 'student_week', {})).data as { reps: number; server_now: number; parts: Record<'A' | 'B', Part> };
    const part = w.server_now < w.parts.A.to ? 'A' : 'B';
    const p = w.parts[part];
    const day = (ms: number) => Date.parse(new Date(ms + 6 * 3600_000).toISOString().slice(0, 10)); // дата по Бишкеку
    const days = (day(p.to) - day(Math.max(w.server_now, p.from))) / 864e5 + 1;
    const rest = Math.max(0, w.reps - p.before_today);
    const norm = days > 0 ? Math.ceil(rest / days) : rest;
    await loginAs(page, ROLE, '/');
    await expect(page.getByTestId('today')).toContainText(`${p.today}/${norm}`);
    await expect(page.getByTestId('today')).toContainText(p.count >= w.reps ? 'Готово' : `Осталось ${w.reps - p.count}`);
  });

  test('AC-29: «Неделя» — даты, «До урока», 8 дней, части A/B, активность, итоги', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await page.getByRole('link', { name: 'Неделя' }).click();
    await expect(page).toHaveURL(/\/week$/);
    await expect(page.getByText('Эта неделя')).toBeVisible();
    await expect(page.getByText(/^Вс \d\d\.\d\d → Вс \d\d\.\d\d$/)).toBeVisible();
    await expect(page.getByText('До урока').first()).toBeVisible();
    await expect(page.getByText(/\/ 60/)).toBeVisible(); // кольцо A+B из 2×цель
    await expect(page.getByTestId('timeline').getByText(/^(Вс|Пн|Вт|Ср|Чт|Пт|Сб)$/)).toHaveCount(8);
    await expect(page.getByRole('button', { name: new RegExp(`ЧАСТЬ A Стр\\. ${PAGE_A}`) })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`ЧАСТЬ B Стр\\. ${PAGE_A + 1}`) })).toBeVisible();
    await expect(page.getByText(/^Активность$/i)).toBeVisible();
    for (const l of ['Серия дней', 'Всего повторений', 'Недель вовремя', 'Выучено аятов', 'Выучено сур']) await expect(stat(page, l)).toBeVisible();
    await expect(stat(page, 'Всего повторений')).toHaveText(String(READS_SEEDED));
    await expect(page.getByRole('button', { name: 'Изменить страницу' })).toHaveCount(0);
    await expectNoHScroll(page);
  });

  test('AC-31: «Серия дней» считает сегодняшние прочтения (1 день)', async ({ page }) => {
    await loginAs(page, ROLE, '/week');
    await expect(stat(page, 'Серия дней')).toHaveText('1');
  });

  test('AC-30: у ученика нет «Изменить страницу»; назначить себе страницу, страницу группы или цель — forbidden', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/');
    await expect(plus(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Изменить страницу' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Изменить для всех' })).toHaveCount(0);
    await expectRpcError(backend, ROLE, 'assign_page', { p_gym: seed.g1, p_user: ME, p_page: 10 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'set_group_page', { p_gym: seed.g1, p_page: 10 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'clear_student_page', { p_gym: seed.g1, p_user: ME }, 'forbidden');
    await expectRpcError(backend, ROLE, 'group_page', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'set_student_reps', { p_gym: seed.g1, p_user: ME, p_reps: 5 }, 'forbidden');
    const [w] = await backend.sql<{ page_a: number }>(`select page_a from week_pages where user_id = $1 and week_start = $2`, [ME, seed.week]);
    expect(w.page_a).toBe(PAGE_A);
    const [g] = await backend.sql<{ page_a: number }>(`select page_a from group_week_pages where gym_id = $1 and week_start = $2`, [seed.g1, seed.week]);
    expect(g.page_a).toBe(PAGE_A);
  });

  test('group-page: ученик сразу видит страницу группы после «Изменить для всех» (Чтение и Неделя)', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/');
    // «Чтение» открывает текущую часть: до урока в Чт — A, после — B (+1)
    const b = seed.part === 'A' ? 0 : 1;
    await expect(page.getByText(`Стр. ${PAGE_A + b}`).first()).toBeVisible();
    await rpc(backend, 'ustaz', 'set_group_page', { p_gym: seed.g1, p_page: 300 });
    await page.reload();
    await expect(page.getByText(`Стр. ${300 + b}`).first()).toBeVisible();
    await expect(plus(page)).toBeVisible();
    // Прочтения текущей части на месте — они привязаны к неделе и части, а не к номеру страницы
    expect(await pageReads(backend)).toBe(READS_SEEDED);
    await page.goto('/week');
    await expect(page.getByText(/Стр\. 300/).first()).toBeVisible();
    await expectNoHScroll(page);
  });

  test('AC-32: шторка слова — своя ошибка (правка, «Удалить»), замечание устаза (без «Удалить»), новая отметка', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/');
    if (seed.part !== 'A') await pickPart(page, 'A');
    // Своя отметка
    await hold(page, word(page, WORDS.own.key));
    const note = page.getByRole('textbox', { name: 'Заметка или замечание устаза' });
    await expect(note).toHaveValue(WORDS.own.note);
    await expect(page.getByText(/Аль Имран · 3:109 · Стр\. 64/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Удалить' })).toBeVisible();
    await note.fill('Повторить мадд');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect.poll(async () => (await backend.sql<{ note: string }>(`select note from word_marks where id = $1`, [seed.markOwn]))[0].note).toBe('Повторить мадд');
    // Замечание устаза: только чтение, «Исправлено» можно, «Удалить» нет
    await hold(page, word(page, WORDS.ustaz.key));
    await expect(page.getByRole('textbox', { name: 'Заметка или замечание устаза' })).toHaveValue(WORDS.ustaz.note);
    await expect(page.getByRole('textbox', { name: 'Заметка или замечание устаза' })).not.toBeEditable();
    await expect(page.getByRole('button', { name: 'Удалить' })).toHaveCount(0);
    await page.getByRole('button', { name: '✓ Исправлено' }).click();
    await expect.poll(async () => (await backend.sql<{ fixed: boolean }>(`select fixed from word_marks where id = $1`, [seed.markUstaz]))[0].fixed).toBe(true);
    await expectRpcError(backend, ROLE, 'delete_mark', { p_mark: seed.markUstaz }, 'forbidden');
    await expectRpcError(backend, ROLE, 'mark_word', { p_user: null, p_word_key: WORDS.ustaz.key, p_page: PAGE_A, p_word: WORDS.ustaz.word, p_note: 'моё' }, 'forbidden');
    // Новая отметка на свободном слове
    await hold(page, word(page, WORDS.free.key));
    await page.getByRole('textbox', { name: 'Заметка или замечание устаза' }).fill('харакат');
    await page.getByRole('button', { name: 'Отметить ошибку' }).click();
    await expect.poll(async () => (await backend.sql(`select 1 from word_marks where user_id = $1 and word_key = $2 and author = 'student'`, [ME, WORDS.free.key])).length).toBe(1);
    // Свою — удалить
    await hold(page, word(page, WORDS.own.key));
    await page.getByRole('button', { name: 'Удалить' }).click();
    await expect.poll(async () => (await backend.sql(`select 1 from word_marks where id = $1`, [seed.markOwn])).length).toBe(0);
  });

  test('AC-33: «Ошибки» — «К уроку · n» / «Исправлено · m», пометки «Устаз» и «Заучивание», переход в мусхаф, галочка, бейдж', async ({ page, backend, seed }) => {
    // Ошибка внутри фрагмента Ан-Наба 1–5 — с пометкой «Заучивание: …»
    await rpc(backend, ROLE, 'mark_word', { p_user: null, p_word_key: '78:2:1', p_page: 582, p_word: 'عَنِ', p_note: 'во фрагменте', p_goal: seed.goalOwn });
    await loginAs(page, ROLE, '/errors');
    const tab = page.getByRole('navigation').last().getByRole('link', { name: /Ошибки/ });
    await expect(tab).toContainText('3');
    await expect(page.getByRole('button', { name: 'К уроку · 3' })).toBeVisible();
    await expect(page.getByTestId('error-row').filter({ hasText: 'во фрагменте' })).toContainText('Заучивание: Ан-Наба 1–5');
    // Сортировка по странице: 64 раньше 582
    await expect(page.getByTestId('error-row').last()).toContainText('во фрагменте');
    await rpc(backend, ROLE, 'delete_mark', { p_mark: (await backend.sql<{ id: string }>(`select id from word_marks where word_key = '78:2:1'`))[0].id });
    await page.reload();
    await expect(tab).toContainText('2');
    await expect(page.getByRole('button', { name: 'К уроку · 2' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Исправлено · 0' })).toBeVisible();
    await expect(page.getByText(WORDS.ustaz.note)).toBeVisible();
    await expect(page.getByText('Устаз', { exact: true })).toHaveCount(1);
    await expectNoHScroll(page);
    // Галочка → в «Исправлено»
    await page.getByRole('button', { name: 'Отметить «Исправлено»' }).first().click();
    await expect(page.getByRole('button', { name: 'К уроку · 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Исправлено · 1' })).toBeVisible();
    await expect(tab).toContainText('1');
    // Строка → мусхаф с подсвеченным словом
    await page.getByRole('button', { name: /^Стр\. 64 · 3:109/ }).first().click();
    await expect(page).toHaveURL(/\/mushaf\?.*p=64/);
    await expect(page.getByText('Стр. 64 / 604')).toBeVisible();
    await expect(page.locator('[data-k].hl')).toHaveCount(1);
  });

  test('AC-34: мусхаф — «Стр. p / 604», сура и джуз, стрелки, переход к суре/странице, память страницы, ошибки на листе', async ({ page }) => {
    await loginAs(page, ROLE, '/mushaf');
    await expect(page.getByText('Стр. 1 / 604')).toBeVisible();
    await expect(page.getByText('Аль-Фатиха · Джуз 1')).toBeVisible();
    await page.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(page.getByText('Стр. 2 / 604')).toBeVisible();
    await page.getByRole('button', { name: 'Предыдущая страница' }).click();
    await expect(page.getByText('Стр. 1 / 604')).toBeVisible();
    // Свайп вправо — следующая страница (книга справа налево), влево — предыдущая
    await swipe(page, 'right');
    await expect(page.getByText('Стр. 2 / 604')).toBeVisible();
    await swipe(page, 'left');
    await expect(page.getByText('Стр. 1 / 604')).toBeVisible();
    // Переход: 30 джузов и 114 сур с поиском
    await page.getByRole('button', { name: 'Выбрать страницу, джуз или суру' }).click();
    await page.getByRole('textbox', { name: 'Поиск суры' }).fill('Мульк');
    await page.getByRole('button', { name: /Аль-Мульк/ }).click();
    await expect(page.getByText('Стр. 562 / 604')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Стр. 562 / 604')).toBeVisible(); // последняя страница запомнилась
    await expect(page.locator('[data-p="562"]')).toBeVisible(); // лист загружен — переход доступен
    await page.getByRole('button', { name: 'Выбрать страницу, джуз или суру' }).click();
    await page.getByRole('spinbutton', { name: 'Номер страницы' }).fill(String(PAGE_A));
    await page.getByRole('button', { name: 'Перейти' }).click();
    await expect(page.getByText(`Стр. ${PAGE_A} / 604`)).toBeVisible();
    await expect(word(page, WORDS.ustaz.key)).toHaveClass(/\bmk\b/); // ошибки ученика видны на листе
    await expect(word(page, WORDS.own.key)).toHaveClass(/\bmk\b/);
    await expectNoHScroll(page);
  });

  test('AC-36: «Ещё» ученика — все пункты, лишних нет; «Напоминания» включены и сохраняются', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/more');
    for (const t of ['Как пользоваться', 'Русский', 'Кыргызча', 'Бумага', 'Ночь', 'Как в системе', 'Загрузить данные из старого приложения', 'Выйти'])
      await expect(page.getByText(t, { exact: true }).first(), t).toBeVisible();
    for (const t of ['Вид и размер шрифта', 'Не гасить экран', 'Вибрация', 'Звук нажатия']) await expect(page.getByText(t, { exact: true }).first(), t).toBeVisible();
    for (const t of ['Повторений на страницу', 'Время уроков', 'Страница A этой недели', 'Стереть все данные']) await expect(page.getByText(t), t).toHaveCount(0);
    const sw = page.getByRole('switch', { name: 'Напоминания' });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await backend.sql<{ notify: boolean }>(`select notify from profiles where id = $1`, [ME]))[0].notify).toBe(false);
    await page.reload();
    await expect(page.getByRole('switch', { name: 'Напоминания' })).toHaveAttribute('aria-checked', 'false');
    await expectNoHScroll(page);
  });

  test('edit-name: ученик меняет своё имя в «Ещё» — сохраняется на сервере и сразу видно устазу в «Учениках» и «Группе»', async ({ page, backend }) => {
    const OLD = PEOPLE[ROLE].name;
    const NEW = 'Бакыт Жаңы';
    await loginAs(page, ROLE, '/more');
    await expect(page.getByTestId('my-name')).toHaveText(OLD);
    await page.getByRole('button', { name: 'Изменить имя' }).click();
    const input = page.getByRole('textbox', { name: 'Имя' });
    await expect(input).toHaveValue(OLD);
    const save = page.getByRole('dialog').getByRole('button', { name: 'Сохранить' });
    await input.fill('   ');
    await expect(save).toBeDisabled(); // пустое после trim не сохраняется
    await input.fill('а'.repeat(65));
    await expect(save).toBeDisabled(); // длиннее 64 символов
    await input.fill(`  ${NEW}  `);
    await expectNoHScroll(page);
    await save.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('my-name')).toHaveText(NEW);
    await expect(page.getByText('Имя сохранено')).toBeVisible();
    await expect.poll(async () => (await backend.sql<{ n: string }>(`select display_name n from profiles where id = $1`, [ME]))[0].n).toBe(NEW);
    await page.reload();
    await expect(page.getByTestId('my-name')).toHaveText(NEW);
    await expectNoHScroll(page);
    // Чужое имя ученик не меняет: RLS «правлю себя» — 0 строк
    const ustazName = PEOPLE.ustaz.name;
    const hack = await page.evaluate(async (id) => {
      const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token'))!;
      const token = JSON.parse(localStorage.getItem(k)!).access_token as string;
      const r = await fetch(`http://127.0.0.1:54321/rest/v1/profiles?id=eq.${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', apikey: 'x', authorization: `Bearer ${token}`, prefer: 'return=representation' },
        body: JSON.stringify({ display_name: 'взлом' }),
      });
      return { status: r.status, rows: ((await r.json()) as unknown[]).length };
    }, PEOPLE.ustaz.id);
    expect(hack).toEqual({ status: 200, rows: 0 });
    expect((await backend.sql<{ n: string }>(`select display_name n from profiles where id = $1`, [PEOPLE.ustaz.id]))[0].n).toBe(ustazName);

    await switchUser(page, 'ustaz', '/students');
    await expect(page.getByRole('button', { name: NEW, exact: true })).toBeVisible();
    await expect(page.getByText(OLD, { exact: true })).toHaveCount(0);
    await page.getByRole('navigation').last().getByRole('link', { name: /Группа/ }).click();
    await expect(page.getByText(NEW, { exact: true })).toBeVisible();
    await expectNoHScroll(page);
  });

  test('AC-37: «Кыргызча» — вкладки «Окуу, Жаттоо, Прогресс, Каталар, Дагы», язык в профиле на сервере', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/more');
    await page.getByRole('button', { name: 'Кыргызча' }).click();
    const nav = page.getByRole('navigation').last();
    for (const tab of ['Окуу', 'Жаттоо', 'Прогресс', 'Каталар', 'Мен']) await expect(nav.getByRole('link', { name: new RegExp(tab) })).toBeVisible();
    await expect.poll(async () => (await backend.sql<{ lang: string }>(`select lang from profiles where id = $1`, [ME]))[0].lang).toBe('ky');
    await page.evaluate(() => localStorage.clear()); // язык не из устройства, а с сервера
    await loginAs(page, ROLE, '/');
    await expect(page.getByRole('navigation').last().getByRole('link', { name: /Окуу/ })).toBeVisible();
    await expectNoHScroll(page);
  });

  test('AC-38: импорт hifz-backup — прочтения, ошибки и прошлые недели; повтор без дублей; неверный файл', async ({ page, backend, seed }) => {
    const prev = addDays(seed.week, -7);
    const mon10 = Date.parse(`${addDays(prev, 1)}T04:00:00Z`); // Пн 10:00 по Бишкеку
    const backup = {
      v: 1,
      events: [
        { t: mon10, g: 'A', w: prev },
        { t: mon10 + 3600_000, g: 'A', w: prev },
      ],
      marks: { '67:1:1': { p: 562, w: 'تَبَٰرَكَ', note: 'из старого', ok: false, t: mon10 } },
      pw: { [prev]: { a: 10, b: 11 }, [seed.week]: { a: 300, b: 301 } },
    };
    const file = (name: string, body: string) => ({ name, mimeType: 'application/json', buffer: Buffer.from(body) });
    await loginAs(page, ROLE, '/more');
    const input = page.locator('input[type="file"]'); // скрытый выбор файла у кнопки «Загрузить данные…»
    await input.setInputFiles(file('hifz-backup-test.json', JSON.stringify(backup)));
    await expect(page.getByText('Данные загружены: 2 прочтений, 1 ошибок')).toBeVisible();
    await input.setInputFiles(file('hifz-backup-test.json', JSON.stringify(backup)));
    await expect(page.getByText('Данные загружены: 0 прочтений, 0 ошибок')).toBeVisible();
    await input.setInputFiles(file('hifz-backup-bad.json', '{"events": 1}'));
    await expect(page.getByText('Неверный файл')).toBeVisible();
    const [n] = await backend.sql<{ r: number; m: number }>(
      `select (select count(*)::int from readings where user_id = $1) r, (select count(*)::int from word_marks where user_id = $1) m`,
      [ME],
    );
    expect(n).toEqual({ r: READS_SEEDED + 2, m: 3 });
    // Текущая неделя, назначенная устазом, не изменилась; прошлая — из файла
    const weeks = await backend.sql<{ week_start: string; page_a: number }>(`select to_char(week_start, 'YYYY-MM-DD') week_start, page_a from week_pages where user_id = $1 order by 1`, [ME]);
    expect(weeks).toEqual([
      { week_start: prev, page_a: 10 },
      { week_start: seed.week, page_a: PAGE_A },
    ]);
    // AC-29: прошлая неделя появилась в «Прошлых неделях»
    await page.goto('/week');
    await expect(page.getByText(/^Прошлые недели$/i)).toBeVisible();
    await expect(page.getByText(/A 2\/30 · B 0\/30/)).toBeVisible();
    await expect(page.getByText('не успел')).toBeVisible();
  });

  test('AC-42: ученик видит только свои данные; /students и /group → «Чтение»; RPC устаза — forbidden', async ({ page, backend, seed }) => {
    // У одногруппника тоже есть ошибка и фрагмент
    await rpc(backend, 'ustaz', 'mark_word', { p_user: PEOPLE.nopage.id, p_word_key: '1:1:1', p_page: 1, p_word: 'بِسۡمِ', p_note: 'чужое' });
    const other = (await rpc(backend, 'nopage', 'save_goal', { p_id: null, p_user: null, p_surah: 112, p_from: 1, p_to: 4, p_due: null, p_reps: null })).data as { id: string };
    await loginAs(page, ROLE, '/students');
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await page.goto('/group');
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await page.goto(`/students/${PEOPLE.nopage.id}`);
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByText(PEOPLE.nopage.name)).toHaveCount(0);
    const me = { uid: ME };
    for (const t of ['word_marks', 'readings', 'week_pages', 'hifz_goals']) {
      const rows = (await backend.select(me, t, new URLSearchParams())) as { user_id: string }[];
      expect(rows.length, t).toBeGreaterThan(0);
      expect(rows.every((r) => r.user_id === ME), `${t}: только свои`).toBe(true);
    }
    const other1 = PEOPLE.nopage.id;
    for (const [fn, args] of [
      ['student_week', { p_user: other1 }],
      ['student_stats', { p_user: other1 }],
      ['student_goals', { p_user: other1 }],
      ['goal_detail', { p_id: other.id }],
      ['group_students', { p_gym: seed.g1 }],
      ['assign_page', { p_gym: seed.g1, p_user: other1, p_page: 5 }],
      ['set_student_reps', { p_gym: seed.g1, p_user: other1, p_reps: 5 }],
      ['set_part_verdict', { p_gym: seed.g1, p_user: ME, p_week: seed.week, p_part: 'A', p_passed: true, p_comment: null }],
      ['set_goal_verdict', { p_id: seed.goalOwn, p_passed: true }],
      ['set_member_role', { p_gym: seed.g1, p_user: other1, p_role: 'ustaz' }],
      ['remove_member', { p_gym: seed.g1, p_user: other1 }],
      ['update_group_settings', { p_gym: seed.g1, p_lesson_sun: '17:00', p_lesson_thu: '21:00', p_morning_at: '08:00', p_reps: 30 }],
    ] as const)
      await expectRpcError(backend, ROLE, fn, args as Record<string, unknown>, 'forbidden');
  });

  test('AC-47: старые адреса TopTeam уводят на «Чтение»', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    for (const path of ['/feed', '/leaderboard', '/profile', '/athlete/1', '/stats', '/wod/new']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/127\.0\.0\.1:\d+\/$/);
      await expect(plus(page)).toBeVisible();
    }
  });

  test('AC-5: вторая группа — already_in_group с названием текущей группы', async ({ backend }) => {
    const r = await rpc(backend, ROLE, 'join_group', { p_code: GROUP2.code });
    expect(r.error).toBe('already_in_group');
    const rows = await backend.sql(`select 1 from gym_members where user_id = $1`, [ME]);
    expect(rows).toHaveLength(1);
  });

  test('AC-5: ссылка-приглашение во вторую группу — текст «Вы уже состоите в группе «Стенд Медресе»»', async ({ page, backend }) => {
    await loginAs(page, ROLE, `/join/${GROUP2.code}`);
    await expect(page.getByText('Вы уже состоите в группе «Стенд Медресе»')).toBeVisible({ timeout: 5000 });
    expect(await backend.sql(`select 1 from gym_members where user_id = $1`, [ME])).toHaveLength(1);
  });

  // ===== Заучивание =====

  test('AC-49: «Заучивание» — группы по статусам, строка фрагмента, «Поставил устаз»', async ({ page, backend, seed }) => {
    await rpc(backend, ROLE, 'set_goal_ready', { p_id: seed.goalOwn, p_ready: true });
    await loginAs(page, ROLE, '/hifz');
    await expect(page.getByRole('heading', { name: /В работе · 1/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /К сдаче · 1/i })).toBeVisible();
    const ustazRow = page.getByRole('link', { name: /Аль-Мульк · аяты 1–10/ });
    await expect(ustazRow).toContainText('Поставил устаз');
    await expect(ustazRow).toContainText('В работе');
    await expect(ustazRow).toContainText(/до (Вс|Пн|Вт|Ср|Чт|Пт|Сб) \d\d\.\d\d/);
    await expect(ustazRow).toContainText('0 повторений');
    const own = page.getByRole('link', { name: /Ан-Наба · аяты 1–5/ });
    await expect(own).toContainText('Готов к сдаче');
    await expect(own).toContainText('0/10 повторений');
    await expect(own).not.toContainText('Поставил устаз');
    await expectNoHScroll(page);
  });

  test('AC-50: «Новая цель» — шторка (сура с поиском, аяты, срок, повторения) → фрагмент в «В работе»', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/hifz');
    await page.getByRole('button', { name: /Новая цель/ }).click();
    await expect(page.getByText('Новая цель', { exact: true })).toBeVisible();
    await expect(page.getByTestId('surah-list').getByRole('button')).toHaveCount(114);
    await page.getByRole('textbox', { name: 'Название или номер суры' }).fill('67');
    await page.getByTestId('surah-list').getByRole('button', { name: /Аль-Мульк/ }).click();
    await expect(page.getByLabel('Срок')).not.toHaveValue(''); // по умолчанию — ближайший урок
    await page.getByLabel('Аят с').fill('10');
    await page.getByLabel('Аят по').fill('20');
    await page.getByLabel('Повторений').fill('15');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByRole('link', { name: /Аль-Мульк · аяты 10–20/ })).toContainText('0/15 повторений');
    await expect(page.getByRole('heading', { name: /В работе · 3/i })).toBeVisible();
    const [g] = await backend.sql<{ by_ustaz: boolean }>(`select by_ustaz from hifz_goals where user_id = $1 and surah = 67 and ayah_from = 10`, [ME]);
    expect(g.by_ustaz).toBe(false);
  });

  test('AC-51: проверки — «В суре Аль-Мульк 30 аятов», «Начальный аят больше конечного», срок в прошлом', async ({ page, backend, seed }) => {
    const count = async () => (await backend.sql(`select 1 from hifz_goals where user_id = $1`, [ME])).length;
    await loginAs(page, ROLE, '/hifz');
    await page.getByRole('button', { name: /Новая цель/ }).click();
    await page.getByRole('textbox', { name: 'Название или номер суры' }).fill('Мульк');
    await page.getByTestId('surah-list').getByRole('button', { name: /Аль-Мульк/ }).click();
    await page.getByLabel('Аят с').fill('10');
    await page.getByLabel('Аят по').fill('31');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('В суре Аль-Мульк 30 аятов')).toBeVisible();
    await page.getByLabel('Аят с').fill('20');
    await page.getByLabel('Аят по').fill('10');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByText('Начальный аят больше конечного')).toBeVisible();
    expect(await count()).toBe(2);
    // То же на сервере
    const base = { p_id: null, p_user: null, p_surah: 67, p_reps: null };
    await expectRpcError(backend, ROLE, 'save_goal', { ...base, p_from: 10, p_to: 31, p_due: null }, 'invalid_ayah');
    await expectRpcError(backend, ROLE, 'save_goal', { ...base, p_from: 20, p_to: 10, p_due: null }, 'invalid_range');
    await expectRpcError(backend, ROLE, 'save_goal', { ...base, p_from: 0, p_to: 10, p_due: null }, 'invalid_ayah');
    await expectRpcError(backend, ROLE, 'save_goal', { ...base, p_from: 1, p_to: 10, p_due: addDays(seed.week, -1) }, 'invalid_due');
    expect(await count()).toBe(2);
  });

  test('AC-52: не больше 10 открытых фрагментов — кнопка неактивна с подсказкой, RPC — too_many_goals', async ({ page, backend }) => {
    for (let s = 100; s < 108; s++) await rpc(backend, ROLE, 'save_goal', { p_id: null, p_user: null, p_surah: s, p_from: 1, p_to: 2, p_due: null, p_reps: null });
    await expectRpcError(backend, ROLE, 'save_goal', { p_id: null, p_user: null, p_surah: 110, p_from: 1, p_to: 2, p_due: null, p_reps: null }, 'too_many_goals');
    await loginAs(page, ROLE, '/hifz');
    await expect(page.getByRole('button', { name: /Новая цель/ })).toBeDisabled();
    await expect(page.getByText('Не больше 10 целей заучивания одновременно')).toBeVisible();
  });

  test('AC-53: экран фрагмента — шапка, лист без выделения фрагмента, диапазон под листом, кольцо, +1 и отмена, «Готов к сдаче»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `/hifz/${seed.goalOwn}`);
    const head = page.getByTestId('goal-head');
    await expect(head).toContainText('Ан-Наба · аяты 1–5');
    await expect(head).toContainText('В работе');
    await expect(head).toContainText(/до (Вс|Пн|Вт|Ср|Чт|Пт|Сб) \d\d\.\d\d/);
    // Лист — как обычный мусхаф (изменено 2026-12-17): аяты фрагмента не выделены, остальное не приглушено
    await expect(page.locator('[data-k^="78:3:"]').first()).toBeVisible();
    await expect(page.locator('[data-p] .fg, [data-p].frag, [data-p] .fa')).toHaveCount(0);
    await expect(page.locator('[data-p] .rh')).toHaveCount(0);
    await expect(page.getByTestId('goal-range')).toHaveText('Ан-Наба · аяты 1–5');
    await expect(page.getByTestId('page-chip')).toHaveText('Стр. 582 · Джуз 30 · Ан-Наба'); // AC-34a
    const gplus = page.getByRole('button', { name: /^Повторил фрагмент: \+1/ });
    await expect(gplus).toHaveAccessibleName(/0 \/ 10$/);
    await gplus.click();
    await expect(gplus).toHaveAccessibleName(/1 \/ 10$/);
    await expect.poll(async () => (await backend.sql(`select 1 from readings where goal_id = $1 and undone_at is null`, [seed.goalOwn])).length).toBe(1);
    await page.getByRole('button', { name: 'Отменить последнее повторение' }).click();
    await expect(gplus).toHaveAccessibleName(/0 \/ 10$/);
    await expect(page.getByRole('button', { name: 'Готов к сдаче' })).toBeVisible();
    await expectNoHScroll(page);
    // Фрагмент без «Повторений» — без кольца; фрагмент на нескольких листах — «Стр. p (1/n)»
    const long = (await rpc(backend, ROLE, 'save_goal', { p_id: null, p_user: null, p_surah: 67, p_from: 1, p_to: 30, p_due: null, p_reps: null })).data as { id: string };
    await page.goto(`/hifz/${long.id}`);
    await expect(page.getByText(/^Стр\. 562 \(1\/\d\)$/)).toBeVisible();
    await page.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(page.getByText(/^Стр\. 563 \(2\/\d\)$/)).toBeVisible();
  });

  test('AC-54: повторения фрагмента не идут в A/B, но идут во «Всего повторений»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `/hifz/${seed.goalUstaz}`);
    const gplus = page.getByRole('button', { name: /^Повторил фрагмент: \+1/ });
    await gplus.click();
    await expect.poll(async () => (await backend.sql(`select 1 from readings where goal_id = $1`, [seed.goalUstaz])).length).toBe(1);
    const w = (await rpc(backend, ROLE, 'student_week', {})).data as { parts: Record<'A' | 'B', { count: number }> };
    expect(w.parts.A.count + w.parts.B.count).toBe(READS_SEEDED);
    await page.goto('/week');
    await expect(stat(page, 'Всего повторений')).toHaveText(String(READS_SEEDED + 1));
    await expect(stat(page, 'Серия дней')).toHaveText('1');
  });

  test('AC-55: «Готов к сдаче» → статус «Готов к сдаче»; «Ещё не готов» возвращает «В работе»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `/hifz/${seed.goalOwn}`);
    await page.getByRole('button', { name: 'Готов к сдаче' }).click();
    await expect(page.getByTestId('goal-head')).toContainText('Готов к сдаче');
    await expect.poll(async () => (await backend.sql<{ status: string }>(`select status from hifz_goals where id = $1`, [seed.goalOwn]))[0].status).toBe('ready');
    await page.getByRole('button', { name: 'Ещё не готов' }).click();
    await expect(page.getByTestId('goal-head')).toContainText('В работе');
    await expect.poll(async () => (await backend.sql<{ status: string }>(`select status from hifz_goals where id = $1`, [seed.goalOwn]))[0].status).toBe('active');
  });

  test('AC-56: свой фрагмент можно изменить и удалить с подтверждением; фрагмент устаза — нет; сданный — goal_closed', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `/hifz/${seed.goalOwn}`);
    await page.getByRole('button', { name: 'Изменить' }).click();
    await expect(page.getByText('Изменить цель', { exact: true })).toBeVisible();
    await page.getByLabel('Аят по').fill('7');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByTestId('goal-head')).toContainText('Ан-Наба · аяты 1–7');
    await page.getByRole('button', { name: 'Изменить' }).click();
    await page.getByRole('button', { name: 'Удалить цель' }).click();
    await expect(page.getByText('Удалить цель Ан-Наба 1–7?')).toBeVisible();
    await page.getByRole('button', { name: 'Да, удалить' }).click();
    await expect.poll(async () => (await backend.sql(`select 1 from hifz_goals where id = $1`, [seed.goalOwn])).length).toBe(0);
    // Фрагмент от устаза: кнопки «Изменить» нет, RPC — forbidden
    await page.goto(`/hifz/${seed.goalUstaz}`);
    await expect(page.getByTestId('goal-head')).toContainText('Поставил устаз');
    await expect(page.getByRole('button', { name: 'Изменить' })).toHaveCount(0);
    await expectRpcError(backend, ROLE, 'save_goal', { p_id: seed.goalUstaz, p_user: null, p_surah: 67, p_from: 1, p_to: 5, p_due: null, p_reps: null }, 'forbidden');
    await expectRpcError(backend, ROLE, 'delete_goal', { p_id: seed.goalUstaz }, 'forbidden');
    // Сданный свой фрагмент — goal_closed
    const mine = (await rpc(backend, ROLE, 'save_goal', { p_id: null, p_user: null, p_surah: 112, p_from: 1, p_to: 4, p_due: null, p_reps: null })).data as { id: string };
    await rpc(backend, 'ustaz', 'set_goal_verdict', { p_id: mine.id, p_passed: true });
    await expectRpcError(backend, ROLE, 'save_goal', { p_id: mine.id, p_user: null, p_surah: 112, p_from: 1, p_to: 3, p_due: null, p_reps: null }, 'goal_closed');
    await page.goto(`/hifz/${mine.id}`);
    await expect(page.getByTestId('goal-head')).toContainText('Сдал ✓');
    await expect(page.getByRole('button', { name: 'Изменить' })).toHaveCount(0);
  });

  test('AC-57: ученик не ставит вердикт, не создаёт фрагмент другому, не видит и не повторяет чужие', async ({ backend }) => {
    const other = (await rpc(backend, 'nopage', 'save_goal', { p_id: null, p_user: null, p_surah: 112, p_from: 1, p_to: 4, p_due: null, p_reps: null })).data as { id: string };
    const own = (await rpc(backend, ROLE, 'student_goals', {})).data as { id: string }[] | { list: { id: string }[] };
    expect(JSON.stringify(own)).not.toContain(other.id);
    await expectRpcError(backend, ROLE, 'set_goal_verdict', { p_id: other.id, p_passed: true }, 'forbidden');
    await expectRpcError(backend, ROLE, 'save_goal', { p_id: null, p_user: PEOPLE.nopage.id, p_surah: 67, p_from: 1, p_to: 5, p_due: null, p_reps: null }, 'forbidden');
    await expectRpcError(backend, ROLE, 'goal_detail', { p_id: other.id }, 'forbidden');
    await expectRpcError(backend, ROLE, 'student_goals', { p_user: PEOPLE.nopage.id }, 'forbidden');
    const r = await rpc(backend, ROLE, 'sync_reps', { p_ops: [{ id: randomUUID(), op: 'add', kind: 'goal', goal: other.id, at: Date.now() }] });
    expect(JSON.stringify(r.data ?? r.error)).toContain('forbidden');
    expect(await backend.sql(`select 1 from readings where goal_id = $1`, [other.id])).toHaveLength(0);
  });

  test('AC-61: итоги — «Выучено аятов: 30», «Выучено сур: 1», «Сданные фрагменты»', async ({ page, backend }) => {
    for (const [from, to] of [
      [1, 15],
      [10, 30],
    ]) {
      const g = (await rpc(backend, 'ustaz', 'save_goal', { p_id: null, p_user: ME, p_surah: 67, p_from: from, p_to: to, p_due: null, p_reps: null })).data as { id: string };
      await rpc(backend, 'ustaz', 'set_goal_verdict', { p_id: g.id, p_passed: true });
    }
    await loginAs(page, ROLE, '/week');
    await expect(stat(page, 'Выучено аятов')).toHaveText('30');
    await expect(stat(page, 'Выучено сур')).toHaveText('1');
    await expect(page.getByTestId('passed-goals')).toContainText('Аль-Мульк 10–30');
    await expect(page.getByTestId('passed-goals')).toContainText('Аль-Мульк 1–15');
    await page.goto('/hifz');
    await expect(page.getByRole('heading', { name: /Сданные · 2/i })).toBeVisible();
    await expect(page.getByText('Сдал ✓').first()).toBeVisible();
  });

  test('390px: экраны ученика без горизонтального скролла', async ({ page, seed }) => {
    await loginAs(page, ROLE, '/');
    await expect(plus(page)).toBeVisible();
    for (const path of ['/', '/week', '/hifz', `/hifz/${seed.goalOwn}`, '/mushaf', '/errors', '/more']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(page.viewportSize()!.width).toBe(390);
      await expectNoHScroll(page);
    }
  });
});

test.describe(`hifz · ${ROLE} · первый вход`, () => {
  test.use({ guideSeen: false });
  test('AC-36: «Как пользоваться» — сторис открываются сами при первом входе ученика один раз и по кнопке', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    const guide = page.getByRole('dialog', { name: 'Как пользоваться' });
    await expect(guide).toBeVisible();
    await expectNoHScroll(page);
    await guide.getByRole('button', { name: /Закрыть/ }).first().click();
    await expect(guide).toHaveCount(0);
    await page.reload();
    await expect(plus(page)).toBeVisible();
    await expect(guide).toHaveCount(0);
    // Первый вход — чистый лист «Чтения»: нижнее меню появляется по нажатию на лист (решение 2026-12-22)
    await page.locator('[data-p] [data-k]').first().click();
    await page.getByRole('link', { name: 'Я', exact: true }).click();
    await page.getByText('Как пользоваться', { exact: true }).click();
    await expect(guide).toBeVisible();
  });
});

// AC-35: мусхаф и шрифт кешируются service worker'ом PWA — здесь он включён (в остальных тестах выключен)
test.describe(`hifz · ${ROLE} · офлайн-мусхаф`, () => {
  test.use({ serviceWorkers: 'allow' });
  test('AC-35: после первой загрузки мусхаф открывается без сети', async ({ page, backend, context }) => {
    await loginAs(page, ROLE, '/mushaf');
    await expect(page.locator('[data-p="1"]')).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // Вторая загрузка уже через service worker: он кладёт мусхаф и шрифт в кеш
    await page.reload();
    await expect(page.locator('[data-p="1"]')).toBeVisible();
    await expect
      .poll(() => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('mushaf-')).length))
      .toBe(1);
    backend.offline = true;
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('Стр. 1 / 604')).toBeVisible();
    await expect(page.locator('[data-p="1"] [data-k="1:1:1"]')).toBeVisible();
    await page.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(page.locator('[data-p="2"]')).toBeVisible();
    await expect(page.getByText('Не удалось загрузить мусхаф. Проверь интернет.')).toHaveCount(0);
  });
});

// ===== Дизайн: темы и контраст (AC-62…AC-65) =====
const SHEET = '[data-p]';
const SHEET_WORD = '[data-p] [data-k$=":1"]';

/** AC-65 на вычисленных цветах: «Мусхаф» (лист, слово-ошибка, подсвеченное слово из «Ошибок»), «Чтение», «Ошибки» (интерфейс). */
async function checkContrast(page: Page, goalId: string) {
  await loginAs(page, ROLE, `/mushaf?p=${PAGE_A}`);
  await expect(page.locator(SHEET).first()).toBeVisible();
  const sheet = rgb(await cssColor(page, SHEET, '--sheet'));
  const sheetHi = rgb(await cssColor(page, SHEET, '--sheet-hi'));
  const ink = (await colorsOf(page, SHEET_WORD)).fg;
  expect(contrast(ink, sheet), 'арабский текст к листу').toBeGreaterThanOrEqual(7);
  expect(contrast(ink, sheetHi), 'арабский текст к светлой части листа').toBeGreaterThanOrEqual(7);
  const mk = `[data-k="${WORDS.ustaz.key}"]`;
  expect(contrast(rgb(await cssColor(page, mk, 'box-shadow')), sheet), 'рамка слова-ошибки к листу').toBeGreaterThanOrEqual(3);
  expect(contrast((await colorsOf(page, mk)).fg, over(await cssColor(page, mk, 'background-color'), sheet)), 'текст на ошибке').toBeGreaterThanOrEqual(7);
  const ui = await colorsOf(page, 'nav a');
  expect(contrast(ui.fg, ui.bg), 'подписи вкладок').toBeGreaterThanOrEqual(4.5);
  // Подсветка — слово, открытое из «Ошибок» (?hl=); фрагмент на листе больше не подсвечивается (AC-53, 2026-12-17)
  const plain = await page.locator('[data-p] [data-k]:not(.mk)').first().getAttribute('data-k');
  await page.goto(`/mushaf?p=${PAGE_A}&hl=${plain}`);
  const hl = rgb(await cssColor(page, '[data-k].hl', 'background-color'));
  const hlInk = (await colorsOf(page, '[data-k].hl')).fg;
  expect(contrast(hlInk, hl), 'арабский текст на подсветке').toBeGreaterThanOrEqual(7);
  expect(Math.max(contrast(hl, hlInk), contrast(hl, sheet)), 'подсветка к тексту или листу').toBeGreaterThanOrEqual(3);
  for (const path of ['/', '/errors']) {
    await page.goto(path);
    const h = await colorsOf(page, path === '/' ? 'a[href="/week"]' : 'h1');
    expect(contrast(h.fg, h.bg), `${path}: текст интерфейса`).toBeGreaterThanOrEqual(4.5);
  }
}

test.describe(`hifz · ${ROLE} · тема «Бумага» (по умолчанию)`, () => {
  test('AC-62: лист тёплый бумажный (R − B ≥ 20), текст тёмный и тёплый, чисто белого нет ни на одном экране', async ({ page, seed }) => {
    await loginAs(page, ROLE, '/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
    for (const path of ['/', `/mushaf?p=${PAGE_A}`, `/hifz/${seed.goalOwn}`]) {
      await page.goto(path);
      await expect(page.locator(SHEET).first()).toBeVisible();
      // Фон листа — градиент от --sheet-hi к --sheet: проверяем оба цвета
      for (const v of ['--sheet', '--sheet-hi']) {
        const bg = rgb(await cssColor(page, SHEET, v));
        expect(bg[0] - bg[2], `${path}: R − B ${v} ${bg}`).toBeGreaterThanOrEqual(20);
        expect(bg, path).not.toEqual([255, 255, 255]);
      }
      const fg = (await colorsOf(page, SHEET_WORD)).fg;
      expect(lum(fg), `${path}: текст листа тёмный ${fg}`).toBeLessThan(0.05);
      expect(fg[0], `${path}: текст тёплый ${fg}`).toBeGreaterThanOrEqual(fg[2]);
    }
    for (const path of ['/', '/week', '/hifz', `/hifz/${seed.goalOwn}`, '/mushaf', '/errors', '/more']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await whiteOrLight(page, { lightBg: false }), path).toEqual([]);
    }
  });

  test('AC-65: контраст в «Бумаге» — лист ≥ 7, интерфейс ≥ 4.5, ошибка и подсветка ≥ 3, текст на ошибке и подсветке ≥ 7', async ({ page, seed }) => {
    await checkContrast(page, seed.goalOwn);
  });
});

test.describe(`hifz · ${ROLE} · тема «Ночь»`, () => {
  test.use({ theme: 'night' });
  test('AC-63: «Ночь» — фон приложения и листа тёмный (≤ 12 %), нет белого текста и светлых фонов; шторки и сторис тоже тёмные', async ({ page, seed }) => {
    await loginAs(page, ROLE, '/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    for (const path of ['/', '/week', '/hifz', `/hifz/${seed.goalOwn}`, `/mushaf?p=${PAGE_A}`, '/errors', '/more']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const body = await colorsOf(page, 'body');
      expect(lum(body.bg), `${path}: фон приложения ${body.bg}`).toBeLessThanOrEqual(0.12);
      if (await page.locator(SHEET).count()) {
        for (const v of ['--sheet', '--sheet-hi']) {
          const bg = rgb(await cssColor(page, SHEET, v));
          expect(lum(bg), `${path}: ${v} ${bg}`).toBeLessThanOrEqual(0.12);
        }
        const fg = (await colorsOf(page, SHEET_WORD)).fg;
        expect(fg, `${path}: текст листа не белый`).not.toEqual([255, 255, 255]);
        expect(fg[0], `${path}: текст листа тёплый ${fg}`).toBeGreaterThanOrEqual(fg[2]);
      }
      expect(await whiteOrLight(page, { lightBg: true }), path).toEqual([]);
    }
    // Шторка слова
    await page.goto(`/mushaf?p=${PAGE_A}`);
    await word(page, WORDS.own.key).click(); // в «Мусхафе» — по-прежнему нажатием
    await expect(page.getByTestId('word-big')).toBeVisible();
    expect(await whiteOrLight(page, { lightBg: true }), 'шторка слова').toEqual([]);
  });

  test('AC-65: контраст в «Ночи» — лист ≥ 7, интерфейс ≥ 4.5, ошибка и подсветка ≥ 3, текст на ошибке и подсветке ≥ 7', async ({ page, seed }) => {
    await checkContrast(page, seed.goalOwn);
  });
});

test.describe(`hifz · ${ROLE} · переключатель темы`, () => {
  test('AC-64: «Бумага / Ночь / Как в системе» — сразу, без перезагрузки; выбор сохраняется; theme-color совпадает с фоном', async ({ page }) => {
    await loginAs(page, ROLE, '/more');
    await page.evaluate(() => ((window as unknown as { __noReload: number }).__noReload = 1));
    await page.getByRole('button', { name: 'Ночь', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    expect(await page.evaluate(() => (window as unknown as { __noReload?: number }).__noReload)).toBe(1); // без перезагрузки
    const meta = page.locator('meta[name="theme-color"]');
    const bodyBg = async () => (await colorsOf(page, 'body')).bg;
    const metaRgb = async () => {
      const hex = (await meta.getAttribute('content'))!;
      return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    };
    expect(await metaRgb()).toEqual(await bodyBg());
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await page.getByRole('button', { name: 'Бумага', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
    expect(await metaRgb()).toEqual(await bodyBg());
    // «Как в системе» следует за системой без перезагрузки
    await page.getByRole('button', { name: 'Как в системе', exact: true }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
    expect(await page.evaluate(() => localStorage.getItem('kz.theme'))).toBe('system');
  });
});

// Полноэкранный Telegram (lib/telegram.ts → html.tg-app и --tg-* переменные): как их ставит клиент на iPhone в fullscreen
const TG_FULLSCREEN = { '--tg-safe-area-inset-top': '47px', '--tg-content-safe-area-inset-top': '46px', '--tg-safe-area-inset-bottom': '34px', '--tg-viewport-stable-height': '844px' };
async function tgFullscreen(page: Page, on = true) {
  await page.evaluate(([vars, on]) => {
    const r = document.documentElement;
    r.classList.toggle('tg-app', on as boolean);
    r.classList.toggle('tg-fullscreen', on as boolean);
    for (const [k, v] of Object.entries(vars as Record<string, string>)) {
      if (on) r.style.setProperty(k, v);
      else r.style.removeProperty(k);
    }
  }, [TG_FULLSCREEN, on] as const);
}
/** AC-34a: чип листа — в полосе кнопок Telegram (47…93 px), по центру и не шире промежутка между «Закрыть» и «⋯». */
async function expectChipInTgStrip(page: Page) {
  const r = await page.getByTestId('page-chip').evaluate((e) => {
    const b = e.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
  });
  expect(r.top).toBeGreaterThanOrEqual(47);
  expect(r.bottom).toBeLessThanOrEqual(47 + 46);
  expect(r.left).toBeGreaterThanOrEqual(96);
  expect(r.right).toBeLessThanOrEqual(390 - 96);
}
for (const theme of ['paper', 'night'] as const) {
  test.describe(`hifz · ${ROLE} · Telegram на весь экран · ${theme}`, () => {
    test.use({ theme });
    test('fullscreen: заголовок ниже кнопок Telegram, чип листа между кнопками (AC-34a), меню над полосой жестов, 390px без скролла вбок; выход — как было', async ({ page, seed }) => {
      await loginAs(page, ROLE, '/');
      await expect(plus(page)).toBeVisible();
      const padTop = () => page.locator('main').evaluate((e) => parseFloat(getComputedStyle(e).paddingTop));
      const navPad = () => page.getByRole('navigation').last().evaluate((e) => parseFloat(getComputedStyle(e).paddingBottom));
      const before = await padTop();
      await tgFullscreen(page);
      expect(await padTop()).toBe(20 + 47 + 46);
      expect(await navPad()).toBe(34);
      expect(await page.locator('#root').evaluate((e) => parseFloat(getComputedStyle(e).minHeight))).toBe(844);
      await expectNoHScroll(page);
      for (const path of ['/mushaf', '/week', '/hifz']) {
        await page.goto(path);
        await tgFullscreen(page);
        await page.waitForLoadState('networkidle');
        await expectNoHScroll(page);
      }
      await page.goto('/mushaf');
      await tgFullscreen(page);
      await expect(page.locator('[data-p]').first()).toBeVisible();
      await page.setViewportSize({ width: 390, height: 500 }); // лист выше окна — есть что листать
      await page.evaluate(() => window.scrollTo(0, 2000));
      const bar = page.locator('.sticky').first();
      await expect.poll(() => bar.evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(47 + 46);
      // Над прокрученным листом — фон темы, а не лист (м4 ревью group-page); чип — в полосе кнопок Telegram
      expect(await page.evaluate(() => document.elementFromPoint(20, 70)?.className)).toBe('page-chip-mask');
      await expectChipInTgStrip(page);
      // «Чтение» и фрагмент: чип в полосе кнопок, лист и шапка экрана ниже неё
      for (const path of ['/', `/hifz/${seed.goalOwn}`]) {
        await page.goto(path);
        await tgFullscreen(page);
        await expect(page.locator('[data-p]').first()).toBeVisible();
        await expectChipInTgStrip(page);
        expect(await page.locator('[data-p]').first().evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThanOrEqual(47 + 46);
        // reading-compact: чип — кнопка, и в центре чипа сверху лежит именно она (не заливка и не шапка экрана)
        const hit = await page.getByTestId('page-chip').evaluate((e) => {
          const b = e.getBoundingClientRect();
          const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return Boolean(el && e.contains(el) && el.closest('button'));
        });
        expect(hit, `чип на ${path} нажимается`).toBe(true);
        await page.evaluate(() => window.scrollTo(0, 2000));
        expect(await page.evaluate(() => document.elementFromPoint(20, 70)?.className)).toBe('page-chip-mask');
        await expectNoHScroll(page);
      }
      // Нажатие на чип в полосе кнопок Telegram открывает «Мусхаф» на этой странице
      await page.goto('/');
      await tgFullscreen(page);
      await page.getByTestId('page-chip').getByRole('button').click();
      await expect(page).toHaveURL(/\/mushaf\?p=\d+$/);
      // Выход из полноэкранного режима — отступы как в обычном окне
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/');
      await tgFullscreen(page, false);
      expect(await padTop()).toBe(before);
      // Вне fullscreen чип — строка над листом, заливки нет
      await expect(page.getByTestId('page-chip')).toHaveCSS('position', 'static');
      await expect(page.locator('.page-chip-mask')).toBeHidden();
    });
  });
}

test.describe(`hifz · ${ROLE} · тёмный телефон, тема не выбрана`, () => {
  test.use({ colorScheme: 'dark', theme: null });
  test('AC-64: при первом запуске на тёмном телефоне открывается «Ночь»', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#101820'); // фон «Ночи» — решение человека 2026-12-17
  });
});
