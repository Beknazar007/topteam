// nav-gestures — ученик. Решение 2026-12-22 (видео человека): свайп слева направо — «назад» на всех экранах,
// кроме «Чтения» и «Мусхафа» (там свайп листает страницы); нижнее меню прячется при прокрутке вниз.
import type { Page } from '@playwright/test';
import { test, expect, loginAs } from '../../fixtures/app';

const ROLE = 'student' as const;

/** Свайп пальцем по элементу: touchstart в x0 → touchend в x0 + dx. */
async function swipe(page: Page, selector: string, x0: number, dx: number) {
  await page.locator(selector).first().evaluate(
    (el, [a, d]) => {
      const mk = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [mk(a)], changedTouches: [mk(a)] }));
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [mk(a + d)] }));
    },
    [x0, dx],
  );
}

test.describe(`nav-gestures · ${ROLE}`, () => {
  test('свайп вправо — назад по истории; открытый первым экран уходит на «Чтение»', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await page.locator('.bottom-nav').getByRole('link', { name: 'Я', exact: true }).click();
    await expect(page).toHaveURL(/\/more$/);
    await swipe(page, 'main', 250, -120); // влево — не «назад»
    await expect(page).toHaveURL(/\/more$/);
    await swipe(page, 'main', 20, 140);
    await expect(page).toHaveURL(/\/$/);

    await loginAs(page, ROLE, '/progress');
    await swipe(page, 'main', 20, 140);
    await expect(page).toHaveURL(/\/$/);
  });

  test('на «Мусхафе» свайп листает, а не уходит назад', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    await page.locator('.bottom-nav').getByRole('link', { name: 'Я', exact: true }).click();
    await page.goto('/mushaf');
    await swipe(page, 'main', 20, 140);
    await expect(page).toHaveURL(/\/mushaf/);
  });

  test('меню прячется при прокрутке вниз и возвращается при прокрутке вверх', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 420 });
    await loginAs(page, ROLE, '/more');
    const nav = page.locator('.bottom-nav');
    await expect(nav).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect(page.locator('html')).toHaveAttribute('data-navhidden', '1');
    await expect(nav).not.toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 150));
    await expect(page.locator('html')).not.toHaveAttribute('data-navhidden');
    await expect(nav).toBeInViewport();
  });
});
