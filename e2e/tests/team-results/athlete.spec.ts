// Парные результаты · атлет (Бакыт Атлетов) — запись результата за пару, доска пар, лента.
import { test, expect, loginAs, rpc, expectNoHScroll } from '../../fixtures/app';
import {
  NAME, SEED_PAIR_WOD, blockCard, boardRow, dropBlock, feedUntil, freshBlock, gymId, idOf, logAs, notificationsOf, openBoard,
  resultsOf, sql, wodId, withWorkoutLimit, xpOf,
} from './pair-stand';

const ROLE = 'athlete' as const;
const BLOCK = 'E2E пары · атлет';

/** Открыть шторку «Записать результат» временного блока на «Сегодня» */
async function openSheet(page: import('@playwright/test').Page) {
  await loginAs(page, ROLE, '/');
  await blockCard(page, BLOCK).getByRole('button', { name: /Записать результат/i }).click();
  await expect(page.getByRole('button', { name: 'Сохранить' })).toBeVisible();
}

test.describe(`team-results · ${ROLE}`, () => {
  test.afterAll(async () => {
    await dropBlock(BLOCK);
  });

  test('AC-3: атлет не видит «В парах» и не может создать/изменить парный блок (API forbidden)', async ({ page }) => {
    await loginAs(page, ROLE, '/wod/new');
    await expect(page).toHaveURL(/\/$/); // форма блока атлету недоступна — редирект на «Сегодня»
    await expect(page.getByRole('checkbox', { name: /В парах/ })).toHaveCount(0);
    await expect(page.getByText('＋ Программа дня')).toHaveCount(0);

    const created = await rpc(ROLE, 'create_wod', { p_gym: await gymId(), p_date: '2026-11-27', p_title: 'x', p_paired: true });
    expect(JSON.stringify(created.body)).toContain('forbidden');
    const updated = await rpc(ROLE, 'update_wod', {
      p_wod: await wodId(SEED_PAIR_WOD), p_title: 'x', p_description: '', p_coach_note: '', p_time_cap_sec: null, p_kind: 'accessory', p_paired: false,
    });
    expect(JSON.stringify(updated.body)).toContain('forbidden');
  });

  test('AC-4: в парном блоке поле «Напарник» над результатом, по умолчанию «Без напарника»', async ({ page }) => {
    await freshBlock(BLOCK);
    await openSheet(page);
    const partnerBtn = page.getByRole('button', { name: /Без напарника/ });
    await expect(page.getByText('Напарник', { exact: true })).toBeVisible();
    await expect(partnerBtn).toBeVisible();
    const scoreField = page.getByText('раундов', { exact: true });
    expect((await partnerBtn.boundingBox())!.y).toBeLessThan((await scoreField.boundingBox())!.y);
    await expectNoHScroll(page);
  });

  test('AC-5: «Напарник» — только участники своего зала, поиск по имени, строки ≥ 48px, без гориз. скролла', async ({ page }) => {
    await freshBlock(BLOCK);
    await openSheet(page);
    await page.getByRole('button', { name: /Без напарника/ }).click();
    await expect(page.getByPlaceholder('Поиск по имени')).toBeVisible();
    for (const k of ['owner', 'coach', 'nurlan', 'ermek', 'aizhan', 'sezim'] as const) {
      await expect(page.getByRole('button', { name: new RegExp(NAME[k]) })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: new RegExp(NAME.athlete) })).toHaveCount(0); // не сам атлет
    await expect(page.getByRole('button', { name: new RegExp(NAME.outsider) })).toHaveCount(0); // не из зала
    for (const b of await page.getByRole('button', { name: new RegExp(`${NAME.nurlan}|${NAME.sezim}|Без напарника`) }).all()) {
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
    await expectNoHScroll(page);

    await page.getByPlaceholder('Поиск по имени').fill('нурл');
    await expect(page.getByRole('button', { name: new RegExp(NAME.nurlan) })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(NAME.ermek) })).toHaveCount(0);
    await page.getByPlaceholder('Поиск по имени').fill('гость');
    await expect(page.getByText('Никого не нашли')).toBeVisible();
  });

  test('AC-6: уже записанный в блоке (лично или в другой паре) — неактивен, «уже записан»', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    expect((await logAs('nurlan', wod, 5000)).status).toBeLessThan(300); // лично, без напарника
    expect((await logAs('aizhan', wod, 6000, 'sezim')).status).toBeLessThan(300); // другая пара
    await openSheet(page);
    await page.getByRole('button', { name: /Без напарника/ }).click();
    for (const k of ['nurlan', 'aizhan', 'sezim'] as const) {
      const row = page.getByRole('button', { name: new RegExp(NAME[k]) });
      await expect(row).toBeDisabled();
      await expect(row).toContainText('уже записан');
    }
    await expect(page.getByRole('button', { name: new RegExp(NAME.ermek) })).toBeEnabled();
  });

  test('AC-7, AC-8, AC-9: результат пары — у обоих, одинаковый; XP обоим; без PR', async ({ page }) => {
    // Напарник — Сезим: сегодня она ещё не тренировалась, поэтому видно и +1 тренировку в серии (AC-8)
    const wod = await freshBlock(BLOCK);
    const mateBefore = await xpOf('sezim');
    await withWorkoutLimit(async () => {
      await openSheet(page);
      await page.getByRole('button', { name: /Без напарника/ }).click();
      await page.getByRole('button', { name: new RegExp(NAME.sezim) }).click();
      await expect(page.getByRole('button', { name: new RegExp(`${NAME.sezim}.*Выбрать`) })).toBeVisible();
      await page.getByRole('button', { name: 'Scaled' }).click();
      const [rounds, reps] = await page.getByPlaceholder('0').all();
      await rounds.fill('7');
      await reps.fill('3');
      await page.getByRole('button', { name: 'Сохранить' }).click();

      // AC-7/AC-9: празднование пары — без «Новый рекорд» / «Первый замер», с подписью «в паре с»
      await expect(page.getByText('🤝 Результат пары записан')).toBeVisible();
      await expect(page.getByText(`в паре с ${NAME.sezim}`).first()).toBeVisible();
      await expect(page.getByText(/Новый рекорд|Первый замер|Личный рекорд/)).toHaveCount(0);
      // AC-8: празднование записавшего показывает его XP: тренировка, уровень, итог больше нуля
      await expect(page.getByText('+ Тренировка')).toBeVisible();
      await expect(page.getByText('+ Scaled')).toBeVisible();
      await expect(page.getByText(/^\+[1-9]\d* XP$/)).toBeVisible();
      await expectNoHScroll(page);
    });

    const rows = await resultsOf(wod);
    expect(rows).toHaveLength(2);
    const me = rows.find((r) => r.logged_by === null)!;
    const mate = rows.find((r) => r.logged_by !== null)!;
    expect(me.user_id).toBe(await idOf('athlete'));
    expect(mate.user_id).toBe(await idOf('sezim'));
    expect([mate.score, mate.scale, mate.capped]).toEqual([me.score, me.scale, me.capped]);
    expect(me.score).toBe('7003');
    expect(me.scale).toBe('Scaled');
    // AC-9: не PR и нет записей личных рекордов со ссылкой на эти результаты
    expect(rows.every((r) => !r.is_pr)).toBe(true);
    const [{ n }] = await sql<{ n: number }>(`select count(*)::int n from personal_records where result_id = any($1)`, [rows.map((r) => r.id)]);
    expect(n).toBe(0);
    // AC-8: напарнику — XP и +1 тренировка
    const mateAfter = await xpOf('sezim');
    expect(mateAfter.workouts).toBe(mateBefore.workouts + 1);
    expect(mateAfter.xp).toBeGreaterThan(mateBefore.xp);

    // AC-7: на «Сегодня» — подпись «в паре с …»
    await page.goto('/');
    await expect(blockCard(page, BLOCK).getByText(`🤝 в паре с ${NAME.sezim}`)).toBeVisible();
  });

  test('AC-10: уже есть результат — «Записать результат» нет, повторный вызов RPC → already_logged', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    expect((await logAs(ROLE, wod, 5000, 'ermek')).status).toBeLessThan(300);
    await loginAs(page, ROLE, '/');
    const card = blockCard(page, BLOCK);
    await expect(card.getByText(/Твой результат/)).toBeVisible();
    await expect(card.getByRole('button', { name: /Записать результат/i })).toHaveCount(0);
    const again = await logAs(ROLE, wod, 6000);
    expect(JSON.stringify(again.body)).toContain('already_logged');
  });

  test('AC-11: напарника успели записать — ошибка с именем, ничего не сохраняется', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    await openSheet(page);
    await page.getByRole('button', { name: /Без напарника/ }).click();
    await page.getByRole('button', { name: new RegExp(NAME.sezim) }).click();
    // Пока атлет вводит результат, Айжан записывает Сезим в свою пару
    expect((await logAs('aizhan', wod, 6000, 'sezim')).status).toBeLessThan(300);
    const [rounds] = await page.getByPlaceholder('0').all();
    await rounds.fill('6');
    await page.getByRole('button', { name: 'Сохранить' }).click();
    await expect(page.getByText(`${NAME.sezim} уже записан в этом блоке — выберите другого напарника`)).toBeVisible();
    const rows = await resultsOf(wod);
    expect(rows.map((r) => r.user_id)).not.toContain(await idOf('athlete'));
    expect(rows).toHaveLength(2); // только пара Айжан + Сезим
  });

  test('AC-12: напарник — сам, чужой или несуществующий → invalid_partner, ничего не сохраняется', async () => {
    const wod = await freshBlock(BLOCK);
    for (const partner of [await idOf('athlete'), await idOf('outsider'), '00000000-0000-0000-0000-000000000001']) {
      const r = await rpc(ROLE, 'log_result', { p_wod: wod, p_scale: 'RX', p_score: 5000, p_partner: partner });
      expect(JSON.stringify(r.body)).toContain('invalid_partner');
    }
    expect(await resultsOf(wod)).toHaveLength(0);
  });

  test('AC-13: в обычном блоке поля «Напарник» нет и RPC с напарником отклоняется; в парном — можно без напарника', async ({ page }) => {
    const solo = await freshBlock(BLOCK, { paired: false });
    await openSheet(page);
    await expect(page.getByText('Напарник', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Без напарника/ })).toHaveCount(0);
    const r = await logAs(ROLE, solo, 5000, 'ermek');
    expect(JSON.stringify(r.body)).toContain('invalid_partner');
    expect(await resultsOf(solo)).toHaveLength(0);

    // Парный блок, «Без напарника» по умолчанию — сохраняется только у атлета
    const wod = await freshBlock(BLOCK);
    await openSheet(page);
    await page.getByRole('button', { name: 'RX', exact: true }).click();
    const [rounds] = await page.getByPlaceholder('0').all();
    await rounds.fill('5');
    await page.getByRole('button', { name: 'Сохранить' }).click();
    await expect(page.getByText('🤝 Результат пары записан')).toBeVisible();
    await expect(page.getByText(/без напарника/)).toBeVisible();
    const rows = await resultsOf(wod);
    expect(rows).toHaveLength(1);
    expect(rows[0].is_pr).toBe(false);

    await openBoard(page, BLOCK);
    await page.getByRole('button', { name: 'Мужчины' }).click();
    await expect(boardRow(page, `${NAME.athlete} (без напарника)`)).toBeVisible();
    await expect(page.getByText('🏆 Личный рекорд')).toHaveCount(0);
  });

  test('AC-17: записавший удаляет общий результат — пропадает у обоих, напарнику уведомление', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    const [meBefore, mateBefore] = [await xpOf(ROLE), await xpOf('ermek')];
    expect((await logAs(ROLE, wod, 5000, 'ermek')).status).toBeLessThan(300);
    expect((await xpOf('ermek')).xp).toBeGreaterThan(mateBefore.xp);
    await loginAs(page, ROLE, '/');
    await openBoard(page, BLOCK);
    page.once('dialog', (d) => {
      expect(d.message()).toBe('Удалить общий результат? У обоих снимется XP.');
      void d.accept();
    });
    await boardRow(page, `${NAME.athlete} + ${NAME.ermek}`).getByRole('button', { name: 'Удалить результат' }).click();
    await expect(page.getByText('пока пусто')).toBeVisible();
    expect(await resultsOf(wod)).toHaveLength(0);
    // XP и тренировка откатились у обоих
    expect(await xpOf('ermek')).toEqual(mateBefore);
    expect(await xpOf(ROLE)).toEqual(meBefore);
    expect((await notificationsOf('ermek', 'pair_deleted'))[0]).toBe(`${NAME.athlete} удалил ваш общий результат в «${BLOCK}»`);
    // Теперь любой из них может записать заново
    expect((await logAs('ermek', wod, 4000)).status).toBeLessThan(300);
  });

  test('AC-18: доска парного блока — одна строка на пару «Имя 1 + Имя 2», места между парами', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await openBoard(page, SEED_PAIR_WOD);
    const pairs = [`${NAME.nurlan} + ${NAME.ermek}`, `${NAME.coach} + ${NAME.athlete}`, `${NAME.aizhan} + ${NAME.sezim}`];
    for (const [i, p] of pairs.entries()) {
      const row = boardRow(page, p);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(['🥇', '🥈', '🥉'][i]); // 8 р.+12 > 7+5 > 6+10 > 5+0 (владелец без напарника)
    }
    await expect(boardRow(page, `${NAME.owner} (без напарника)`)).toContainText('4');
    // Отдельных строк людей из пар нет: одна строка = одна пара (3 пары + 1 без напарника = 4 строки)
    for (const k of ['nurlan', 'ermek', 'coach', 'athlete', 'aizhan', 'sezim'] as const)
      await expect(page.getByRole('link', { name: NAME[k], exact: true })).toHaveCount(0);
    await expect(boardRow(page, `${NAME.nurlan} + ${NAME.ermek}`)).toContainText('8 р. + 12');
    await expectNoHScroll(page);
  });

  test('AC-19: фильтр «Все / Мужчины / Женщины / Смешанные» в парном блоке; в обычном — без «Смешанные»', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await openBoard(page, SEED_PAIR_WOD);
    const mm = `${NAME.nurlan} + ${NAME.ermek}`;
    const ff = `${NAME.aizhan} + ${NAME.sezim}`;
    const mx = `${NAME.coach} + ${NAME.athlete}`;
    const show = async (filter: string, visible: string[], hidden: string[]) => {
      await page.getByRole('button', { name: filter, exact: true }).click();
      for (const v of visible) await expect(boardRow(page, v)).toHaveCount(1);
      for (const h of hidden) await expect(page.getByRole('link', { name: h })).toHaveCount(0);
    };
    await show('Мужчины', [mm], [ff, mx]);
    await show('Женщины', [ff], [mm, mx]);
    await show('Смешанные', [mx], [mm, ff]);
    await show('Все', [mm, ff, mx], []);
    await expectNoHScroll(page);

    // Обычный блок того же дня — фильтр прежний
    await page.getByRole('button', { name: /Пятничный чиппер/ }).first().click();
    await expect(page.getByText('Пятничный чиппер', { exact: true }).last()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Мужчины', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Смешанные', exact: true })).toHaveCount(0);
  });

  test('AC-20: подиумный XP за вчерашний парный блок получили оба партнёра', async () => {
    // Доска «Мужчины» вчера: Нурлан + Эрмек (1-е) и владелец без напарника (2-е); на остальных досках по 1 записи — подиума нет
    const wod = await wodId(SEED_PAIR_WOD);
    const podium = async (k: keyof typeof NAME) =>
      (await sql<{ ref_id: string; amount: number }>(
        `select ref_id, amount from xp_events where user_id = $1 and reason = 'podium' and ref_id like $2`,
        [await idOf(k), `podium:${wod}:%`],
      ));
    const [nurlan, ermek, owner] = [await podium('nurlan'), await podium('ermek'), await podium('owner')];
    expect(nurlan).toHaveLength(1);
    expect(ermek).toEqual(nurlan); // тот же XP за то же место
    expect(nurlan[0].ref_id).toBe(`podium:${wod}:RX:m`);
    expect(owner).toHaveLength(1);
    expect(owner[0].amount).toBeLessThan(nurlan[0].amount);
    for (const k of ['coach', 'athlete', 'aizhan', 'sezim'] as const) expect(await podium(k), k).toHaveLength(0);
    // Номинации дня: у обоих партнёров засчитан результат в парном блоке
    const [{ d }] = await sql<{ d: string }>(`select (bishkek_today() - 1)::text d`);
    const pts = await sql<{ user_id: string; blocks: number; beaten: number }>(
      `select user_id, blocks, beaten from athlete_points($1, $2::date, $2::date) where user_id = any($3)`,
      [await gymId(), d, [await idOf('nurlan'), await idOf('ermek')]],
    );
    expect(pts).toHaveLength(2);
    expect(pts.every((p) => p.blocks >= 1 && p.beaten >= 1)).toBe(true); // результат в блоке и обогнанный владелец — у обоих
  });

  test('AC-21: в ленте одна запись пары «Имя 1 + Имя 2», без отметки PR', async ({ page }) => {
    await loginAs(page, ROLE, '/feed');
    const pair = `${NAME.nurlan} + ${NAME.ermek}`;
    await expect(await feedUntil(page, pair)).toHaveCount(1);
    const [{ n }] = await sql<{ n: number }>(
      `select count(*)::int n from feed_items f join results r on r.id = f.result_id where r.wod_id = $1 and f.kind = 'result'`,
      [await wodId(SEED_PAIR_WOD)],
    );
    expect(n).toBe(4); // три пары и один без напарника — четыре записи, у напарников своих записей нет
    const post = page.locator('div').filter({ has: page.getByRole('link', { name: pair }) }).filter({ hasText: SEED_PAIR_WOD }).last();
    await expect(post).toContainText('🤝 В парах');
    await expect(post).toContainText('8 р. + 12');
    await expect(post).not.toContainText('Личный рекорд');
    await expect(post.getByRole('button', { name: /🔥/ })).toBeVisible();
    await expectNoHScroll(page);
  });

  test('AC-23: атлет не из пары не может отвязать или удалить чужой парный результат (forbidden)', async () => {
    const wod = await wodId(SEED_PAIR_WOD);
    const [mate] = await sql<{ id: string }>(`select id from results where wod_id = $1 and user_id = $2`, [wod, await idOf('ermek')]);
    const [logger] = await sql<{ id: string }>(`select id from results where wod_id = $1 and user_id = $2`, [wod, await idOf('nurlan')]);
    for (const [fn, id] of [['unlink_pair_result', mate.id], ['unlink_pair_result', logger.id], ['delete_result', mate.id], ['delete_result', logger.id]]) {
      const r = await rpc(ROLE, fn, { p_result: id });
      expect(JSON.stringify(r.body), `${fn}`).toContain('forbidden');
    }
    expect(await resultsOf(wod)).toHaveLength(7);
  });
});

