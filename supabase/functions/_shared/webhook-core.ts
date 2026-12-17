// Логика webhook бота Kazyk · Хифз (@TopTeam07Bot) без Deno: tg-webhook/index.ts — тонкий адаптер, а этот модуль
// vitest проверяет с подменёнными Telegram API и базой (apps/web/src/lib/webhook-core.test.ts).
//
// Личный чат (как раньше):
//   /start                 — приветствие (AC-41) + кнопка Mini App
//   /start join_<КОД>      — приглашение по коду группы: кнопка Mini App сразу на /join/<КОД>
//   /start login_<nonce>   — подтверждение входа из браузера
//   /stop, /notify         — выкл/вкл напоминания (profiles.notify, AC-41)
//   /link …, /start link_… — «отправьте команду в группу» (CR-4), без запроса в базу
// Группа / супергруппа (фича chat-report):
//   команда привязки (/start@бот link_<КОД>, /link@бот <КОД>) → link_group_chat, ответ П1 или текст ошибки (CR-3, CR-4);
//   migrate_to_chat_id / migrate_from_chat_id → chat_migrate (CR-18);
//   любое другое сообщение — молча: ни ответа, ни запроса в базу, текст не сохраняется (CR-24).
// my_chat_member (бота удалили, исключили, запретили писать) → chat_bot_status (CR-17).
import { APP_NAME, appKeyboard, botCommands, botTexts, parseJoin, parseLinkCommand, parseLogin, pickLang } from './bot-texts.ts';
import { linkReplies, type LinkError } from './chat-report-texts.ts';

export type TgUser = { id: number; first_name?: string; last_name?: string; username?: string; is_bot?: boolean; language_code?: string };
type TgChat = { id: number; type: string; title?: string };
type TgMessage = {
  message_id: number;
  from?: TgUser;
  chat: TgChat;
  text?: string;
  migrate_to_chat_id?: number;
  migrate_from_chat_id?: number;
};
type TgChatMember = { status: string; can_send_messages?: boolean };
export type TgUpdate = {
  message?: TgMessage;
  my_chat_member?: { chat: TgChat; from?: TgUser; new_chat_member: TgChatMember };
};

export type RpcResult = { data: unknown; error: { message: string } | null };

export interface WebhookDeps {
  botUsername: string;
  siteUrl: string;
  /** Вызов Bot API (sendMessage …). */
  tg(method: string, payload: Record<string, unknown>): Promise<unknown>;
  /** RPC базы от имени service_role. */
  rpc(fn: string, args: Record<string, unknown>): Promise<RpcResult>;
  /** Язык профиля по tg_id (null — профиля нет). */
  profileLang(tgId: number): Promise<string | null>;
  /** Подтвердить вход из браузера; false — ссылка устарела. */
  confirmLogin(nonce: string, user: TgUser): Promise<boolean>;
  setNotify(tgId: number, on: boolean): Promise<void>;
  log?(...args: unknown[]): void;
}

/** Типы обновлений, которые получает webhook: my_chat_member — для CR-17 (бота удалили из группы). */
export const ALLOWED_UPDATES = ['message', 'my_chat_member'];

const GROUP_TYPES = ['group', 'supergroup'];
// Команда привязки в личном чате: подсказать, что её нужно отправить в группу
const PRIVATE_LINK = /^\/(?:link(?:@\w+)?(?:\s|$)|start(?:@\w+)?\s+link_)/;

export async function handleUpdate(update: TgUpdate | null | undefined, deps: WebhookDeps): Promise<void> {
  if (!update) return;
  if (update.my_chat_member) return handleMyChatMember(update.my_chat_member, deps);
  const msg = update.message;
  if (!msg?.chat) return;
  if (GROUP_TYPES.includes(msg.chat.type)) return handleGroupMessage(msg, deps);
  if (msg.chat.type === 'private') return handlePrivate(msg, deps);
}

async function handleMyChatMember(m: NonNullable<TgUpdate['my_chat_member']>, deps: WebhookDeps) {
  if (!GROUP_TYPES.includes(m.chat?.type)) return;
  const { error } = await deps.rpc('chat_bot_status', {
    p_chat_id: m.chat.id,
    p_status: m.new_chat_member?.status ?? null,
    p_can_send: m.new_chat_member?.can_send_messages ?? true,
    p_title: m.chat.title ?? null,
  });
  if (error) deps.log?.('chat_bot_status:', error.message);
}

