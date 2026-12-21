import { MAX_TRIES, OfflineQueue, type QueueOp, type Sender } from './offline-queue';
import { applyPending, rollWeek, type StudentWeek } from './api/reading';
import { partBounds } from './hifz-week';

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

  it('prune по виду данных: неделя убирает только страницы, фрагмент — только свои повторения (этап 4)', async () => {
    const send: Sender = async (ops) => ({ results: ops.map((o) => ({ id: o.id, status: 'ok' })) });
    const q = new OfflineQueue('k', send, { now: () => 5000 });
    q.enqueue(op(1));
    q.enqueue(op(2, { kind: 'goal', goal: 'g1', week: undefined, part: undefined }));
    q.enqueue(op(3, { kind: 'goal', goal: 'g2', week: undefined, part: undefined }));
    await q.flush();
    q.prune(6000, (o) => o.kind === 'page');
    expect(q.snapshot().map((o) => o.goal)).toEqual(['g1', 'g2']);
    q.prune(6000, (o) => o.kind === 'goal' && o.goal === 'g1');
    expect(q.snapshot().map((o) => o.goal)).toEqual(['g2']);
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

  it('status error (сбой БД на операции) — остаётся в очереди и повторяется; после MAX_TRIES — убирается', async () => {
    const onReject = vi.fn();
    let st = 'error';
    const send = vi.fn<Sender>(async (ops) => ({ results: ops.map((o) => ({ id: o.id, status: st })) }));
    const q = new OfflineQueue('k', send, { onReject });
    q.enqueue(op(1));
    await q.flush();
    expect(q.pendingCount()).toBe(1);
    expect(onReject).not.toHaveBeenCalled();
    st = 'ok';
    await vi.advanceTimersByTimeAsync(2_100);
    expect(send).toHaveBeenCalledTimes(2);
    expect(q.pendingCount()).toBe(0);

    st = 'error';
    const q2 = new OfflineQueue('k2', send, { onReject });
    q2.enqueue(op(2));
    for (let i = 0; i < MAX_TRIES; i++) {
      await q2.flush();
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(q2.snapshot()).toHaveLength(0);
    expect(onReject).toHaveBeenCalledWith('error', expect.objectContaining({ id: 'id-2' }));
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
    week_start: '2026-12-13', assigned: true, page_a: 64, page_b: 65, personal: false, group_page_a: 64, group_page_b: 65,
    reps: 30, lesson_sun: '18:00', lesson_thu: '21:00',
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

describe('rollWeek: урок прошёл, а сети нет (ревью этапа 1, №1, AC-25)', () => {
  const L = { sun: '18:00', thu: '21:00' };
  const old: StudentWeek = {
    week_start: '2026-12-13', assigned: true, page_a: 64, page_b: 65, personal: false, group_page_a: 64, group_page_b: 65,
    reps: 30, lesson_sun: '18:00', lesson_thu: '21:00',
    parts: {
      A: { ...partBounds('2026-12-13', 'A', L), count: 30, on_time: 30, before_today: 30, today: 0 },
      B: { ...partBounds('2026-12-13', 'B', L), count: 12, on_time: 12, before_today: 12, today: 0 },
    },
    days: [], verdicts: { a_passed: true, a_comment: null, b_passed: null, b_comment: null }, server_now: 0, _fetchedAt: 100,
  };
  const after = Date.parse('2026-12-20T18:30:00+06:00'); // Вс, через полчаса после урока

  it('до урока неделя не меняется', () => {
    expect(rollWeek(old, Date.parse('2026-12-20T17:59:00+06:00'))).toBe(old);
  });
  it('после воскресного урока: новая неделя, страницы +2, счётчики 0, границы частей от уроков', () => {
    const r = rollWeek(old, after);
    expect(r._local).toBe(true);
    expect(r.week_start).toBe('2026-12-20');
    expect([r.page_a, r.page_b]).toEqual([66, 67]);
    expect(r.parts.A.count + r.parts.B.count).toBe(0);
    expect(r.parts.A.from).toBe(Date.parse('2026-12-20T18:00:00+06:00'));
    expect(r.parts.A.to).toBe(Date.parse('2026-12-24T21:00:00+06:00'));
    expect(r.days.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
    expect(r.reps).toBe(30);
  });
  it('+1 из кеша старой недели после урока уходит в новую неделю и виден на экране', () => {
    const r = applyPending(rollWeek(old, after), [{ ...op(1, { week: '2026-12-20', part: 'A' }), at: after } as QueueOp], after);
    expect(r.parts.A.count).toBe(1);
    expect(r.parts.A.today).toBe(1);
  });
  it('group-page: «Не сдал» сдвиг не останавливает; пропуск недель — +2 за каждую; 604 → 1', () => {
    const failed = { ...old, verdicts: { ...old.verdicts, b_passed: false } };
    expect(rollWeek(failed, after).page_a).toBe(66);
    expect(rollWeek(failed, Date.parse('2026-12-27T19:00:00+06:00')).page_a).toBe(68);
    const end = { ...old, page_a: 603, page_b: 604, group_page_a: 603, group_page_b: 604 };
    expect([rollWeek(end, after).page_a, rollWeek(end, after).page_b]).toEqual([1, 2]);
  });
  it('group-page: своя страница — только на свою неделю, следующая — от страницы группы', () => {
    const own = { ...old, page_a: 300, page_b: 301, personal: true };
    const r = rollWeek(own, after);
    expect([r.page_a, r.page_b, r.personal, r.group_page_a]).toEqual([66, 67, false, 66]);
  });
  it('у группы нет страницы — не назначена, даже если была своя', () => {
    const r = rollWeek({ ...old, assigned: true, page_a: 300, page_b: 301, personal: true, group_page_a: null, group_page_b: null }, after);
    expect([r.assigned, r.page_a, r.page_b]).toEqual([false, null, null]);
    const none = rollWeek({ ...old, assigned: false, page_a: null, page_b: null, group_page_a: null, group_page_b: null }, after);
    expect([none.assigned, none.page_a]).toEqual([false, null]);
  });
  it('кеш до group-page (без group_page_a) — от своей страницы +2', () => {
    const legacy: StudentWeek = { ...old };
    delete legacy.group_page_a;
    delete legacy.group_page_b;
    expect(rollWeek(legacy, after).page_a).toBe(66);
  });
});

describe('progress-catchup: очередь на нескольких неделях (AC-14)', () => {
  const now = Date.parse('2026-12-22T12:00:00+06:00');
  const part = (count: number) => ({ from: 0, to: 0, count, on_time: count, before_today: count, today: 0 });
  const wk = (week: string, a: number, b: number): StudentWeek => ({
    week_start: week, assigned: true, page_a: 64, page_b: 65, reps: 30, lesson_sun: '18:00', lesson_thu: '21:00',
    parts: { A: part(a), B: part(b) }, days: [],
    verdicts: { a_passed: null, a_comment: null, b_passed: null, b_comment: null },
    server_now: now, _fetchedAt: 100, past: true,
  });
  const queue = [
    ...[1, 2, 3].map((n) => ({ ...op(n, { week: '2026-12-13', part: 'A' }), at: now + n }) as QueueOp),
    ...[4, 5].map((n) => ({ ...op(n, { week: '2026-12-20', part: 'B' }), at: now + n }) as QueueOp),
  ];

  it('очередь 13.12 A ×3 и 20.12 B ×2: экран 13.12 — A +3, экран 20.12 — B +2; чужие нажатия не учитываются', () => {
    const w13 = applyPending(wk('2026-12-13', 22, 30), queue, now);
    const w20 = applyPending(wk('2026-12-20', 10, 4), queue, now);
    expect([w13.parts.A.count, w13.parts.B.count]).toEqual([25, 30]);
    expect([w20.parts.A.count, w20.parts.B.count]).toEqual([10, 6]);
  });

  it('pendingCount считает нажатия всех недель; prune по неделе не трогает другую', async () => {
    let t = 5000;
    const send: Sender = async (ops) => ({ results: ops.map((o) => ({ id: o.id, status: 'ok' })) });
    const q = new OfflineQueue('k2', send, { now: () => t });
    queue.forEach((o) => q.enqueue(o));
    expect(q.pendingCount()).toBe(5);
    await q.flush();
    expect(q.pendingCount()).toBe(0);
    t = 6000;
    q.prune(5500, (o) => o.kind === 'page' && o.week === '2026-12-13');
    expect(q.snapshot().map((o) => o.week)).toEqual(['2026-12-20', '2026-12-20']);
    // Экран 20.12, загруженный до ответа сервера, по-прежнему видит свои 2 нажатия: счётчик не падает
    expect(applyPending({ ...wk('2026-12-20', 10, 4), _fetchedAt: 4000 }, q.snapshot(), now).parts.B.count).toBe(6);
  });

  it('pruneAcked убирает только доставленные раньше порога; недоставленные остаются', async () => {
    let t = 1000;
    const send: Sender = async (ops) => ({ results: ops.map((o) => ({ id: o.id, status: 'ok' })) });
    const q = new OfflineQueue('k3', send, { now: () => t });
    q.enqueue(op(1));
    await q.flush();
    t = 9000;
    q.enqueue(op(2));
    await q.flush();
    q.enqueue(op(3));
    q.pruneAcked(5000);
    expect(q.snapshot().map((o) => o.id)).toEqual(['id-2', 'id-3']);
    expect(JSON.parse(localStorage.getItem('k3')!).map((o: QueueOp) => o.id)).toEqual(['id-2', 'id-3']);
  });
});
