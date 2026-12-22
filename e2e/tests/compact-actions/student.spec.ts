// compact-actions — ученик. Решение 2026-12-22 (видео человека): действия — иконки в шапке, а не большие кнопки;
// вкладка «Ещё» стала «Я» с профилем сверху.
import { test, expect, loginAs, expectNoHScroll, PEOPLE } from '../../fixtures/app';

const ROLE = 'student' as const;

test.describe(`compact-actions · ${ROLE}`, () => {
  test('«Неделя»: иконки «Прогресс группы» и «Мой прогресс» в шапке, неделя сразу под ней', async ({ page }) => {
    await loginAs(page, ROLE, '/week');
    for (const name of ['Прогресс группы', 'Мой прогресс']) {
      const b = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.y).toBeLessThan(80);
    }
    const firstCard = (await page.locator('main .card').first().boundingBox())!;
    expect(firstCard.y).toBeLessThan(140);
    await expectNoHScroll(page);
  });

  test('«Заучивание»: «Новая цель» — круглая «+» в шапке; фрагмент: «Изменить» — ✎', async ({ page }) => {
    await loginAs(page, ROLE, '/hifz');
    const plus = page.getByTestId('new-goal');
    await expect(plus).toHaveAccessibleName('Новая цель');
    expect((await plus.boundingBox())!.width).toBeLessThan(50);
    await plus.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: /Ан-Наба/ }).click();
    const edit = page.getByTestId('goal-edit-btn');
    await expect(edit).toHaveAccessibleName('Изменить');
    expect((await edit.boundingBox())!.width).toBeLessThan(50);
  });

  test('вкладка «Я» («Мен»): профиль сверху — имя, группа и роль, ✎ меняет имя', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/');
    await page.locator('.bottom-nav').getByRole('link', { name: 'Я', exact: true }).click();
    await expect(page).toHaveURL(/\/more$/);
    await expect(page.getByRole('heading', { name: 'Я', exact: true })).toBeVisible();
    await expect(page.getByTestId('my-name')).toHaveText(PEOPLE[ROLE].name);
    await expect(page.getByText('Стенд Медресе · Ученик')).toBeVisible();
    await page.getByRole('button', { name: 'Изменить имя' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await backend.sql(`update profiles set lang = 'ky' where id = $1`, [PEOPLE[ROLE].id]);
    await page.reload();
    await expect(page.locator('.bottom-nav').getByRole('link', { name: 'Мен', exact: true })).toBeVisible();
  });
});