// Ширина 390px (iPhone 12–15): экраны фичи без горизонтального скролла, имена не обрезаются до нечитаемого
test.describe(`team-results · ${ROLE} · 390px`, () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const CAP_BLOCK = 'E2E кап · атлет';
  test.afterAll(async () => {
    await dropBlock(BLOCK);
    await dropBlock(CAP_BLOCK);
  });

  /** Текст виден целиком: не обрезан многоточием (truncate) */
  const expectFullText = async (el: import('@playwright/test').Locator, what: string) => {
    const [client, scroll] = await el.evaluate((e) => [e.clientWidth, e.scrollWidth]);
    expect(scroll, `${what}: текст обрезан (видно ${client}px из ${scroll}px)`).toBeLessThanOrEqual(client);
  };

  test('AC-5: шторка и список «Напарник» на 390px — без гориз. скролла, строки ≥ 48px', async ({ page }) => {
    await freshBlock(BLOCK);
    await openSheet(page);
    await expectNoHScroll(page);
    await page.getByRole('button', { name: /Без напарника/ }).click();
    await expect(page.getByPlaceholder('Поиск по имени')).toBeVisible();
    await expectNoHScroll(page);
    const row = page.getByRole('button', { name: new RegExp(NAME.aizhan) });
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await expectFullText(row.getByText(NAME.aizhan, { exact: true }), 'имя в списке');
  });

  test('AC-18, AC-19: доска пар на 390px — без гориз. скролла, имена пары и «(без напарника)» видны целиком', async ({ page }) => {
    // Та же причина, что у замечания ревью №2: колонка результата shrink-0 забирает ширину у имён
    await loginAs(page, ROLE, '/');
    await openBoard(page, SEED_PAIR_WOD);
    await expect(page.getByRole('button', { name: 'Смешанные', exact: true })).toBeVisible();
    await expectNoHScroll(page);
    const problems: string[] = [];
    const check = async (el: import('@playwright/test').Locator, what: string) => {
      const [client, scroll] = await el.evaluate((e) => [e.clientWidth, e.scrollWidth]);
      if (scroll > client) problems.push(`${what} (видно ${client}px из ${scroll}px)`);
    };
    for (const [a, b] of [['nurlan', 'ermek'], ['coach', 'athlete'], ['aizhan', 'sezim']] as const) {
      const link = page.getByRole('link', { name: `${NAME[a]} + ${NAME[b]}` });
      await check(link.getByText(`${NAME[a]} +`, { exact: true }), `«${NAME[a]} +»`);
      await check(link.getByText(NAME[b], { exact: true }), `«${NAME[b]}»`);
    }
    const solo = `${NAME.owner} (без напарника)`;
    await check(page.getByRole('link', { name: solo }).getByText(solo, { exact: true }), `«${solo}»`);
    expect(problems, 'обрезаны многоточием').toEqual([]);
  });

  test('AC-18: длинный результат «CAP · N повт.» не сжимает имя на доске (в т.ч. в обычном блоке)', async ({ page }) => {
    // Замечание ревью №2: колонка результата shrink-0 → имя сжимается до 3–4 букв («Бакы…»)
    const wod = await freshBlock(CAP_BLOCK, { paired: false, format: 'for_time', score: 'time', capSec: 1200 });
    expect((await logAs(ROLE, wod, 123, undefined, true)).status).toBeLessThan(300);
    await loginAs(page, ROLE, '/');
    await openBoard(page, CAP_BLOCK);
    const row = boardRow(page, NAME.athlete);
    await expect(row).toContainText('CAP · 123 повт.');
    await expectNoHScroll(page);
    await expectFullText(page.getByRole('link', { name: NAME.athlete }).getByText(NAME.athlete, { exact: true }), 'имя на доске');
  });

  test('AC-21: в ленте на 390px имя напарника в записи пары видно целиком', async ({ page }) => {
    // Замечание ревью №1: шапка «Имя 1 + Имя 2» в одну строку с truncate — напарник обрезается («Сезим Гре…»)
    await loginAs(page, ROLE, '/feed');
    const link = await feedUntil(page, `${NAME.aizhan} + ${NAME.sezim}`);
    await expect(link).toBeVisible();
    await expectNoHScroll(page);
    await expectFullText(link, 'шапка поста пары');
  });

  test('AC-7: «Сегодня» и «Неделя» с парным блоком на 390px — без гориз. скролла', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    expect((await logAs(ROLE, wod, 5000, 'aizhan')).status).toBeLessThan(300);
    await loginAs(page, ROLE, '/');
    await expect(blockCard(page, BLOCK).getByText(`🤝 в паре с ${NAME.aizhan}`)).toBeVisible();
    await expectNoHScroll(page);
    await page.goto('/week');
    await expect(page.getByText(BLOCK)).toBeVisible();
    await expectNoHScroll(page);
  });
});
