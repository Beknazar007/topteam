// Webhook Telegram-бота Kazyk · Хифз (@TopTeam07Bot).
//   /start                 — приветствие (AC-41) + кнопка Mini App
//   /start join_<КОД>      — приглашение по коду группы: кнопка Mini App сразу на /join/<КОД>
//   /start login_<nonce>   — подтверждение входа из браузера (механика входа прежняя)
//   /stop, /notify         — выкл/вкл напоминания (profiles.notify, AC-41)
// Язык ответа — profiles.lang по tg_id, для нового пользователя — язык Telegram-клиента, иначе ru (AC-37).
// Служебно: POST ?setup=1 — зарегистрировать webhook, кнопку-меню и команды бота.
import { admin, env, json, tg } from '../_shared/util.ts';
import { APP_NAME, appKeyboard, botCommands, botTexts, parseJoin, parseLogin, pickLang } from '../_shared/bot-texts.ts';

type TgUser = { id: number; first_name?: string; last_name?: string; username?: string; is_bot?: boolean; language_code?: string };

const appButton = (text: string, path = '/') => appKeyboard(text, env('SITE_URL') + path);

Deno.serve(async (req) => {
  if (req.headers.get('x-telegram-bot-api-secret-token') !== env('TELEGRAM_WEBHOOK_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }

  if (new URL(req.url).searchParams.get('setup') === '1') {
    const set = await tg('setWebhook', {
      url: `${env('SUPABASE_URL')}/functions/v1/tg-webhook`,
      secret_token: env('TELEGRAM_WEBHOOK_SECRET'),
      allowed_updates: ['message'],
    });
    const menu = await tg('setChatMenuButton', {
      menu_button: { type: 'web_app', text: APP_NAME, web_app: { url: env('SITE_URL') } },
    });
    const commands = await tg('setMyCommands', { commands: botCommands('ru') });
    const commandsKy = await tg('setMyCommands', { commands: botCommands('ky'), language_code: 'ky' });
    const info = await tg('getWebhookInfo', {});
    const me = await tg('getMe', {});
    return json({
      set, menu, commands, commandsKy,
      info: { url: info.result?.url, error: info.result?.last_error_message },
      has_main_web_app: me.result?.has_main_web_app ?? null,
    });
  }

  const update = await req.json().catch(() => null);
  const msg = update?.message;
  const from: TgUser | undefined = msg?.from;
  const text: string = msg?.text ?? '';
  // Только личные сообщения от людей
  if (!msg || !from || from.is_bot || msg.chat?.type !== 'private') return json({ ok: true });
  // Не команда бота — не отвечаем и не ходим в базу
  if (!text.startsWith('/start') && text !== '/stop' && text !== '/notify') return json({ ok: true });

  const db = admin();
  const { data: prof } = await db.from('profiles').select('lang').eq('tg_id', from.id).maybeSingle();
  const t = botTexts(pickLang(prof?.lang, from.language_code));

  const login = parseLogin(text);
  if (login) {
    const { data } = await db
      .from('login_requests')
      .update({
        confirmed: true,
        tg_user: { id: from.id, first_name: from.first_name, last_name: from.last_name, username: from.username },
      })
      .eq('nonce', login)
      .eq('confirmed', false)
      .gt('expires_at', new Date().toISOString())
      .select('nonce');

    await tg('sendMessage', {
      chat_id: msg.chat.id,
      text: data?.length ? t.loginOk : t.loginExpired,
      reply_markup: appButton(t.open),
    });
    return json({ ok: true });
  }

  const join = parseJoin(text);
  if (join) {
    await tg('sendMessage', {
      chat_id: msg.chat.id,
      text: t.join,
      reply_markup: appButton(t.joinButton, `/join/${join}`),
    });
    return json({ ok: true });
  }

  if (text === '/stop' || text === '/notify') {
    const on = text === '/notify';
    await db.from('profiles').update({ notify: on }).eq('tg_id', from.id);
    await tg('sendMessage', { chat_id: msg.chat.id, text: on ? t.notifyOn : t.notifyOff });
    return json({ ok: true });
  }

  // /start и /start с неизвестным параметром
  await tg('sendMessage', { chat_id: msg.chat.id, text: t.start, reply_markup: appButton(t.open) });
  return json({ ok: true });
});
