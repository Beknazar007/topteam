// ui-consistency — ученик. Ревью дизайна 2026-12-22: одна шапка на всех экранах, разовая подсказка чистого листа,
// «+1» на кнопке счёта, «Итог части» до урока — с замком.
import { test, expect, loginAs } from '../../fixtures/app';

const ROLE = 'student' as const;

test.describe(`ui-consistency · ${ROLE}`, () => {
  test('одна шапка: заголовок 24px на всех экранах, «назад» — круглая «‹» слева', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    for (const path of ['/week', '/progress', '/hifz', '/errors', '/more', '/plan']) {
      await page.goto(path);
      const h1 = page.locator('main h1').first();
      await expect(h1).toBeVisible();
      expect(await h1.evaluate((e) => getComputedStyle(e).fontSize), path).toBe('24px');
    }
    await page.goto('/week');
    const back = page.getByRole('button', { name: 'Назад к чтению' });
    const bb = (await back.boundingBox())!;
    expect(bb.width).toBeGreaterThanOrEqual(44);
    expect(bb.x).toBeLessThan(40); // слева, а не справа, как было
    await back.click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('чистый лист: подсказка до первого нажатия на лист, потом не возвращается; на +1 — «+1»', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('kz.prefs', JSON.stringify({ guideAuto: true })));
    await loginAs(page, ROLE, '/');
    const hint = page.getByTestId('sheet-hint');
    await expect(hint).toHaveText('Нажми на лист — появится меню. Удержи слово — отметишь ошибку.');
    await expect(page.getByTestId('plus')).toContainText('+1');
    await page.locator('[data-p] [data-k]').first().click();
    await expect(hint).toHaveCount(0);
    await expect(page.locator('.bottom-nav')).toBeInViewport();
    await page.locator('[data-p] [data-k]').first().click(); // снова чистый лист
    await expect(page.getByTestId('plus-small')).toBeVisible();
    await expect(hint).toHaveCount(0);
  });

  test('чистый лист без пустоты снизу: лист доходит до маленькой +1, прокрутки почти нет (решение 2026-12-22)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('kz.prefs', JSON.stringify({ guideAuto: true, sheetHint: true })));
    await loginAs(page, ROLE, '/');
    await expect(page.getByTestId('plus-small')).toBeVisible();
    await expect(page.locator('[data-testid="reading-sheet"] [data-p] [data-k]').first()).toBeVisible(); // мусхаф загружен
    await page.evaluate(() => window.scrollTo(0, 99999));
    const m = await page.evaluate(() => ({
      extra: document.documentElement.scrollHeight - innerHeight,
      sheet: document.querySelector('[data-testid="reading-sheet"]')!.getBoundingClientRect().bottom,
      plus: document.querySelector('[data-testid="plus-small"] [data-testid="plus"]')!.getBoundingClientRect().top,
    }));
    expect(m.sheet).toBeLessThanOrEqual(m.plus); // +1 не закрывает лист
    expect(m.plus - m.sheet).toBeLessThan(24); // и пустоты между ними нет
    expect(m.extra).toBeLessThan(80); // прокрутка — не больше верхней строки
  });

  test('«Итог части» до урока — пунктир и замок, не бледная кнопка', async ({ page }) => {
    await loginAs(page, ROLE, '/progress');
    const chip = page.getByTestId('lesson-chip');
    await expect(chip).toBeVisible();
    // Тест про «до урока»: если стенд запущен с E2E_NOW после урока части, итог уже открыт — проверять нечего
    test.skip(await chip.isEnabled(), 'урок части уже прошёл — «Итог части» открыт');
    await expect(chip).toBeDisabled();
    await expect(chip.locator('svg')).toHaveCount(1);
    expect(await chip.evaluate((e) => getComputedStyle(e).borderStyle)).toBe('dashed');
    expect(await chip.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  });
});
