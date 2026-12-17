// Отправка отчётов в группы (supabase/functions/_shared/chat-sender.ts) с подменённым Bot API и базой:
// части HTML, миграция чата, 403, 429, повтор при сбое сети без дублей (CR-15, CR-17, CR-18, CR-20).
import { sendChatReports, type SenderDeps, type TgResponse } from '../../../../supabase/functions/_shared/chat-sender.ts';
import { renderChatReport, type DailyPayload } from '../../../../supabase/functions/_shared/chat-report-texts.ts';

type Call = [string, Record<string, unknown>];
const small: DailyPayload = {
  kind: 'daily',
  date: '2026-03-03',
  dow: 2,
  total: 2,
  done: [{ name: 'Адилет' }],
  missed: [{ name: 'Азамат', tg_id: 111 }],
};
// Отчёт на 2 части: 100 длинных упоминаний не влезают в одно сообщение
const big: DailyPayload = {
  ...small,
  total: 100,
  done: [],
  missed: Array.from({ length: 100 }, (_, i) => ({ name: `Шакирт ${i} ${'Ы'.repeat(10)}`, tg_id: 1000 + i })),
};

function fake(replies: (TgResponse | Error)[], rows = [{ id: 7, chat_id: -100, kind: 'daily', payload: small }]) {
  const tg: Call[] = [];
  const rpc: Call[] = [];
  const sleeps: number[] = [];
  let k = 0;
  const deps: SenderDeps = {
    rpc: async (fn, args) => {
      rpc.push([fn, args]);
      return { data: fn === 'claim_chat_reports' ? rows : null, error: null };
    },
    tg: async (m, p) => {
      tg.push([m, p]);
      const r = replies[k++] ?? { ok: true, result: { message_id: 900 + k } };
      if (r instanceof Error) throw r;
      return r;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  };
  const results = () => rpc.filter((c) => c[0] === 'chat_report_result').map((c) => c[1]);
  return { deps, tg, rpc, sleeps, results };
}

describe('chat-sender', () => {
  it('2 части → 2 sendMessage с parse_mode HTML, пауза между ними, итог ok', async () => {
    expect(renderChatReport(big).length).toBe(2);
    const f = fake([], [{ id: 7, chat_id: -100, kind: 'daily', payload: big }]);
    const out = await sendChatReports(f.deps);
    expect(out).toEqual({ chat_sent: 1, chat_failed: 0 });
    expect(f.rpc[0]).toEqual(['claim_chat_reports', { p_limit: 5 }]);
    expect(f.tg.length).toBe(2);
    for (const [m, p] of f.tg) {
      expect(m).toBe('sendMessage');
      expect(p).toMatchObject({ chat_id: -100, parse_mode: 'HTML', disable_web_page_preview: true });
      expect(p).not.toHaveProperty('reply_markup');
    }
    expect(f.sleeps).toEqual([1000]);
    expect(f.results()).toEqual([{ p_id: 7, p_ok: true, p_message_ids: [901, 902], p_error: null, p_blocked: false, p_retry: false }]);
  });

  it('CR-18: 400 migrate_to_chat_id → chat_migrate и повтор на новый id', async () => {
    const f = fake([{ ok: false, error_code: 400, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -100777 } }]);
    await sendChatReports(f.deps);
    expect(f.rpc.find((c) => c[0] === 'chat_migrate')).toEqual(['chat_migrate', { p_old: -100, p_new: -100777 }]);
    expect(f.tg.map((c) => c[1].chat_id)).toEqual([-100, -100777]);
    expect(f.results()[0]).toMatchObject({ p_ok: true });
  });

  it('CR-17: 403 → blocked, без повтора', async () => {
    const f = fake([{ ok: false, error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' }]);
    const out = await sendChatReports(f.deps);
    expect(out).toEqual({ chat_sent: 0, chat_failed: 1 });
    expect(f.results()).toEqual([
      { p_id: 7, p_ok: false, p_message_ids: null, p_error: 'Forbidden: bot was kicked from the supergroup chat', p_blocked: true, p_retry: false },
    ]);
  });

  it('CR-17: 400 «not enough rights» → blocked', async () => {
    const f = fake([{ ok: false, error_code: 400, description: 'Bad Request: not enough rights to send text messages to the chat' }]);
    await sendChatReports(f.deps);
    expect(f.results()[0]).toMatchObject({ p_blocked: true, p_retry: false });
  });

  it('прочая 400 — failed без блокировки и без повтора', async () => {
    const f = fake([{ ok: false, error_code: 400, description: "Bad Request: can't parse entities" }]);
    await sendChatReports(f.deps);
    expect(f.results()[0]).toMatchObject({ p_ok: false, p_blocked: false, p_retry: false });
  });

  it('429 → ждём retry_after и один повтор', async () => {
    const f = fake([{ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 3 } }]);
    await sendChatReports(f.deps);
    expect(f.sleeps).toEqual([3000]);
    expect(f.tg.length).toBe(2);
    expect(f.results()[0]).toMatchObject({ p_ok: true });
  });

  it('429 с долгим ожиданием — без ожидания, retry позже', async () => {
    const f = fake([{ ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 30 } }]);
    await sendChatReports(f.deps);
    expect(f.sleeps).toEqual([]);
    expect(f.results()[0]).toMatchObject({ p_ok: false, p_retry: true, p_blocked: false });
  });

  it('CR-15: сеть до первой части → retry; после первой доставленной части → без retry', async () => {
    let f = fake([new Error('connection reset')]);
    await sendChatReports(f.deps);
    expect(f.results()[0]).toMatchObject({ p_ok: false, p_retry: true, p_message_ids: null });
    f = fake([{ ok: true, result: { message_id: 1 } }, new Error('connection reset')], [{ id: 8, chat_id: -100, kind: 'daily', payload: big }]);
    await sendChatReports(f.deps);
    expect(f.results()[0]).toMatchObject({ p_id: 8, p_ok: false, p_retry: false, p_message_ids: [1] });
    f = fake([{ ok: false, error_code: 502, description: 'Bad Gateway' }]);
    await sendChatReports(f.deps);
    expect(f.results()[0]).toMatchObject({ p_retry: true });
  });

  it('claim с ошибкой — ничего не отправляем', async () => {
    const tg: Call[] = [];
    const out = await sendChatReports({
      rpc: async () => ({ data: null, error: { message: 'down' } }),
      tg: async (m, p) => (tg.push([m, p]), { ok: true }),
      sleep: async () => {},
    });
    expect(out).toEqual({ chat_sent: 0, chat_failed: 0, error: 'down' });
    expect(tg).toEqual([]);
  });
});
