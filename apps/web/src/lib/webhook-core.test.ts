// Webhook бота (supabase/functions/_shared/webhook-core.ts): привязка группы, my_chat_member, миграция чата и прежние
// личные сценарии — с подменёнными Bot API и базой (фича chat-report: CR-3, CR-4, CR-17, CR-18, CR-24).
import { ALLOWED_UPDATES, handleUpdate, setupWebhook, type RpcResult, type TgUpdate, type WebhookDeps } from '../../../../supabase/functions/_shared/webhook-core.ts';
import { linkReplies } from '../../../../supabase/functions/_shared/chat-report-texts.ts';
import { botTexts } from '../../../../supabase/functions/_shared/bot-texts.ts';

type Call = [string, Record<string, unknown>];

function fake(rpcResult: (fn: string, args: Record<string, unknown>) => RpcResult = () => ({ data: null, error: null })) {
  const sent: Call[] = [];
  const rpcs: Call[] = [];
  const db: string[] = [];
  const deps: WebhookDeps = {
    botUsername: 'TopTeam07Bot',
    siteUrl: 'https://app.example',
    tg: async (m, p) => {
      sent.push([m, p]);
      return { ok: true };
    },
    rpc: async (fn, args) => {
      rpcs.push([fn, args]);
      return rpcResult(fn, args);
    },
    profileLang: async (id) => {
      db.push(`lang:${id}`);
      return 'ky';
    },
    confirmLogin: async (nonce) => {
      db.push(`login:${nonce}`);
      return nonce === 'abcdefghijklmnop';
    },
    setNotify: async (id, on) => {
      db.push(`notify:${id}:${on}`);
    },
  };
  return { deps, sent, rpcs, db };
}

const USTAZ = { id: 603, first_name: 'Устаз' };
const group = (text: string, extra: Record<string, unknown> = {}): TgUpdate => ({
  message: { message_id: 77, from: USTAZ, chat: { id: -100123, type: 'supergroup', title: 'Шакирттер' }, text, ...extra },
});
const priv = (text: string): TgUpdate => ({ message: { message_id: 5, from: USTAZ, chat: { id: 603, type: 'private' }, text } });