async function handleGroupMessage(msg: TgMessage, deps: WebhookDeps) {
  if (msg.migrate_to_chat_id) {
    const { error } = await deps.rpc('chat_migrate', { p_old: msg.chat.id, p_new: msg.migrate_to_chat_id });
    if (error) deps.log?.('chat_migrate:', error.message);
    return;
  }
  if (msg.migrate_from_chat_id) {
    const { error } = await deps.rpc('chat_migrate', { p_old: msg.migrate_from_chat_id, p_new: msg.chat.id });
    if (error) deps.log?.('chat_migrate:', error.message);
    return;
  }
  const from = msg.from;
  const code = msg.text && from && !from.is_bot ? parseLinkCommand(msg.text, deps.botUsername) : null;
  if (!code || !from) return; // CR-24: остальное в группе не читаем и не отвечаем

  const { data, error } = await deps.rpc('link_group_chat', {
    p_code: code,
    p_tg_id: from.id,
    p_chat_id: msg.chat.id,
    p_chat_type: msg.chat.type,
    p_title: msg.chat.title ?? '',
  });
  if (error) {
    // Сбой базы: текста для него в спеке нет — молчим, устаз повторит команду
    deps.log?.('link_group_chat:', error.message);
    return;
  }
  const r = (data ?? {}) as { ok?: boolean; error?: string; gym_name?: string };
  let text: string | null = null;
  if (r.ok) text = linkReplies.ok(r.gym_name ?? '');
  else if (r.error && r.error in linkReplies && r.error !== 'ok') text = linkReplies[r.error as LinkError];
  if (!text) return;
  // Простой текст без parse_mode: название группы приложения не нужно экранировать
  await deps.tg('sendMessage', {
    chat_id: msg.chat.id,
    text,
    reply_to_message_id: msg.message_id,
    allow_sending_without_reply: true,
  });
}

async function handlePrivate(msg: TgMessage, deps: WebhookDeps) {
  const from = msg.from;
  const text = msg.text ?? '';
  if (!from || from.is_bot) return;
  if (PRIVATE_LINK.test(text)) {
    await deps.tg('sendMessage', { chat_id: msg.chat.id, text: linkReplies.not_group });
    return;
  }
  // Не команда бота — не отвечаем и не ходим в базу
  if (!text.startsWith('/start') && text !== '/stop' && text !== '/notify') return;

  const t = botTexts(pickLang(await deps.profileLang(from.id), from.language_code));
  const appButton = (label: string, path = '/') => appKeyboard(label, deps.siteUrl + path);

  const login = parseLogin(text);
  if (login) {
    const ok = await deps.confirmLogin(login, from);
    await deps.tg('sendMessage', { chat_id: msg.chat.id, text: ok ? t.loginOk : t.loginExpired, reply_markup: appButton(t.open) });
    return;
  }

  const join = parseJoin(text);
  if (join) {
    await deps.tg('sendMessage', { chat_id: msg.chat.id, text: t.join, reply_markup: appButton(t.joinButton, `/join/${join}`) });
    return;
  }

  if (text === '/stop' || text === '/notify') {
    const on = text === '/notify';
    await deps.setNotify(from.id, on);
    await deps.tg('sendMessage', { chat_id: msg.chat.id, text: on ? t.notifyOn : t.notifyOff });
    return;
  }

  // /start и /start с неизвестным параметром
  await deps.tg('sendMessage', { chat_id: msg.chat.id, text: t.start, reply_markup: appButton(t.open) });
}

/** POST ?setup=1: webhook (с my_chat_member), кнопка-меню и команды бота. */
export async function setupWebhook(deps: Pick<WebhookDeps, 'tg' | 'siteUrl'>, webhookUrl: string, secret: string) {
  const set = await deps.tg('setWebhook', { url: webhookUrl, secret_token: secret, allowed_updates: ALLOWED_UPDATES });
  const menu = await deps.tg('setChatMenuButton', {
    menu_button: { type: 'web_app', text: APP_NAME, web_app: { url: deps.siteUrl } },
  });
  const commands = await deps.tg('setMyCommands', { commands: botCommands('ru') });
  const commandsKy = await deps.tg('setMyCommands', { commands: botCommands('ky'), language_code: 'ky' });
  const info = (await deps.tg('getWebhookInfo', {})) as { result?: { url?: string; last_error_message?: string; allowed_updates?: string[] } };
  const me = (await deps.tg('getMe', {})) as { result?: { has_main_web_app?: boolean } };
  return {
    set,
    menu,
    commands,
    commandsKy,
    info: { url: info?.result?.url, error: info?.result?.last_error_message, allowed_updates: info?.result?.allowed_updates },
    has_main_web_app: me?.result?.has_main_web_app ?? null,
  };
}
