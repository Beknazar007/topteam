// Рассылка уведомлений из очереди в Telegram. Вызывается pg_cron каждую минуту (заголовок x-cron-secret).
// Очередь наполняют hifz_reminders (утро, вечер, за 2 ч до урока) и RPC устаза (замечание, вердикт по фрагменту).
// Текст уже на языке получателя; кнопка «Открыть Kazyk · Хифз» — по profiles.lang (claim_notifications.lang).
// Затем — отчёты в Telegram-группы шакиртов (фича chat-report): их ставит hifz_chat_reports, отправляет sendChatReports.
import { admin, env, json, tg } from '../_shared/util.ts';
import { notificationPayload } from '../_shared/bot-texts.ts';
import { sendChatReports, type TgResponse } from '../_shared/chat-sender.ts';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return new Response('forbidden', { status: 403 });

  const db = admin();
  const { data, error } = await db.rpc('claim_notifications', { p_limit: 25 });
  if (error) return json({ error: error.message }, 500);

  const site = env('SITE_URL');
  let sent = 0;
  let failed = 0;
  for (const n of (data ?? []) as { id: number; tg_id: number; text: string; lang: string | null }[]) {
    // Без parse_mode: заметка устаза уходит простым текстом, экранировать нечего
    const res = await tg('sendMessage', notificationPayload(n, site)).catch((e) => ({ ok: false, description: String(e) }));
    if (res.ok) {
      sent++;
    } else {
      failed++;
      await db.from('notifications').update({ error: String(res.description ?? 'error').slice(0, 300) }).eq('id', n.id);
      // Пользователь заблокировал бота — больше не пишем
      if (res.error_code === 403) await db.from('profiles').update({ notify: false }).eq('tg_id', n.tg_id);
    }
    await sleep(40); // < 30 сообщений/сек
  }

  const chat = await sendChatReports({
    rpc: async (fn, args) => {
      const { data, error: e } = await db.rpc(fn, args);
      return { data, error: e ? { message: e.message } : null };
    },
    tg: (method, payload) => tg(method, payload) as Promise<TgResponse>,
    sleep,
    log: (...a) => console.log(...a),
  });
  return json({ sent, failed, ...chat });
});
