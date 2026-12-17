// Webhook Telegram-бота Kazyk · Хифз (@TopTeam07Bot). Тонкий адаптер: проверка секрета, Bot API и база.
// Сценарии (личный чат, привязка группы, my_chat_member, миграция чата) — в _shared/webhook-core.ts.
// Язык ответа в личном чате — profiles.lang по tg_id, для нового пользователя — язык Telegram-клиента, иначе ru (AC-37).
// Служебно: POST ?setup=1 — зарегистрировать webhook (allowed_updates: message, my_chat_member), кнопку-меню и команды.
import { admin, env, json, tg } from '../_shared/util.ts';
import { handleUpdate, setupWebhook, type TgUser, type WebhookDeps } from '../_shared/webhook-core.ts';

Deno.serve(async (req) => {
  if (req.headers.get('x-telegram-bot-api-secret-token') !== env('TELEGRAM_WEBHOOK_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }

  const siteUrl = env('SITE_URL');
  if (new URL(req.url).searchParams.get('setup') === '1') {
    return json(await setupWebhook({ tg, siteUrl }, `${env('SUPABASE_URL')}/functions/v1/tg-webhook`, env('TELEGRAM_WEBHOOK_SECRET')));
  }

  // Клиент базы создаётся без сетевых запросов; в базу ходят только сценарии, которым это нужно (CR-24)
  const db = admin();
  const deps: WebhookDeps = {
    botUsername: Deno.env.get('TELEGRAM_BOT_USERNAME') || 'TopTeam07Bot',
    siteUrl,
    tg,
    rpc: async (fn, args) => {
      const { data, error } = await db.rpc(fn, args);
      return { data, error: error ? { message: error.message } : null };
    },
    profileLang: async (tgId) => {
      const { data } = await db.from('profiles').select('lang').eq('tg_id', tgId).maybeSingle();
      return (data?.lang as string | undefined) ?? null;
    },
    confirmLogin: async (nonce: string, from: TgUser) => {
      const { data } = await db
        .from('login_requests')
        .update({
          confirmed: true,
          tg_user: { id: from.id, first_name: from.first_name, last_name: from.last_name, username: from.username },
        })
        .eq('nonce', nonce)
        .eq('confirmed', false)
        .gt('expires_at', new Date().toISOString())
        .select('nonce');
      return Boolean(data?.length);
    },
    setNotify: async (tgId, on) => {
      await db.from('profiles').update({ notify: on }).eq('tg_id', tgId);
    },
    log: (...a) => console.log(...a),
  };

  const update = await req.json().catch(() => null);
  try {
    await handleUpdate(update, deps);
  } catch (e) {
    // Telegram повторяет update при не-200 — сбой одного сообщения не должен зацикливать доставку
    console.log('handleUpdate:', String(e));
  }
  return json({ ok: true });
});
