// chat-report — ученик (Бакыт Окуучуев): карточки «Telegram-группа» не видит, RPC привязки — forbidden (CR-21).
// Спека specs/chat-report.md.
import { test, expect, loginAs, expectRpcError, PEOPLE } from '../../fixtures/app';

const ROLE = 'student' as const;

test.describe(`chat-report · ${ROLE}`, () => {
  test('CR-21: /group уводит на «Чтение», карточки «Telegram-группа» нет; 4 RPC — forbidden', async ({ page, backend, seed }) => {
    // Чат группы уже привязан — ученик всё равно ничего о нём не узнаёт
    await backend.sql(
      `insert into group_chats (gym_id, chat_id, chat_type, title) values ($1, -1009999, 'supergroup', 'Секретный чат')`,
      [seed.g1],
    );
    await loginAs(page, ROLE, '/group');
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByTestId('chat-card')).toHaveCount(0);
    await expect(page.getByText('Telegram-группа')).toHaveCount(0);
    await expect(page.getByText('Секретный чат')).toHaveCount(0);
    for (const fn of ['chat_link_code', 'group_chat_status', 'unlink_group_chat']) {
      await expectRpcError(backend, ROLE, fn, { p_gym: seed.g1 }, 'forbidden');
    }
    await expectRpcError(backend, ROLE, 'set_chat_report', { p_gym: seed.g1, p_enabled: false }, 'forbidden');
    // Таблицы напрямую — отказ прав
    const r = await backend.select({ uid: PEOPLE.student.id }, 'group_chats', new URLSearchParams()).catch((e: Error) => e);
    expect(r instanceof Error).toBe(true);
    expect(await backend.sql(`select 1 from group_chats where gym_id = $1`, [seed.g1])).toHaveLength(1);
  });
});
