// Парные результаты · напарник (Эрмек Штангов): его записал Бакыт — уведомление, «Отвязаться».
import { test, expect, loginAs, expectNoHScroll } from '../../fixtures/app';
import {
  NAME, SEED_PAIR_WOD, blockCard, boardRow, dropBlock, freshBlock, idOf, logAs, notificationsOf, openBoard, resultsOf, sql, xpOf,
} from './pair-stand';

const ROLE = 'ermek' as const;
const BLOCK = 'E2E пары · напарник';

test.describe(`team-results · напарник (${ROLE})`, () => {
  test.afterAll(async () => {
    await sql(`update profiles set notify = true where id = $1`, [await idOf('sezim')]);
    await dropBlock(BLOCK);
  });

  test('AC-14: напарнику ставится уведомление о записи; при выключенных уведомлениях — нет', async () => {
    const wod = await freshBlock(BLOCK);
    expect((await logAs('athlete', wod, 7003, ROLE)).status).toBeLessThan(300);
    const [{ id: logger }] = await sql<{ id: string }>(`select id from results where wod_id = $1 and user_id = $2`, [wod, await idOf('athlete')]);
    const [n] = await sql<{ text: string; ref: string }>(
      `select text, ref from notifications where user_id = $1 and kind = 'pair_logged' order by id desc limit 1`,
      [await idOf(ROLE)],
    );
    expect(n.ref).toBe(`pair:${logger}`);
    expect(n.text).toBe(
      `🤝 ${NAME.athlete} записал ваш общий результат в «${BLOCK}»: 7 р. + 3 (RX). Не тренировались вместе — нажмите «Отвязаться» в приложении`,
    );

    // Сезим выключила уведомления — в очередь ничего не ставится
    await sql(`update profiles set notify = false where id = $1`, [await idOf('sezim')]);
    try {
      const before = (await notificationsOf('sezim', 'pair_logged')).length;
      expect((await logAs('aizhan', wod, 6000, 'sezim')).status).toBeLessThan(300);
      expect((await notificationsOf('sezim', 'pair_logged')).length).toBe(before);
    } finally {
      await sql(`update profiles set notify = true where id = $1`, [await idOf('sezim')]);
    }
  });

  test('AC-15: у напарника на «Сегодня» — «Отвязаться» с подтверждением, нет удаления общего результата', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    expect((await logAs('athlete', wod, 7003, ROLE)).status).toBeLessThan(300);
    await loginAs(page, ROLE, '/');
    const card = blockCard(page, BLOCK);
    await expect(card.getByText(`🤝 в паре с ${NAME.athlete}`)).toBeVisible();
    await expect(card.getByRole('button', { name: 'Отвязаться' })).toBeVisible();
    await expect(card.getByRole('button', { name: /Записать результат/i })).toHaveCount(0);
    await expectNoHScroll(page);

    // На доске: «Отвязаться» есть, кнопки удаления (⋯) у строки пары нет
    await openBoard(page, BLOCK);
    const row = boardRow(page, `${NAME.athlete} + ${NAME.ermek}`);
    await expect(row.getByRole('button', { name: 'Отвязаться' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Удалить результат' })).toHaveCount(0);

    // Отказ в подтверждении — ничего не меняется
    page.once('dialog', (d) => {
      expect(d.message()).toBe('Убрать этот результат у себя?');
      void d.dismiss();
    });
    await row.getByRole('button', { name: 'Отвязаться' }).click();
    await expect(row).toBeVisible();
    expect(await resultsOf(wod)).toHaveLength(2);
  });

  test('AC-15: кнопка «Отвязаться» на доске — крупная (не ниже 48px), как на «Сегодня»', async ({ page }) => {
    // Замечание ревью №4: на доске — текстовая ссылка min-h 32px; правило — крупные кнопки
    await loginAs(page, 'athlete', '/');
    await openBoard(page, SEED_PAIR_WOD); // Бакыт — напарник в смешанной паре стенда
    const btn = boardRow(page, `${NAME.coach} + ${NAME.athlete}`).getByRole('button', { name: 'Отвязаться' });
    await expect(btn).toBeVisible();
    expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  });

  test('AC-16: напарник отвязывается — у него результат и XP пропадают, у записавшего остаются «(без напарника)»', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    const mateBefore = await xpOf(ROLE);
    expect((await logAs('athlete', wod, 7003, ROLE)).status).toBeLessThan(300);
    const loggerAfterLog = await xpOf('athlete');

    await loginAs(page, ROLE, '/');
    page.once('dialog', (d) => {
      expect(d.message()).toBe('Убрать этот результат у себя?');
      void d.accept();
    });
    await blockCard(page, BLOCK).getByRole('button', { name: 'Отвязаться' }).click();
    await expect(blockCard(page, BLOCK).getByRole('button', { name: /Записать результат/i })).toBeVisible();

    const rows = await resultsOf(wod);
    expect(rows).toHaveLength(1);
    expect(rows[0].user_id).toBe(await idOf('athlete'));
    expect(rows[0].partner_id).toBeNull();
    // XP и тренировка у напарника откатились; у записавшего — остались
    expect(await xpOf(ROLE)).toEqual(mateBefore);
    expect(await xpOf('athlete')).toEqual(loggerAfterLog);
    expect((await notificationsOf('athlete', 'pair_unlinked'))[0]).toBe(`${NAME.ermek} отвязался от общего результата в «${BLOCK}»`);

    // Доска: записавший — «(без напарника)» в категории своего пола
    await openBoard(page, BLOCK);
    await page.getByRole('button', { name: 'Мужчины', exact: true }).click();
    await expect(boardRow(page, `${NAME.athlete} (без напарника)`)).toBeVisible();
    await page.getByRole('button', { name: 'Смешанные', exact: true }).click();
    await expect(page.getByText(NAME.athlete)).toHaveCount(0);
    await expectNoHScroll(page);
  });
});
