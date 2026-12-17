import { OfflineQueue, type QueueOp, type Sender } from './offline-queue';
import { applyPending, type StudentWeek } from './api/reading';

const op = (n: number, o: Partial<QueueOp> = {}): Omit<QueueOp, 'ackedAt'> => ({
  id: `id-${n}`,
  op: 'add',
  kind: 'page',
  week: '2026-12-13',
  part: 'A',
  at: 1000 + n,
  ...o,
});
const isA = (o: QueueOp) => o.part === 'A';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('офлайн-очередь (AC-23, AC-25)', () => {
  it('порядок сохраняется, повтор id не добавляется, данные — на устройстве', () => {
    const q = new OfflineQueue('kz.queue.u', vi.fn());
    q.enqueue(op(1));
    q.enqueue(op(2));
    q.enqueue(op(1));
    expect(q.snapshot().map((o) => o.id)).toEqual(['id-1', 'id-2']);
    expect(new OfflineQueue('kz.queue.u', vi.fn()).pendingCount()).toBe(2);
  });

  it('pendingDelta: +1 за add, −1 за undo; принятые после загрузки недели — ещё считаются', async () => {
    let now = 5000;
    const send: Sender = async (ops) => ({ results: ops.map((o) => ({ id: o.id, status: 'ok' })) });
    const q = new OfflineQueue('k', send, { now: () => now });
    q.enqueue(op(1));
    q.enqueue(op(2));
    q.enqueue(op(3, { op: 'undo' }));
    q.enqueue(op(4, { part: 'B' }));
    expect(q.pendingDelta(isA)).toBe(1);
    await q.flush();
    expect(q.pendingCount()).toBe(0);
    expect(q.pendingDelta(isA, 4000)).toBe(1); // неделя загружена до ответа — поправка ещё нужна
    expect(q.pendingDelta(isA, 6000)).toBe(0); // неделя загружена после — уже в данных сервера
    now = 7000;
    q.prune(6000);
    expect(q.snapshot()).toHaveLength(0);
  });

  it('нет сети — операции остаются и уходят повтором, без дублей', async () => {
    let fail = true;
    const send = vi.fn<Sender>(async (ops) => {
      if (fail) throw new TypeError('Failed to fetch');
      return { results: ops.map((o) => ({ id: o.id, status: 'ok' })) };
    });
    const q = new OfflineQueue('k', send);
    q.enqueue(op(1));
    await q.flush();
    expect(q.pendingCount()).toBe(1);
    fail = false;
    await vi.advanceTimersByTimeAsync(2_100); // бэкофф 2 с
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].map((o) => o.id)).toEqual(['id-1']);
    expect(q.pendingCount()).toBe(0);
  });

  it('invalid_time — операция убирается и сообщается; dup считается доставленной', async () => {
    const onReject = vi.fn();
    const send: Sender = async () => ({ results: [{ id: 'id-1', status: 'invalid_time' }, { id: 'id-2', status: 'dup' }] });
    const q = new OfflineQueue('k', send, { onReject });
    q.enqueue(op(1));
    q.enqueue(op(2));
    await q.flush();
    expect(onReject).toHaveBeenCalledWith('invalid_time', expect.objectContaining({ id: 'id-1' }));
    expect(q.snapshot().map((o) => o.id)).toEqual(['id-2']);
    expect(q.pendingCount()).toBe(0);
  });

  it('forbidden на весь пакет (не ученик) — операции убираются, повтора нет', async () => {
    const onReject = vi.fn();
    const send = vi.fn<Sender>(async () => {
      throw { message: 'forbidden' };
    });
    const q = new OfflineQueue('k', send, { onReject });
    q.enqueue(op(1));
    await q.flush();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(q.snapshot()).toHaveLength(0);
    expect(onReject).toHaveBeenCalledWith('forbidden', expect.anything());
  });

  it('без сети отправка не начинается', async () => {
    const send = vi.fn<Sender>();
    const q = new OfflineQueue('k', send, { isOnline: () => false });
    q.enqueue(op(1));
    await q.flush();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('applyPending: счётчик = сервер + очередь', () => {
  const now = Date.parse('2026-12-14T12:00:00+06:00');
  const part = { from: 0, to: 0, count: 5, on_time: 5, before_today: 3, today: 2 };
  const w: StudentWeek = {
    week_start: '2026-12-13', assigned: true, page_a: 64, page_b: 65, reps: 30, lesson_sun: '18:00', lesson_thu: '21:00',
    parts: { A: { ...part }, B: { ...part, count: 0, today: 0, before_today: 0 } },
    days: [{ date: '2026-12-14', a: 2, b: 0, any: 2 }],
    verdicts: { a_passed: null, a_comment: null, b_passed: null, b_comment: null },
    server_now: now, _fetchedAt: 100,
  };
  it('нажатие сегодня увеличивает часть, сегодня и день; чужая неделя не влияет', () => {
    const r = applyPending(w, [
      { ...op(1), at: now } as QueueOp,
      { ...op(2), at: now, week: '2026-12-06' } as QueueOp,
      { ...op(3), at: now, ackedAt: 50 } as QueueOp, // уже в данных сервера
    ], now);
    expect(r.parts.A.count).toBe(6);
    expect(r.parts.A.today).toBe(3);
    expect(r.days[0]).toEqual({ date: '2026-12-14', a: 3, b: 0, any: 3 });
    expect(w.parts.A.count).toBe(5); // исходные данные не меняются
  });
  it('отмена уменьшает, но не ниже нуля', () => {
    const r = applyPending(w, [{ ...op(1, { op: 'undo', part: 'B' }), at: now } as QueueOp], now);
    expect(r.parts.B.count).toBe(0);
  });
});
