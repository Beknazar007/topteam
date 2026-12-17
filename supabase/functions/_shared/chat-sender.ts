// Отправка отчётов в Telegram-группы (фича chat-report) без Deno: notify-send вызывает sendChatReports после
// личных уведомлений, vitest проверяет модуль с подменённым Bot API (apps/web/src/lib/chat-sender.test.ts).
//
// claim_chat_reports → renderChatReport (1–3 части HTML) → sendMessage по очереди → chat_report_result.
//   400 с migrate_to_chat_id — чат стал супергруппой: chat_migrate и один повтор на новый id (CR-18);
//   429 с retry_after ≤ 5 с — подождать и повторить один раз;
//   403 или 400 «нет доступа» — blocked: на карточке устаза предупреждение (CR-17);
//   сеть, 5xx, 429 до первой доставленной части — retry (claim вернёт строку снова, до 3 попыток);
//   после хотя бы одной доставленной части повтора нет — в чате не будет дубля (CR-15).
// Кнопок нет: web_app-кнопки в группах не работают.
import { renderChatReport, type ChatPayload } from './chat-report-texts.ts';

export type TgResponse = {
  ok: boolean;
  result?: { message_id?: number };
  error_code?: number;
  description?: string;
  parameters?: { migrate_to_chat_id?: number; retry_after?: number };
};

export interface SenderDeps {
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
  tg(method: string, payload: Record<string, unknown>): Promise<TgResponse>;
  sleep(ms: number): Promise<void>;
  log?(...args: unknown[]): void;
}

type Claimed = { id: number; chat_id: number; kind: string; payload: ChatPayload };

/** Ответ 400, означающий, что бот не может писать в чат (CR-17). */
export const BLOCKED_RE = /chat not found|not enough rights|have no rights|CHAT_WRITE_FORBIDDEN|kicked|deactivated|not a member/i;
/** Пауза между частями одного отчёта. */
export const PART_PAUSE_MS = 1000;
const MAX_RETRY_AFTER_S = 5;

const NETWORK = (e: unknown): TgResponse => ({ ok: false, description: `network: ${String(e)}` });

export async function sendChatReports(deps: SenderDeps, limit = 5): Promise<{ chat_sent: number; chat_failed: number; error?: string }> {
  const { data, error } = await deps.rpc('claim_chat_reports', { p_limit: limit });
  if (error) return { chat_sent: 0, chat_failed: 0, error: error.message };
  let sent = 0;
  let failed = 0;
  for (const row of (data ?? []) as Claimed[]) {
    if ((await sendOne(row, deps)) === 'sent') sent++;
    else failed++;
  }
  return { chat_sent: sent, chat_failed: failed };
}

async function sendOne(row: Claimed, deps: SenderDeps): Promise<'sent' | 'failed'> {
  let parts: string[];
  try {
    parts = renderChatReport(row.payload);
  } catch (e) {
    await result(deps, row.id, { ok: false, ids: [], error: `render: ${String(e)}`.slice(0, 300) });
    return 'failed';
  }
  let chatId = Number(row.chat_id);
  const ids: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) await deps.sleep(PART_PAUSE_MS);
    const send = () =>
      deps
        .tg('sendMessage', { chat_id: chatId, text: parts[i], parse_mode: 'HTML', disable_web_page_preview: true })
        .catch(NETWORK);
    let res = await send();
    const newId = res.parameters?.migrate_to_chat_id;
    if (!res.ok && res.error_code === 400 && newId) {
      const m = await deps.rpc('chat_migrate', { p_old: chatId, p_new: newId });
      if (m.error) deps.log?.('chat_migrate:', m.error.message);
      chatId = Number(newId);
      res = await send();
    }
    const wait = res.parameters?.retry_after;
    if (!res.ok && res.error_code === 429 && wait != null && wait <= MAX_RETRY_AFTER_S) {
      await deps.sleep(wait * 1000);
      res = await send();
    }
    if (res.ok) {
      if (res.result?.message_id != null) ids.push(res.result.message_id);
      continue;
    }
    const desc = String(res.description ?? 'error');
    const code = res.error_code;
    const blocked = code === 403 || (code === 400 && BLOCKED_RE.test(desc));
    const transient = code == null || code >= 500 || code === 429;
    await result(deps, row.id, { ok: false, ids, error: desc.slice(0, 300), blocked, retry: transient && ids.length === 0 });
    return 'failed';
  }
  await result(deps, row.id, { ok: true, ids });
  return 'sent';
}

async function result(deps: SenderDeps, id: number, r: { ok: boolean; ids: number[]; error?: string; blocked?: boolean; retry?: boolean }) {
  const { error } = await deps.rpc('chat_report_result', {
    p_id: id,
    p_ok: r.ok,
    p_message_ids: r.ids.length ? r.ids : null,
    p_error: r.error ?? null,
    p_blocked: r.blocked ?? false,
    p_retry: r.retry ?? false,
  });
  if (error) deps.log?.('chat_report_result:', error.message);
}
