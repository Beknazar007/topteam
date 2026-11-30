// Парные результаты · тренер (Айгерим Коучева): переключатель «В парах», метка, запрет смены режима, удаление пары.
import { test, expect, loginAs, expectNoHScroll } from '../../fixtures/app';
import { NAME, blockCard, boardRow, dropBlock, freshBlock, logAs, notificationsOf, openBoard, resultsOf, sql, wodId, xpOf } from './pair-stand';

const ROLE = 'coach' as const;
const BLOCK = 'E2E пары · тренер';
const SOLO = 'E2E обычный · тренер';

test.describe(`team-results · ${ROLE}`, () => {
  test.afterAll(async () => {
    await dropBlock(BLOCK);
    await dropBlock(SOLO);
  });

  test('AC-1: в форме блока есть «В парах» (кроме разминки), после сохранения — метка на «Сегодня» и «Неделе»', async ({ page }) => {
    await dropBlock(BLOCK);
    await loginAs(page, ROLE, '/wod/new');
    const toggle = page.getByRole('checkbox', { name: /В парах/ });
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();
    // Разминка и заминка — без результатов, переключателя нет
    for (const kind of ['Разминка', 'Заминка']) {
      await page.getByRole('button', { name: kind, exact: true }).click();
      await expect(toggle).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'WOD', exact: true }).click();
    await expect(toggle).toBeVisible();
    await expectNoHScroll(page);

    // Создать парный блок на сегодня
    await page.getByRole('button', { name: 'Сегодня', exact: true }).click();
    await page.getByPlaceholder(/Название/).fill(BLOCK);
    await page.getByRole('button', { name: 'AMRAP', exact: true }).click();
    await page.getByPlaceholder(/Упражнения, по строке/).fill('10 мин на двоих:\n10 burpees');
    await toggle.check();
    await page.getByRole('button', { name: /Опубликовать программу/ }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(blockCard(page, BLOCK).getByText('🤝 В парах')).toBeVisible();
    const [w] = await sql<{ paired: boolean }>(`select paired from wods where id = $1`, [await wodId(BLOCK)]);
    expect(w.paired).toBe(true);
    await expectNoHScroll(page);

    // «Неделя»: метка у блока и включённый переключатель в правке
    await page.goto('/week');
    const row = page.getByRole('button', { name: new RegExp(`В парах.*${BLOCK}`) });
    await expect(row).toBeVisible();
    await expectNoHScroll(page);
    await row.click();
    await expect(page.getByRole('checkbox', { name: /В парах/ })).toBeChecked();
    await expectNoHScroll(page);
  });

  test('AC-2: в блоке с результатами режим «В парах» не меняется — понятная ошибка', async ({ page }) => {
    const paired = await freshBlock(BLOCK);
    const solo = await freshBlock(SOLO, { paired: false });
    expect((await logAs('nurlan', paired, 5000)).status).toBeLessThan(300);
    expect((await logAs('nurlan', solo, 5000)).status).toBeLessThan(300);
    await loginAs(page, ROLE, '/week');

    for (const [title, wod, from] of [[BLOCK, paired, true], [SOLO, solo, false]] as const) {
      await page.getByRole('button', { name: new RegExp(title) }).click();
      const toggle = page.getByRole('checkbox', { name: /В парах/ });
      if (from) await toggle.uncheck();
      else await toggle.check();
      await page.getByRole('button', { name: 'Сохранить' }).click();
      await expect(page.getByText('В блоке уже есть результаты — режим «В парах» менять нельзя')).toBeVisible();
      const [w] = await sql<{ paired: boolean }>(`select paired from wods where id = $1`, [wod]);
      expect(w.paired).toBe(from);
      await page.keyboard.press('Escape');
      await page.goto('/week');
    }
  });

  test('AC-17: тренер удаляет парный результат с доски — пропадает у обоих, XP откатывается', async ({ page }) => {
    const wod = await freshBlock(BLOCK);
    const [athleteBefore, mateBefore] = [await xpOf('athlete'), await xpOf('ermek')];
    expect((await logAs('athlete', wod, 5000, 'ermek')).status).toBeLessThan(300);
    await loginAs(page, ROLE, '/');
    await openBoard(page, BLOCK);
    page.once('dialog', (d) => {
      expect(d.message()).toBe('Удалить общий результат? У обоих снимется XP.');
      void d.accept();
    });
    await boardRow(page, `${NAME.athlete} + ${NAME.ermek}`).getByRole('button', { name: 'Удалить результат' }).click();
    await expect(page.getByText('пока пусто')).toBeVisible();
    expect(await resultsOf(wod)).toHaveLength(0);
    expect(await xpOf('athlete')).toEqual(athleteBefore);
    expect(await xpOf('ermek')).toEqual(mateBefore);
    expect((await notificationsOf('ermek', 'pair_deleted'))[0]).toBe(`${NAME.coach} удалил ваш общий результат в «${BLOCK}»`);
  });
});
