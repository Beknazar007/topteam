import { defaultDue, goalLabel, groupGoals, inGoal, openGoalsCount, plural, validateGoal, type GoalStatus } from './goals';

// Те же примеры, что в supabase/tests/db.test.mjs (этап 4). Аль-Мульк (67) — 30 аятов. 2026-12-13 — воскресенье.
const ayahs = (s: number) => ({ 67: 30, 108: 3, 2: 286 })[s];
const today = '2026-12-15';
const ok = { surah: 67, from: 10, to: 20, due: '2026-12-17', reps: null };

describe('validateGoal (AC-51)', () => {
  it('Аль-Мульк 10–20 — можно', () => expect(validateGoal(ok, ayahs, today)).toBeNull());
  it('10–31 → «В суре … 30 аятов» (invalid_ayah, n = 30)', () => expect(validateGoal({ ...ok, to: 31 }, ayahs, today)).toEqual({ code: 'invalid_ayah', n: 30 }));
  it('20–10 → invalid_range', () => expect(validateGoal({ ...ok, from: 20, to: 10 }, ayahs, today)).toEqual({ code: 'invalid_range' }));
  it('«с» = 0 и пустые аяты → invalid_ayah', () => {
    expect(validateGoal({ ...ok, from: 0 }, ayahs, today)?.code).toBe('invalid_ayah');
    expect(validateGoal({ ...ok, to: null }, ayahs, today)?.code).toBe('invalid_ayah');
  });
  it('сура не выбрана → invalid_surah', () => expect(validateGoal({ ...ok, surah: null }, ayahs, today)).toEqual({ code: 'invalid_surah' }));
  it('срок: вчера и +61 — нельзя; сегодня и +60 — можно', () => {
    expect(validateGoal({ ...ok, due: '2026-12-14' }, ayahs, today)).toEqual({ code: 'invalid_due' });
    expect(validateGoal({ ...ok, due: '2027-02-14' }, ayahs, today)).toEqual({ code: 'invalid_due' });
    expect(validateGoal({ ...ok, due: today }, ayahs, today)).toBeNull();
    expect(validateGoal({ ...ok, due: '2027-02-13' }, ayahs, today)).toBeNull();
  });
  it('при правке прошедший прежний срок можно оставить', () => expect(validateGoal({ ...ok, due: '2026-12-10' }, ayahs, today, '2026-12-10')).toBeNull());
  it('повторений 1–200 или пусто', () => {
    expect(validateGoal({ ...ok, reps: 0 }, ayahs, today)).toEqual({ code: 'invalid_reps' });
    expect(validateGoal({ ...ok, reps: 201 }, ayahs, today)).toEqual({ code: 'invalid_reps' });
    expect(validateGoal({ ...ok, reps: 200 }, ayahs, today)).toBeNull();
  });
});

describe('defaultDue — ближайший урок (AC-50)', () => {
  const L = { sun: '18:00', thu: '21:00' };
  it('до урока в четверг — четверг, после — воскресенье', () => {
    expect(defaultDue(L, Date.parse('2026-12-14T10:00:00+06:00'))).toBe('2026-12-17');
    expect(defaultDue(L, Date.parse('2026-12-17T20:59:00+06:00'))).toBe('2026-12-17');
    expect(defaultDue(L, Date.parse('2026-12-17T21:00:00+06:00'))).toBe('2026-12-20');
    expect(defaultDue(L, Date.parse('2026-12-20T17:00:00+06:00'))).toBe('2026-12-20');
    expect(defaultDue(L, Date.parse('2026-12-20T18:00:00+06:00'))).toBe('2026-12-24');
  });
});

describe('группы и помощники', () => {
  const g = (id: string, status: GoalStatus, due: string, verdict_at: string | null = null) => ({ id, status, due_date: due, verdict_at });
  it('«В работе» (и «Не сдал») и «К сдаче» — по сроку, «Сданные» — новые сверху (AC-49)', () => {
    const r = groupGoals([
      g('a', 'active', '2026-12-20'), g('b', 'failed', '2026-12-17'), g('c', 'ready', '2026-12-18'),
      g('d', 'passed', '2026-12-10', '2026-12-10T10:00:00Z'), g('e', 'passed', '2026-12-01', '2026-12-12T10:00:00Z'),
    ]);
    expect(r.work.map((x) => x.id)).toEqual(['b', 'a']);
    expect(r.ready.map((x) => x.id)).toEqual(['c']);
    expect(r.passed.map((x) => x.id)).toEqual(['e', 'd']);
  });
  it('открытые — без сданных (AC-52)', () => expect(openGoalsCount([g('a', 'active', ''), g('b', 'ready', ''), g('c', 'failed', ''), g('d', 'passed', '')])).toBe(3));
  it('inGoal: слово и номер аята внутри фрагмента', () => {
    const fr = { surah: 67, ayah_from: 10, ayah_to: 20 };
    expect(inGoal('67:10:1', fr)).toBe(true);
    expect(inGoal('67:20:0', fr)).toBe(true);
    expect(inGoal('67:21:1', fr)).toBe(false);
    expect(inGoal('68:10:1', fr)).toBe(false);
  });
  it('goalLabel и склонение', () => {
    expect(goalLabel({ surah_name: 'Аль-Мульк', ayah_from: 1, ayah_to: 15 })).toBe('Аль-Мульк 1–15');
    const f = ['аят', 'аята', 'аятов'] as const;
    expect([1, 3, 5, 11, 21, 30, 286].map((n) => plural(n, f))).toEqual(['аят', 'аята', 'аятов', 'аятов', 'аят', 'аятов', 'аятов']);
  });
});
