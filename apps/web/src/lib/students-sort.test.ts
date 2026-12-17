import { DICTS } from './i18n';
import type { StudentRow } from './api/group';
import { partBounds } from './hifz-week';
import { rowChip, sortStudents, studentView } from './students-sort';

// Неделя 2026-12-13, уроки Вс 18:00 и Чт 21:00; «сейчас» — вторник 12:00 (часть A, урок через 3 дня: Вт, Ср, Чт).
const L = { sun: '18:00', thu: '21:00' };
const W = '2026-12-13';
const now = Date.parse('2026-12-15T12:00:00+06:00');
const t = DICTS.ru.time;

function row(name: string, a: { count: number; before: number } | null, reps = 30): StudentRow {
  const part = (c = 0, b = 0) => ({ ...partBounds(W, 'A', L), count: c, on_time: c, before_today: b, today: c - b });
  return {
    user_id: name,
    name,
    avatar: null,
    assigned: a !== null,
    page_a: a ? 64 : null,
    page_b: a ? 65 : null,
    reps,
    personal_reps: null,
    week_start: W,
    parts: { A: part(a?.count, a?.before), B: { ...partBounds(W, 'B', L), count: 0, on_time: 0, before_today: 0, today: 0 } },
  };
}

describe('список учеников: сортировка (AC-10, AC-11)', () => {
  // Норма на вторник: (30 − до сегодня) / 3 дня
  const list = [
    row('Айбек', { count: 30, before: 30 }), // готово
    row('Бакыт', { count: 10, before: 6 }), // норма ceil(24/3)=8, сегодня 4 → отстаёт на 4
    row('Венера', null), // без страницы
    row('Гулжан', { count: 0, before: 0 }), // норма 10, сегодня 0 → отстаёт на 10
    row('Данияр', { count: 18, before: 10 }), // норма ceil(20/3)=7, сегодня 8 → по плану
    row('Эрмек', { count: 12, before: 6 }), // норма 8, сегодня 6 → отстаёт на 2
  ].map((r) => studentView(r, now));

  it('«Отстают первыми»: без страницы → больше отставание → меньшая доля → имя', () => {
    expect(sortStudents(list, 'behind').map((v) => v.row.name)).toEqual(['Венера', 'Гулжан', 'Бакыт', 'Эрмек', 'Данияр', 'Айбек']);
  });
  it('«По имени»', () => {
    expect(sortStudents(list, 'name').map((v) => v.row.name)).toEqual(['Айбек', 'Бакыт', 'Венера', 'Гулжан', 'Данияр', 'Эрмек']);
  });
  it('при равном отставании — сначала с меньшей долей цели', () => {
    const a = studentView(row('А', { count: 20, before: 20 }, 30), now); // норма ceil(10/3)=4, сегодня 0 → 4
    const b = studentView(row('Б', { count: 2, before: 2 }, 14), now); // норма 4, сегодня 0 → 4; доля 2/14 < 20/30
    expect(sortStudents([a, b], 'behind').map((v) => v.row.name)).toEqual(['Б', 'А']);
  });
  it('исходный список не меняется', () => {
    const copy = list.map((v) => v.row.name);
    sortStudents(list, 'behind');
    expect(list.map((v) => v.row.name)).toEqual(copy);
  });
});

describe('строка ученика: часть, отставание, чип', () => {
  it('до урока в четверг — часть A, после — B', () => {
    expect(studentView(row('x', { count: 0, before: 0 }), now).part).toBe('A');
    expect(studentView(row('x', { count: 0, before: 0 }), Date.parse('2026-12-17T21:00:00+06:00')).part).toBe('B');
  });
  it('чипы: готово, по плану, отстаёт — без чипа, последний день, срок прошёл', () => {
    expect(rowChip(studentView(row('x', { count: 30, before: 30 }), now), t)).toEqual({ kind: 'ok', text: '✓ Готово' });
    expect(rowChip(studentView(row('x', { count: 18, before: 10 }), now), t)?.text).toBe('по плану');
    expect(rowChip(studentView(row('x', { count: 0, before: 0 }), now), t)).toBeNull();
    expect(rowChip(studentView(row('x', { count: 5, before: 5 }), Date.parse('2026-12-17T10:00:00+06:00')), t)?.text).toBe('последний день');
  });
  it('без страницы — без темпа и чипа; срок прошёл — отставание на весь остаток', () => {
    const v = studentView(row('x', null), now);
    expect([v.pace, v.lag, rowChip(v, t)]).toEqual([null, 0, null]);
    // Часть A после урока в четверг, но «сейчас» ещё до него по B: смотрим просроченную A напрямую
    const r = row('y', { count: 5, before: 5 });
    const late = studentView({ ...r, parts: { ...r.parts, A: { ...r.parts.A, to: now - 1000 }, B: { ...r.parts.B, from: now - 1000, to: now - 500 } } }, now);
    expect(late.part).toBe('B');
    expect(late.lag).toBe(30);
    expect(rowChip(late, t)?.text).toBe('срок прошёл');
  });
});
