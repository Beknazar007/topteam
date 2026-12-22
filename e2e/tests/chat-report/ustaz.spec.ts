// chat-report — устаз группы «Стенд Медресе» (Айгерим Устазова): карточка «Telegram-группа» на экране «Группа».
// Спека specs/chat-report.md. Привязку из чата имитирует link_group_chat на базе стенда (как вызвал бы webhook
// от service_role); Telegram не открывается: window.open подменён и только запоминает ссылку.
import type { Page } from '@playwright/test';
import { test, expect, loginAs, rpc, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import type { Backend } from '../../stand/backend';

const ROLE = 'ustaz' as const;
const BOT = 'KazykStandBot'; // VITE_TELEGRAM_BOT_USERNAME стенда (playwright.config.ts)
const CHAT = -1001234567890;
const CHAT2 = -1001234567891;

const card = (page: Page) => page.getByTestId('chat-card');
const linkBtn = (page: Page) => card(page).getByRole('button', { name: 'Привязать Telegram-группу' });

/** Ссылки, которые приложение пыталось открыть (window.open). */
async function captureOpen(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((u: string) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(u));
      return {} as Window;
    }) as typeof window.open;
  });
}
const opened = (page: Page) => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);

/** Действующий код группы 1 (тот, что показан в карточке). */
async function pendingCode(b: Backend, g: string) {
  const [r] = await b.sql<{ code: string }>(
    `select code from chat_link_codes where gym_id = $1 and used_at is null and expires_at > now() order by created_at desc limit 1`,
    [g],
  );
  return r?.code;
}
/** Команда привязки пришла в чат — как её передал бы webhook (service_role). */
const linkFromChat = (b: Backend, code: string, chat = CHAT, title = 'Шакирттер стенда', tg = PEOPLE.ustaz.tg) =>
  b.sql<{ r: { ok: boolean; error?: string } }>(`select link_group_chat($1, $2, $3, 'supergroup', $4) r`, [code, tg, chat, title]);

async function linkViaUi(page: Page, b: Backend, g: string, chat = CHAT, title = 'Шакирттер стенда') {
  await linkBtn(page).click();
  await expect(card(page).getByTestId('chat-code')).toBeVisible();
  const code = await pendingCode(b, g);
  const [{ r }] = await linkFromChat(b, code, chat, title);
  expect(r.ok).toBe(true);
  return code;
}

