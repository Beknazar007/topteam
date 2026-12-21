// Дочитывание прошлых недель (progress-catchup): выбор недели, ссылка ?week, «Отмена», «Осталось», «Дочитать».
import { catchUpHref, debts, swipeSpot, defaultPastPart, firstMissedPart, lateCount, remain, resolveWeekParam, stepWeek } from './catchup';

describe('stepWeek (AC-8)', () => {
  // Недели ученика: без 29.11 (страницы не было) — она пропускается сама
  const weeks = ['2026-12-13', '2026-12-06', '2026-11-22'];
  const cur = '2026-12-20';
  it('с текущей: ‹ — последняя прошлая, › — нет', () => {
    expect(stepWeek(weeks, cur, null, -1)).toBe('2026-12-13');
    expect(stepWeek(weeks, cur, null, 1)).toBeUndefined();
    expect(stepWeek(weeks, cur, cur, -1)).toBe('2026-12-13');
  });
  it('по неделям ученика, пропуская недели без страницы', () => {
    expect(stepWeek(weeks, cur, '2026-12-06', -1)).toBe('2026-11-22');
    expect(stepWeek(weeks, cur, '2026-11-22', 1)).toBe('2026-12-06');
    expect(stepWeek(weeks, cur, '2026-12-13', 1)).toBeNull(); // «Эта неделя»
  });
  it('самая ранняя — ‹ неактивна; прошлых недель нет — ‹ неактивна сразу', () => {
    expect(stepWeek(weeks, cur, '2026-11-22', -1)).toBeUndefined();
    expect(stepWeek([], cur, null, -1)).toBeUndefined();
  });
});

describe('resolveWeekParam (AC-8)', () => {
  const weeks = ['2026-12-13', '2026-12-06'];
  const cur = '2026-12-20';
  it('валидная неделя ученика и часть', () => {
    expect(resolveWeekParam('?week=2026-12-13&part=B', weeks, cur)).toEqual({ week: '2026-12-13', part: 'B', invalid: false });
  });
  it('без параметра и с текущей неделей — текущая, не ошибка', () => {
    expect(resolveWeekParam('', weeks, cur)).toEqual({ week: null, part: null, invalid: false });
    expect(resolveWeekParam('?week=2026-12-20&part=A', weeks, cur)).toEqual({ week: null, part: 'A', invalid: false });
  });
  it('не неделя ученика, будущая, не воскресенье и мусор — invalid', () => {
    for (const s of ['?week=2026-11-29', '?week=2026-12-27', '?week=2026-12-14', '?week=abc', '?week=2026-13-40'])
      expect(resolveWeekParam(s, weeks, cur).invalid).toBe(true);
  });
  it('список недель ещё не загружен — неделю проверит сервер; кривая часть игнорируется', () => {
    expect(resolveWeekParam('?week=2026-11-29&part=C', undefined, undefined)).toEqual({ week: '2026-11-29', part: null, invalid: false });
  });
});

describe('lateCount, remain, firstMissedPart (AC-6, AC-9, AC-11, AC-17)', () => {
  it('lateCount: «Отмена» в прошлой неделе — только прочтения после урока (с очередью в count)', () => {
    expect(lateCount(30, 30)).toBe(0); // 30 вовремя — отменять нечего
    expect(lateCount(32, 30)).toBe(2); // 2 после урока (в том числе ещё в очереди)
    expect(lateCount(28, 30)).toBe(0); // отмены в очереди не уводят ниже нуля
  });
  it('remain: «Осталось k» или «✓ Готово»', () => {
    expect(remain(22, 30)).toEqual({ done: false, k: 8 });
    expect(remain(31, 30)).toEqual({ done: true, k: 0 });
  });
  it('firstMissedPart и часть по умолчанию', () => {
    expect(firstMissedPart({ A: { status: 'on_time' }, B: { status: 'missed' } })).toBe('B');
    expect(firstMissedPart({ A: { status: 'missed' }, B: { status: 'missed' } })).toBe('A');
    expect(firstMissedPart({ A: { status: 'late' }, B: { status: 'running' } })).toBeNull();
    expect(firstMissedPart({ A: {}, B: { status: null } })).toBeNull();
    expect(defaultPastPart({ A: { count: 30 }, B: { count: 12 } }, 30)).toBe('B');
    expect(defaultPastPart({ A: { count: 30 }, B: { count: 30 } }, 30)).toBe('A');
    expect(catchUpHref('2026-12-13', 'A')).toBe('/?week=2026-12-13&part=A');
  });
});

