import { DICTS } from './i18n';
import { addDays, currentPart, dateKey, fmtLeft, nextPages, norm, pace, paceChip, partBounds, weekAt, weekdayTime } from './hifz-week';

// Те же примеры, что в supabase/tests/db.test.mjs (этап 1). 2026-12-13 — воскресенье; уроки Вс 18:00, Чт 21:00.
const L = { sun: '18:00', thu: '21:00' };
const at = (s: string) => Date.parse(s); // '2026-12-19T23:00:00+06:00'
const t = DICTS.ru.time;

describe('неделя по Бишкеку', () => {
  it('суббота 23:00 → неделя прошлого воскресенья', () => expect(weekAt(at('2026-12-19T23:00:00+06:00'), L)).toBe('2026-12-13'));
  it('воскресенье 17:59 → прошлая, 18:00 → новая', () => {
    expect(weekAt(at('2026-12-20T17:59:00+06:00'), L)).toBe('2026-12-13');
    expect(weekAt(at('2026-12-20T18:00:00+06:00'), L)).toBe('2026-12-20');
  });
  it('воскресенье до урока → прошлая', () => expect(weekAt(at('2026-12-13T10:00:00+06:00'), L)).toBe('2026-12-06'));
  it('часовой пояс телефона не важен: 23:30 UTC — уже следующий день в Бишкеке', () => expect(dateKey(at('2026-12-19T23:30:00Z'))).toBe('2026-12-20'));
  it('границы частей', () => {
    expect(partBounds('2026-12-13', 'A', L)).toEqual({ from: at('2026-12-13T18:00:00+06:00'), to: at('2026-12-17T21:00:00+06:00') });
    expect(partBounds('2026-12-13', 'B', L)).toEqual({ from: at('2026-12-17T21:00:00+06:00'), to: at('2026-12-20T18:00:00+06:00') });
  });
  it('текущая часть: Чт 20:59 — A, 21:00 — B', () => {
    expect(currentPart(at('2026-12-17T20:59:00+06:00'), L).part).toBe('A');
    expect(currentPart(at('2026-12-17T21:00:00+06:00'), L)).toEqual({ week: '2026-12-13', part: 'B' });
  });
  it('addDays через границу месяца и года', () => {
    expect(addDays('2026-12-27', 7)).toBe('2027-01-03');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('норма на сегодня (AC-28)', () => {
  it('цель 30, урок через 3 дня, 0 → 10', () => expect(norm(30, 0, '2026-12-14', '2026-12-13', '2026-12-16')).toBe(10));
  it('воскресенье после урока, урок в четверг → 6', () => expect(norm(30, 0, '2026-12-13', '2026-12-13', '2026-12-17')).toBe(6));
  it('понедельник, в воскресенье 8 → 6', () => expect(norm(30, 8, '2026-12-14', '2026-12-13', '2026-12-17')).toBe(6));
  it('в день урока — весь остаток', () => expect(norm(30, 12, '2026-12-17', '2026-12-13', '2026-12-17')).toBe(18));
  it('после урока — остаток; цель набрана — 0', () => {
    expect(norm(30, 12, '2026-12-18', '2026-12-13', '2026-12-17')).toBe(18);
    expect(norm(30, 31, '2026-12-15', '2026-12-13', '2026-12-17')).toBe(0);
  });
});

describe('темп и чипы', () => {
  const { from, to } = partBounds('2026-12-13', 'A', L);
  const mon = at('2026-12-14T12:00:00+06:00');
  it('понедельник: 8 в воскресенье, сегодня 6 → «по плану»', () => {
    const p = pace({ count: 14, beforeToday: 8, reps: 30, from, to, now: mon });
    expect(p.target).toBe(6);
    expect(p.daysLeft).toBe(4);
    expect(paceChip(p, true, t)).toEqual({ kind: 'ok', text: '✓ по плану' });
    expect(paceChip(p, false, t)?.text).toBe('по плану · Сегодня 6/6');
  });
  it('отстаёт не в последний день — в кратком виде без чипа, в полном «Сегодня x/норма»', () => {
    const p = pace({ count: 9, beforeToday: 8, reps: 30, from, to, now: mon });
    expect(paceChip(p, true, t)).toBeNull();
    expect(paceChip(p, false, t)).toEqual({ kind: 'warn', text: 'Сегодня 1/6' });
  });
  it('последний день — красный', () => {
    const p = pace({ count: 10, beforeToday: 10, reps: 30, from, to, now: at('2026-12-17T10:00:00+06:00') });
    expect(p.target).toBe(20);
    expect(paceChip(p, true, t)).toEqual({ kind: 'bad', text: 'последний день' });
  });
  it('срок прошёл; готово', () => {
    const late = pace({ count: 10, beforeToday: 10, reps: 30, from, to, now: at('2026-12-18T10:00:00+06:00') });
    expect(paceChip(late, true, t)).toEqual({ kind: 'bad', text: 'срок прошёл' });
    expect(paceChip(pace({ count: 30, beforeToday: 0, reps: 30, from, to, now: mon }), true, t)).toEqual({ kind: 'ok', text: '✓ Готово' });
  });
  it('часть ещё не началась — «Начало Чт 21:00»', () => {
    const b = partBounds('2026-12-13', 'B', L);
    expect(paceChip(pace({ count: 0, beforeToday: 0, reps: 30, from: b.from, to: b.to, now: mon }), true, t)?.text).toBe('Начало Чт 21:00');
  });
  it('время урока по Бишкеку', () => expect(weekdayTime(to, t)).toBe('Чт 21:00'));
});

describe('fmtLeft', () => {
  const H = 3_600_000;
  it('дни, часы, минуты и склонение', () => {
    expect(fmtLeft(2 * 24 * H + 5 * H, t)).toBe('2 дня 5 ч');
    expect(fmtLeft(5 * 24 * H + 5 * H, t)).toBe('5 дней');
    expect(fmtLeft(24 * H, t)).toBe('1 день');
    expect(fmtLeft(3 * H + 20 * 60_000, t)).toBe('3 ч 20 мин');
    expect(fmtLeft(0, t)).toBe('срок прошёл');
    expect(fmtLeft(21 * 24 * H, t)).toBe('21 день');
  });
  it('кыргызский — одна форма', () => expect(fmtLeft(2 * 24 * H, DICTS.ky.time)).toBe('2 күн'));
});

it('следующая неделя: +2 с переносом через 604', () => {
  expect(nextPages(64)).toEqual({ a: 66, b: 67 });
  expect(nextPages(603)).toEqual({ a: 1, b: 2 });
  expect(nextPages(602)).toEqual({ a: 604, b: 1 });
});
