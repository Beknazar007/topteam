// group-progress — ученик (Бакыт Окуучуев): видит, кто сколько прочитал в группе, только смотрит (GP-1…GP-18).
// Спека specs/group-progress.md. Числа сверяются с ответом настоящего RPC group_progress на базе стенда.
import crypto from 'node:crypto';
import { test, expect, loginAs, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import { NP, ST, openCurrent, openPrev, progressOf, rowOf, seedPrevPart } from './data';

const ROLE = 'student' as const;

test.describe(`group-progress · ${ROLE}`, () => {
  test('GP-1, GP-3: карточка «Прогресс группы» первой на «Неделе» (≥ 48px) → /progress; порядок блоков; без горизонтального скролла', async ({ page }) => {
    await loginAs(page, ROLE, '/week');
    const card = page.getByTestId('progress-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Прогресс группы');
    await expect(card).toContainText('Кто сколько прочитал');
    expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    // Первая карточка под заголовком: выше любой другой карточки экрана
    const cardTop = (await card.boundingBox())!.y;
    const tops = await page.locator('main .card, .card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(cardTop - 1);
    await card.click();
    await expect(page).toHaveURL(/\/progress$/);
    await expect(page.getByRole('heading', { name: 'Прогресс группы' })).toBeVisible();
    await expect(page.getByTestId('progress-list')).toBeVisible();
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    const order = [await y('part-switch'), await y('day-chips'), await y('progress-summary'), await y('progress-list')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(await y('progress-back')).toBeLessThan(order[0]);
    // Стрелки и чипы — не меньше 44×44
    for (const el of [page.getByTestId('part-prev'), page.getByTestId('part-next'), page.getByTestId('lesson-chip'), page.getByTestId('day-chip').first()]) {
      const b = (await el.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.width).toBeGreaterThanOrEqual(44);
    }
    await expectNoHScroll(page);
    await page.getByTestId('progress-back').click();
    await expect(page).toHaveURL(/\/week$/);
  });

  test('GP-4, GP-5, GP-6, GP-11, GP-13: текущая часть — «Сегодня», обе цифры, «Вы», сортировка, нет будущих дней, итог неактивен', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    const cur = await openCurrent(page, backend, ROLE, seed.g1);
    // Чипы — дни части до сегодня (будущих нет), последний — «Сегодня», затем «Итог к уроку»
    await expect(page.getByTestId('day-chip')).toHaveCount(cur.days.length);
    await expect(page.getByTestId('day-chip').last()).toHaveText('Сегодня');
    await expect(page.getByTestId('day-chip').last()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('lesson-chip')).toHaveText('Итог к уроку');
    await expect(page.getByTestId('lesson-soon')).toHaveText(/^Урок (Вс 18:00|Чт 21:00) — итог появится в начале урока$/);
    await expect(page.getByTestId('part-next')).toBeDisabled();
    await expect(page.getByTestId('part-label')).toHaveText(new RegExp(`^Часть ${cur.part} · \\d\\d\\.\\d\\d–\\d\\d\\.\\d\\d$`));
    // Строки: Бакыт (3 прочтения) выше Нурлана (0) — GP-6; «Вы» и выделение только у себя — GP-5
    const rows = page.getByTestId('progress-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(ST);
    await expect(rows.nth(1)).toContainText(NP);
    await expect(rowOf(page, ST).getByTestId('me-badge')).toHaveText('Вы');
    await expect(rowOf(page, NP).getByTestId('me-badge')).toHaveCount(0);
    await expect(rowOf(page, ST)).toHaveAttribute('data-me', '1');
    await expect(rowOf(page, ST).locator('.card')).toHaveClass(/bg-accent\/10/);
    await expect(rowOf(page, NP).locator('.card')).not.toHaveClass(/bg-accent\/10/);
    // GP-4: за часть и за день — сразу, числа как у сервера
    for (const r of cur.students) {
      const d = r.days[r.days.length - 1];
      const row = rowOf(page, r.name);
      await expect(row.getByTestId('part-count')).toHaveText(`${d.total}/${r.reps}${d.total >= r.reps ? ' ✓' : ''}`);
      await expect(row.getByTestId('day-cell')).toContainText('Сегодня');
      await expect(row.getByTestId('day-count')).toHaveText(`${d.read}/${d.norm}${!d.goal && d.done ? ' ✓' : ''}`);
    }
    expect(cur.students.find((s) => s.name === ST)!.total).toBe(3);
    await expect(rowOf(page, NP).getByTestId('part-count')).toHaveText('0/30');
    const k = cur.students.filter((s) => s.days[s.days.length - 1].done).length;
    await expect(page.getByTestId('progress-summary')).toHaveText(`Норму выполнили: ${k} из 2`);
    await expectNoHScroll(page);
  });

  test('GP-9, GP-10, GP-12, GP-14: прошлая часть — итог к уроку, чипы дней меняют обе цифры', async ({ page, backend, seed }) => {
    await seedPrevPart(backend, seed.g1);
    await loginAs(page, ROLE, '/progress');
    const prev = await openPrev(page, backend, ROLE, seed.g1);
    // Прошедшая часть открывается на «Итог к уроку» (GP-14), колонки дня нет (GP-12)
    await expect(page.getByTestId('lesson-chip')).toBeEnabled();
    await expect(page.getByTestId('lesson-chip')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('lesson-soon')).toHaveCount(0);
    await expect(page.getByTestId('progress-summary')).toHaveText('Дошли до цели: 1 из 2');
    await expect(rowOf(page, ST).getByTestId('lesson-mark')).toHaveText('✓ Дошёл');
    await expect(rowOf(page, NP).getByTestId('lesson-mark')).toHaveText('Не дошёл');
    await expect(rowOf(page, ST).getByTestId('part-count')).toHaveText('30/30');
    await expect(rowOf(page, NP).getByTestId('part-count')).toHaveText('5/30');
    await expect(page.getByTestId('day-count')).toHaveCount(0);
    // Все дни части (A — 5, B — 4), «›» ведёт к текущей части
    expect(prev.days).toHaveLength(prev.part === 'A' ? 5 : 4);
    await expect(page.getByTestId('day-chip')).toHaveCount(prev.days.length);
    await expect(page.getByTestId('part-next')).toBeEnabled();
    // GP-10: 2-й день — за часть на конец дня 12, за день 6/норма; 1-й — 6
    const st = prev.students.find((s) => s.name === ST)!;
    await page.getByTestId('day-chip').nth(1).click();
    await expect(rowOf(page, ST).getByTestId('part-count')).toHaveText('12/30');
    await expect(rowOf(page, ST).getByTestId('day-count')).toHaveText(`6/${st.days[1].norm}${st.days[1].done ? ' ✓' : ''}`);
    expect(st.days[1].norm).toBe(prev.part === 'A' ? 6 : 8); // ceil((30 − 6) / дней до урока включительно)
    await expect(rowOf(page, NP).getByTestId('day-count')).toHaveText(`5/${prev.students.find((s) => s.name === NP)!.days[1].norm}`);
    await page.getByTestId('day-chip').first().click();
    await expect(rowOf(page, ST).getByTestId('part-count')).toHaveText('6/30');
    await expect(rowOf(page, NP).getByTestId('part-count')).toHaveText('0/30');
    // Сортировка по выбранному дню: на 1-м дне Бакыт выше
    await expect(page.getByTestId('progress-row').first()).toContainText(ST);
    await page.getByTestId('part-next').click();
    await expect(page.getByTestId('lesson-chip')).toBeDisabled();
    await expect(page.getByTestId('day-chip').last()).toHaveText('Сегодня');
  });

  test('GP-14: назад — не дальше 8 частей (4 недели), «›» на текущей неактивна', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    await openCurrent(page, backend, ROLE, seed.g1);
    await expect(page.getByTestId('part-next')).toBeDisabled();
    let n = 0;
    while (await page.getByTestId('part-prev').isEnabled()) {
      const label = await page.getByTestId('part-label').textContent();
      await page.getByTestId('part-prev').click();
      await expect(page.getByTestId('part-label')).not.toHaveText(label!);
      n++;
      expect(n).toBeLessThanOrEqual(8);
    }
    expect(n).toBe(8);
    await expect(page.getByTestId('part-next')).toBeEnabled();
    // Явно старше или в будущем — out_of_range и у RPC
    for (const week of ['2020-01-05', '2099-01-04']) {
      const r = await rpc(backend, ROLE, 'group_progress', { p_gym: seed.g1, p_week: week, p_part: 'A' });
      expect(r.error, week).toBe('out_of_range');
    }
  });

  test('GP-11: при возврате на вкладку цифры одногруппника обновляются', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    const cur = await openCurrent(page, backend, ROLE, seed.g1);
    await expect(rowOf(page, NP).getByTestId('part-count')).toHaveText('0/30');
    const at = Date.now() - 30_000;
    const ops = [0, 1].map((i) => ({ id: crypto.randomUUID(), op: 'add', kind: 'page', week: cur.week_start, part: cur.part, at: at + i * 1000 }));
    const sent = await rpc(backend, 'nopage', 'sync_reps', { p_ops: ops });
    expect(JSON.stringify(sent.data)).toContain('"ok"');
    // Возврат на вкладку: TanStack Query слушает visibilitychange на window
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await expect(rowOf(page, NP).getByTestId('part-count')).toHaveText('2/30');
    await expect(rowOf(page, NP).getByTestId('day-count')).toHaveText(/^2\//);
  });

  test('GP-17, GP-18, GP-20: строки не нажимаются, кнопок устаза нет; в ответе нет user_id и страниц; чужая группа — forbidden', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, '/progress');
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    const list = page.getByTestId('progress-list');
    await expect(list.getByRole('button')).toHaveCount(0);
    await expect(list.getByRole('link')).toHaveCount(0);
    for (const name of [/\+1/, /Своя страница/, /Изменить для всех/, /Цель ученика/, /Сдал/, /Отметить ошибку/, /Отменить/]) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
    await rowOf(page, NP).click();
    await expect(page).toHaveURL(/\/progress$/);
    // Чужая карточка по прямому адресу — на «Чтение» (AC-42)
    await page.goto(`/students/${PEOPLE.nopage.id}`);
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    // Ответ RPC ученику: только разрешённые ключи
    const p = await progressOf(backend, ROLE, seed.g1);
    const js = JSON.stringify(p);
    for (const k of ['user_id', 'tg_id', 'page_a', 'personal', 'a_passed', PEOPLE.nopage.id, PEOPLE.student.id]) expect(js).not.toContain(k);
    for (const s of p.students) expect(Object.keys(s).sort()).toEqual(['days', 'lesson', 'me', 'name', 'reps', 'total']);
    expect(p.staff).toBe(false);
    await expectRpcError(backend, ROLE, 'group_progress', { p_gym: seed.g2 }, 'forbidden');
    // GP-19: RPC устаза по-прежнему закрыты
    await expectRpcError(backend, ROLE, 'group_students', { p_gym: seed.g1 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'set_group_page', { p_gym: seed.g1, p_page: 5 }, 'forbidden');
    await expectRpcError(backend, ROLE, 'assign_page', { p_gym: seed.g1, p_user: PEOPLE.nopage.id, p_page: 5 }, 'forbidden');
  });

  test('GP-16: без сети — сохранённые данные с плашкой «Нет сети — данные на ЧЧ:ММ» и «Не отправлено: n»; своя строка без неотправленного', async ({ page, backend, context, seed }) => {
    await loginAs(page, ROLE, '/progress');
    const def = await progressOf(backend, ROLE, seed.g1);
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    await expect(page.getByTestId('progress-offline')).toHaveCount(0);
    // Нажатие +1 без сети — в очереди
    await page.goto('/');
    const plus = page.getByRole('button', { name: /^Прочитал страницу: \+1/ });
    await expect(plus).toBeVisible();
    backend.offline = true;
    await context.setOffline(true);
    await plus.click();
    await expect(page.getByText('Не отправлено: 1')).toBeVisible();
    // Страница перезагружается из сети (браузер онлайн), а API недоступен
    await context.setOffline(false);
    await page.goto('/progress');
    await expect(page.getByTestId('progress-offline')).toHaveText(/^Нет сети — данные на \d\d:\d\d$/, { timeout: 20_000 });
    await expect(page.getByTestId('pending')).toHaveText('Не отправлено: 1');
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
    // Своя строка — по данным сервера, без неотправленного нажатия
    const meRow = def.students.find((s) => s.me)!;
    if (def.focus === 'today') await expect(rowOf(page, ST).getByTestId('part-count')).toHaveText(`${meRow.total}/30`);
    backend.offline = false;
  });

  test('GP-16: без сети и без сохранённых данных — «Не удалось загрузить» и «Повторить»', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/week');
    await expect(page.getByTestId('progress-card')).toBeVisible();
    backend.offline = true;
    await page.getByTestId('progress-card').click();
    await expect(page.getByTestId('progress-fail')).toContainText('Не удалось загрузить', { timeout: 20_000 });
    backend.offline = false;
    await page.getByRole('button', { name: 'Повторить' }).click();
    await expect(page.getByTestId('progress-row')).toHaveCount(2);
  });
});

test.describe(`group-progress · ${ROLE} · Ночь, ky`, () => {
  test.use({ theme: 'night' });
  test('GP-25: кыргызский интерфейс в теме «Ночь» без горизонтального скролла', async ({ page, backend }) => {
    await backend.sql(`update profiles set lang = 'ky' where id = $1`, [PEOPLE[ROLE].id]);
    await loginAs(page, ROLE, '/week');
    await expect(page.getByTestId('progress-card')).toContainText('Топтун прогресси');
    await expect(page.getByTestId('progress-card')).toContainText('Ким канча окуду');
    await page.getByTestId('progress-card').click();
    await expect(page.getByRole('heading', { name: 'Топтун прогресси' })).toBeVisible();
    await expect(page.getByTestId('lesson-chip')).toHaveText('Сабакка карата жыйынтык');
    await expect(page.getByTestId('progress-summary')).toHaveText(/^(Норманы аткарышты|Максатка жетишти): 2 ичинен \d$/);
    await expect(page.getByText('Прогресс группы')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await expectNoHScroll(page);
  });
});