describe('debts — строка «⏱ Долг» на «Чтении» (решение 2026-12-22)', () => {
  const rw = {
    current: '2026-12-20',
    weeks: [
      { week_start: '2026-12-13', page_a: 62, page_b: 63, reps: 30, count_a: 22, count_b: 30 },
      { week_start: '2026-12-06', page_a: 59, page_b: 60, reps: 30, count_a: 4, count_b: 0 },
      { week_start: '2026-11-29', page_a: 57, page_b: 58, reps: 30, count_a: 30, count_b: 31 },
    ],
  };
  it('недочитанные части — от самой старой недели к новой, A раньше B', () => {
    expect(debts(rw).map((d) => `${d.week_start}:${d.part}:${d.page}:${d.count}/${d.reps}`)).toEqual([
      '2026-12-06:A:59:4/30',
      '2026-12-06:B:60:0/30',
      '2026-12-13:A:62:22/30',
    ]);
  });
  it('всё дочитано, нет ответа или старый ответ без чисел — долгов нет', () => {
    expect(debts({ current: '2026-12-20', weeks: [rw.weeks[2]] })).toEqual([]);
    expect(debts(undefined)).toEqual([]);
    expect(debts({ current: '2026-12-20', weeks: [{ week_start: '2026-12-13', page_a: 62, page_b: 63, reps: 30 }] })).toEqual([]);
  });
  it('часть без страницы пропускается', () => {
    expect(debts({ current: '2026-12-20', weeks: [{ week_start: '2026-12-13', page_a: 62, page_b: null, reps: 30, count_a: 30, count_b: 0 }] })).toEqual([]);
  });
});

describe('swipeSpot — свайп по листу «Чтения» (решение 2026-12-22)', () => {
  const rw = {
    current: '2026-12-20',
    weeks: [
      { week_start: '2026-12-13', page_a: 62, page_b: 63, reps: 30 },
      { week_start: '2026-11-29', page_a: 58, page_b: 59, reps: 30 },
    ],
  };
  const cur = { page_a: 64, page_b: 65 };
  it('вправо — следующая страница ученика, влево — предыдущая; через границу недель', () => {
    expect(swipeSpot(rw, cur, { week: null, part: 'A' }, 1)).toEqual({ week: null, part: 'B' });
    expect(swipeSpot(rw, cur, { week: null, part: 'A' }, -1)).toEqual({ week: '2026-12-13', part: 'B' });
    expect(swipeSpot(rw, cur, { week: '2026-12-13', part: 'B' }, 1)).toEqual({ week: null, part: 'A' });
    expect(swipeSpot(rw, cur, { week: '2026-12-13', part: 'A' }, -1)).toEqual({ week: '2026-11-29', part: 'B' });
  });
  it('края ленты и неизвестное место — null; без списка недель — только A ↔ B текущей', () => {
    expect(swipeSpot(rw, cur, { week: null, part: 'B' }, 1)).toBeNull();
    expect(swipeSpot(rw, cur, { week: '2026-11-29', part: 'A' }, -1)).toBeNull();
    expect(swipeSpot(rw, cur, { week: '2026-12-06', part: 'A' }, 1)).toBeNull();
    expect(swipeSpot(undefined, cur, { week: null, part: 'B' }, -1)).toEqual({ week: null, part: 'A' });
    expect(swipeSpot(undefined, cur, { week: null, part: 'A' }, -1)).toBeNull();
  });
});
