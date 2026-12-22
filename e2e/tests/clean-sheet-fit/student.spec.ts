// clean-sheet-fit — ученик. Решения 2026-12-22 (видео человека):
// 1) всё листается справа налево, как Коран: следующая неделя — слева, A справа, B слева;
// 2) фрагмент заучивания на нескольких листах ведёт себя как «Чтение»: свайп, чистый лист, маленькая +1, удержание слова.
import type { Page } from '@playwright/test';
import { test, expect, loginAs, rpc } from '../../fixtures/app';
import { openWeeks } from '../student-progress/data';

const ROLE = 'student' as const;
const CLEAN = { guideAuto: true, sheetHint: true }; // без readingChrome — чистый лист

// Меню внизу спрятано сдвигом за край экрана (transform), а не display:none
const navOff = (page: Page) => page.locator('.bottom-nav').first().evaluate((e) => e.getBoundingClientRect().top >= innerHeight - 1);
const x = async (page: Page, sel: ReturnType<Page['locator']>) => (await sel.boundingBox())!.x;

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

test.describe(`clean-sheet-fit · ${ROLE}`, () => {
  test('«Чтение»: справа налево — B слева от A, «следующая неделя» слева от «прошлой»', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    const bar = page.getByTestId('parts-toggle');
    if ((await bar.getAttribute('aria-expanded')) !== 'true') await bar.click();
    const a = page.getByRole('button', { name: /^A\s*Стр\./ });
    const b = page.getByRole('button', { name: /^B\s*Стр\./ });
    expect(await x(page, b)).toBeLessThan(await x(page, a));
    const next = page.getByTestId('week-nav-next');
    const prev = page.getByTestId('week-nav-prev');
    expect(await x(page, next)).toBeLessThan(await x(page, prev));
    await expect(next).toHaveText('‹');
    await expect(prev).toHaveText('›');
  });

  test('«Прогресс»: «следующая неделя» слева, «прошлая» справа', async ({ page }) => {
    await loginAs(page, ROLE, '/progress');
    await openWeeks(page);
    const next = page.getByTestId('week-next');
    const prev = page.getByTestId('week-prev');
    await expect(prev).toBeVisible();
    expect(await x(page, next)).toBeLessThan(await x(page, prev));
    await expect(next).toHaveText('‹');
  });

  test('фрагмент на нескольких листах — как «Чтение»: чистый лист, маленькая +1, свайп, нажатие — меню, удержание — шторка слова', async ({
    page,
    backend,
  }) => {
    const long = (await rpc(backend, ROLE, 'save_goal', { p_id: null, p_user: null, p_surah: 67, p_from: 1, p_to: 30, p_due: null, p_reps: 10 }))
      .data as { id: string };
    await page.addInitScript((p) => localStorage.setItem('kz.prefs', JSON.stringify(p)), CLEAN);
    await loginAs(page, ROLE, `/hifz/${long.id}`);
    await expect(page.locator('[data-p] [data-k]').first()).toBeVisible();
    // Чистый лист: меню внизу и док спрятаны, стрелок нет — маленькая +1 и номер листа под листом
    await expect(page.getByTestId('plus-small')).toBeVisible();
    await expect.poll(() => navOff(page)).toBe(true);
    await expect(page.getByTestId('goal-pages')).toHaveCount(0);
    await expect(page.getByTestId('goal-range')).toContainText(/· 1\/\d$/);
    const first = await page.locator('[data-p]').first().getAttribute('data-p');
    // Свайп вправо — следующий лист (как в мусхафе), и при этом не «назад»
    await swipe(page, 'right');
    await expect(page.getByTestId('goal-range')).toContainText(/· 2\/\d$/);
    await expect(page).toHaveURL(new RegExp(`/hifz/${long.id}$`));
    expect(await page.locator('[data-p]').first().getAttribute('data-p')).not.toBe(first);
    await swipe(page, 'left');
    await expect(page.getByTestId('goal-range')).toContainText(/· 1\/\d$/);
    // +1 считает повторение
    const gplus = page.getByRole('button', { name: /^Повторил фрагмент: \+1/ });
    await gplus.click();
    await expect(gplus).toHaveAccessibleName(/1 \/ 10$/);
    // Удержание слова — шторка ошибки
    const w = page.locator('[data-p] [data-k]').nth(3);
    await w.hover();
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(page.getByRole('textbox', { name: 'Заметка или замечание устаза' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('textbox', { name: 'Заметка или замечание устаза' })).toBeHidden();
    // Короткое нажатие на лист — меню и док со стрелками; ещё раз — снова чистый лист
    await page.locator('[data-p] [data-k]').nth(3).click();
    await expect.poll(() => navOff(page)).toBe(false);
    await expect(page.getByTestId('goal-pages')).toBeVisible();
    await expect(page.getByTestId('plus-small')).toHaveCount(0);
    await page.locator('[data-p] [data-k]').nth(3).click();
    await expect(page.getByTestId('plus-small')).toBeVisible();
  });
});