test.describe(`chat-report · ${ROLE}`, () => {
  test('CR-1: карточка «Telegram-группа» — текст, кнопка ≥ 48px, 390px без горизонтального скролла', async ({ page }) => {
    await loginAs(page, ROLE, '/group');
    await expect(page.getByRole('heading', { name: 'Telegram-группа' })).toBeVisible();
    await expect(
      card(page).getByText(
        'Бот будет каждый день в 23:59 писать в группу шакиртов, кто выполнил норму чтения, а в день урока — в начале урока, кто дошёл до цели',
      ),
    ).toBeVisible();
    const box = await linkBtn(page).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(48);
    await expectNoHScroll(page);
  });

  test('CR-2: «Привязать» — код из 8 символов, ссылка startgroup=link_<КОД>, команда, «Скопировать», «Код действует до»; повтор — новый код', async ({
    page,
    backend,
    seed,
  }) => {
    await captureOpen(page);
    await loginAs(page, ROLE, '/group');
    await linkBtn(page).click();
    const block = card(page).getByTestId('chat-code');
    await expect(block).toBeVisible();
    const code = await pendingCode(backend, seed.g1);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    await expect.poll(() => opened(page)).toEqual([`https://t.me/${BOT}?startgroup=link_${code}`]);
    await expect(block.getByText('Команда для группы:')).toBeVisible();
    await expect(block.getByText(`/link@${BOT} ${code}`, { exact: true })).toBeVisible();
    await expect(block.getByRole('button', { name: 'Скопировать' })).toBeVisible();
    const [{ hm }] = await backend.sql<{ hm: string }>(
      `select to_char(expires_at at time zone 'Asia/Bishkek', 'HH24:MI') hm from chat_link_codes where code = $1`,
      [code],
    );
    await expect(block.getByText(`Код действует до ${hm}`)).toBeVisible();
    // «Открыть Telegram» — та же ссылка ещё раз (если браузер заблокировал новую вкладку)
    await block.getByRole('button', { name: 'Открыть Telegram' }).click();
    await expect.poll(async () => (await opened(page)).length).toBe(2);
    await expectNoHScroll(page);
    // Повторное нажатие — новый код, прежний не действует
    await linkBtn(page).click();
    await expect.poll(() => pendingCode(backend, seed.g1)).not.toBe(code);
    const code2 = await pendingCode(backend, seed.g1);
    await expect(block.getByText(`/link@${BOT} ${code2}`, { exact: true })).toBeVisible();
    const [{ r }] = await linkFromChat(backend, code);
    expect(r.error).toBe('bad_code');
  });

  test('CR-3, CR-19: после привязки карточка сама показывает название и включённый «Ежедневный отчёт»; «Отчётов ещё не было» → «Последний отчёт»', async ({
    page,
    backend,
    seed,
  }) => {
    await captureOpen(page);
    await loginAs(page, ROLE, '/group');
    await linkViaUi(page, backend, seed.g1);
    // Опрос раз в 5 с, пока код действует — без перезагрузки
    await expect(card(page).getByText('Telegram-группа привязана: Шакирттер стенда')).toBeVisible({ timeout: 12_000 });
    await expect(card(page).getByRole('switch', { name: 'Ежедневный отчёт' })).toHaveAttribute('aria-checked', 'true');
    await expect(card(page).getByText('Отчётов ещё не было')).toBeVisible();
    await expect(card(page).getByTestId('chat-code')).toHaveCount(0);
    await expectNoHScroll(page);
    await backend.sql(`update group_chats set last_report_at = '2026-12-16T17:59:30Z' where gym_id = $1`, [seed.g1]);
    await page.reload();
    await expect(card(page).getByText('Последний отчёт: 16.12 в 23:59')).toBeVisible();
  });

  test('CR-5: привязка другого чата заменяет прежний — новое название', async ({ page, backend, seed }) => {
    await captureOpen(page);
    await loginAs(page, ROLE, '/group');
    await linkViaUi(page, backend, seed.g1);
    await expect(card(page).getByText('Telegram-группа привязана: Шакирттер стенда')).toBeVisible({ timeout: 12_000 });
    // «Привязать заново» и «Отвязать» — в «⋯» (решение 2026-12-22)
    await card(page).getByTestId('chat-menu').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Привязать заново' }).click();
    await expect(card(page).getByTestId('chat-code')).toBeVisible();
    const code = await pendingCode(backend, seed.g1);
    await linkFromChat(backend, code, CHAT2, 'Новый чат шакиртов');
    await expect(card(page).getByText('Telegram-группа привязана: Новый чат шакиртов')).toBeVisible({ timeout: 12_000 });
    const rows = await backend.sql<{ chat_id: string }>(`select chat_id::text from group_chats where gym_id = $1`, [seed.g1]);
    expect(rows).toEqual([{ chat_id: String(CHAT2) }]);
  });

  test('CR-7: выключение «Ежедневного отчёта» сохраняется после перезагрузки', async ({ page, backend, seed }) => {
    await captureOpen(page);
    await loginAs(page, ROLE, '/group');
    await linkViaUi(page, backend, seed.g1);
    const sw = card(page).getByRole('switch', { name: 'Ежедневный отчёт' });
    await expect(sw).toHaveAttribute('aria-checked', 'true', { timeout: 12_000 });
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await page.reload();
    await expect(card(page).getByRole('switch', { name: 'Ежедневный отчёт' })).toHaveAttribute('aria-checked', 'false');
    const [g] = await backend.sql<{ enabled: boolean }>(`select enabled from group_chats where gym_id = $1`, [seed.g1]);
    expect(g.enabled).toBe(false);
  });

  test('CR-6: «Отвязать» — подтверждение с названием, затем снова состояние CR-1', async ({ page, backend, seed }) => {
    await captureOpen(page);
    await loginAs(page, ROLE, '/group');
    await linkViaUi(page, backend, seed.g1);
    await card(page).getByTestId('chat-menu').click({ timeout: 12_000 });
    await page.getByRole('dialog').getByRole('button', { name: 'Отвязать' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByText('Отвязать группу «Шакирттер стенда»? Бот перестанет присылать туда отчёты.')).toBeVisible();
    await dlg.getByRole('button', { name: 'Отвязать' }).click();
    await expect(linkBtn(page)).toBeVisible();
    await expect(card(page).getByText(/Telegram-группа привязана/)).toHaveCount(0);
    expect(await backend.sql(`select 1 from group_chats where gym_id = $1`, [seed.g1])).toHaveLength(0);
  });

  test('CR-17: бот потерял доступ — предупреждение с названием чата', async ({ page, backend, seed }) => {
    await captureOpen(page);
    await loginAs(page, ROLE, '/group');
    await linkViaUi(page, backend, seed.g1);
    await expect(card(page).getByText('Telegram-группа привязана: Шакирттер стенда')).toBeVisible({ timeout: 12_000 });
    await backend.sql(`select chat_bot_status($1, 'kicked', false, null)`, [CHAT]);
    await page.reload();
    await expect(card(page).getByRole('alert')).toHaveText(
      'Бот не может писать в «Шакирттер стенда». Добавьте бота в группу заново и разрешите ему писать сообщения, или привяжите группу снова.',
    );
    await expectNoHScroll(page);
  });

  test('CR-22: устаз не управляет чатом чужой группы', async ({ backend, seed }) => {
    for (const fn of ['chat_link_code', 'group_chat_status', 'unlink_group_chat']) {
      expect((await rpc(backend, ROLE, fn, { p_gym: seed.g2 })).error, fn).toBe('forbidden');
    }
    expect((await rpc(backend, ROLE, 'set_chat_report', { p_gym: seed.g2, p_enabled: false })).error).toBe('forbidden');
  });
});