describe('webhook-core', () => {
  it('CR-3: привязка в группе → link_group_chat и ответ П1 на команду', async () => {
    const f = fake(() => ({ data: { ok: true, gym_name: 'Медресе' }, error: null }));
    await handleUpdate(group('/start@TopTeam07Bot link_ab2cd3ef'), f.deps);
    expect(f.rpcs).toEqual([
      ['link_group_chat', { p_code: 'AB2CD3EF', p_tg_id: 603, p_chat_id: -100123, p_chat_type: 'supergroup', p_title: 'Шакирттер' }],
    ]);
    expect(f.sent).toEqual([
      ['sendMessage', { chat_id: -100123, text: linkReplies.ok('Медресе'), reply_to_message_id: 77, allow_sending_without_reply: true }],
    ]);
    expect(f.sent[0][1]).not.toHaveProperty('parse_mode');
  });

  it('CR-3: запасной путь /link@бот КОД в обычной группе', async () => {
    const f = fake(() => ({ data: { ok: true, gym_name: 'М' }, error: null }));
    await handleUpdate({ message: { message_id: 1, from: USTAZ, chat: { id: -5, type: 'group', title: 'Г' }, text: '/link@TopTeam07Bot AB2CD3EF' } }, f.deps);
    expect(f.rpcs[0][1]).toMatchObject({ p_code: 'AB2CD3EF', p_chat_type: 'group', p_chat_id: -5 });
  });

  it('CR-4: каждый код ошибки → свой текст', async () => {
    for (const code of ['bad_code', 'not_staff', 'chat_taken', 'not_group'] as const) {
      const f = fake(() => ({ data: { ok: false, error: code }, error: null }));
      await handleUpdate(group('/link@TopTeam07Bot AB2CD3EF'), f.deps);
      expect(f.sent[0][1].text, code).toBe(linkReplies[code]);
    }
  });

  it('сбой базы или неизвестный код ошибки — молчим', async () => {
    const f = fake(() => ({ data: null, error: { message: 'boom' } }));
    await handleUpdate(group('/link@TopTeam07Bot AB2CD3EF'), f.deps);
    const g = fake(() => ({ data: { ok: false, error: 'weird' }, error: null }));
    await handleUpdate(group('/link@TopTeam07Bot AB2CD3EF'), g.deps);
    expect(f.sent).toEqual([]);
    expect(g.sent).toEqual([]);
  });

  it('CR-4: /link в личном чате → «…тобуна жөнөтүңүз», без базы', async () => {
    for (const text of ['/link AB2CD3EF', '/link@TopTeam07Bot AB2CD3EF', '/start link_AB2CD3EF', '/link']) {
      const f = fake();
      await handleUpdate(priv(text), f.deps);
      expect(f.sent, text).toEqual([['sendMessage', { chat_id: 603, text: 'Бул буйрукту шакирттердин тобуна жөнөтүңүз.' }]]);
      expect(f.rpcs).toEqual([]);
      expect(f.db).toEqual([]);
    }
  });

  it('CR-24: обычный текст, /help@bot, команда чужому боту, сообщение бота в группе — ни базы, ни ответа', async () => {
    for (const u of [
      group('Ассаламу алейкум'),
      group('/help@TopTeam07Bot'),
      group('/link@OtherBot AB2CD3EF'),
      group('/start'),
      { message: { message_id: 1, from: { id: 1, is_bot: true }, chat: { id: -100123, type: 'supergroup' }, text: '/link AB2CD3EF' } },
      { message: { message_id: 1, chat: { id: -100123, type: 'supergroup' }, text: '/link AB2CD3EF' } },
      { message: { message_id: 1, from: USTAZ, chat: { id: -100, type: 'channel' }, text: '/link AB2CD3EF' } },
    ] as TgUpdate[]) {
      const f = fake();
      await handleUpdate(u, f.deps);
      expect(f.rpcs).toEqual([]);
      expect(f.sent).toEqual([]);
      expect(f.db).toEqual([]);
    }
  });

  it('CR-17: my_chat_member kicked → chat_bot_status', async () => {
    const f = fake();
    await handleUpdate({ my_chat_member: { chat: { id: -100123, type: 'supergroup', title: 'Т' }, new_chat_member: { status: 'kicked' } } }, f.deps);
    await handleUpdate(
      { my_chat_member: { chat: { id: -100123, type: 'supergroup' }, new_chat_member: { status: 'restricted', can_send_messages: false } } },
      f.deps,
    );
    await handleUpdate({ my_chat_member: { chat: { id: 603, type: 'private' }, new_chat_member: { status: 'kicked' } } }, f.deps);
    expect(f.rpcs).toEqual([
      ['chat_bot_status', { p_chat_id: -100123, p_status: 'kicked', p_can_send: true, p_title: 'Т' }],
      ['chat_bot_status', { p_chat_id: -100123, p_status: 'restricted', p_can_send: false, p_title: null }],
    ]);
    expect(f.sent).toEqual([]);
  });

  it('CR-18: migrate_to_chat_id и migrate_from_chat_id → chat_migrate', async () => {
    const f = fake();
    await handleUpdate({ message: { message_id: 1, chat: { id: -123, type: 'group' }, migrate_to_chat_id: -100999 } }, f.deps);
    await handleUpdate({ message: { message_id: 2, chat: { id: -100999, type: 'supergroup' }, migrate_from_chat_id: -123 } }, f.deps);
    expect(f.rpcs).toEqual([
      ['chat_migrate', { p_old: -123, p_new: -100999 }],
      ['chat_migrate', { p_old: -123, p_new: -100999 }],
    ]);
    expect(f.sent).toEqual([]);
  });

  it('личные сценарии как раньше: login, join, stop/notify, /start, прочий текст', async () => {
    const ky = botTexts('ky');
    let f = fake();
    await handleUpdate(priv('/start login_abcdefghijklmnop'), f.deps);
    expect(f.db).toEqual(['lang:603', 'login:abcdefghijklmnop']);
    expect(f.sent[0][1]).toMatchObject({ chat_id: 603, text: ky.loginOk });
    f = fake();
    await handleUpdate(priv('/start login_zzzzzzzzzzzzzzzz'), f.deps);
    expect(f.sent[0][1].text).toBe(ky.loginExpired);
    f = fake();
    await handleUpdate(priv('/start join_ab12cd'), f.deps);
    expect(f.sent[0][1]).toMatchObject({
      text: ky.join,
      reply_markup: { inline_keyboard: [[{ text: ky.joinButton, web_app: { url: 'https://app.example/join/AB12CD' } }]] },
    });
    f = fake();
    await handleUpdate(priv('/stop'), f.deps);
    await handleUpdate(priv('/notify'), f.deps);
    expect(f.db.filter((x) => x.startsWith('notify'))).toEqual(['notify:603:false', 'notify:603:true']);
    expect(f.sent.map((s) => s[1].text)).toEqual([ky.notifyOff, ky.notifyOn]);
    f = fake();
    await handleUpdate(priv('/start'), f.deps);
    expect(f.sent[0][1]).toMatchObject({ text: ky.start, reply_markup: { inline_keyboard: [[{ web_app: { url: 'https://app.example/' } }]] } });
    f = fake();
    await handleUpdate(priv('привет'), f.deps);
    await handleUpdate({ message: { message_id: 1, from: { id: 9, is_bot: true }, chat: { id: 9, type: 'private' }, text: '/start' } }, f.deps);
    await handleUpdate(null, f.deps);
    expect(f.sent).toEqual([]);
    expect(f.db).toEqual([]);
    expect(f.rpcs).toEqual([]);
  });

  it('setup: allowed_updates — message и my_chat_member', async () => {
    const calls: Call[] = [];
    const out = await setupWebhook(
      { siteUrl: 'https://app.example', tg: async (m, p) => (calls.push([m, p]), { ok: true, result: { allowed_updates: ALLOWED_UPDATES } }) },
      'https://x.supabase.co/functions/v1/tg-webhook',
      'secret',
    );
    expect(calls[0]).toEqual([
      'setWebhook',
      { url: 'https://x.supabase.co/functions/v1/tg-webhook', secret_token: 'secret', allowed_updates: ['message', 'my_chat_member'] },
    ]);
    expect(calls.map((c) => c[0])).toEqual(['setWebhook', 'setChatMenuButton', 'setMyCommands', 'setMyCommands', 'getWebhookInfo', 'getMe']);
    expect(out.info.allowed_updates).toEqual(['message', 'my_chat_member']);
  });
});
