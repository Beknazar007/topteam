import { DICTS } from './i18n';
import {
  barPct,
  dayLabel,
  hhmm,
  initialView,
  partLabel,
  resolveView,
  sortFor,
  sortLesson,
  sortRows,
  summary,
  type ProgressDay,
  type ProgressStudent,
} from './group-progress';

// Часть A недели 2026-12-13 (уроки Вс 18:00 и Чт 21:00): дни Вс 13 … Чт 17; «сегодня» — вторник 15.12.
const D = ['2026-12-13', '2026-12-14', '2026-12-15'];
const tr = { today: DICTS.ru.time.today, yesterday: DICTS.ru.progress.yesterday, days: DICTS.ru.time.days };

function st(name: string, reads: number[], o: { reps?: number; lesson?: number | null; me?: boolean } = {}): ProgressStudent {
  const reps = o.reps ?? 30;
  let total = 0;
  const days: ProgressDay[] = reads.map((read, i) => {
    const before = total;
    total += read;
    const norm = Math.max(0, Math.ceil((reps - before) / (5 - i)));
    return { date: D[i], read, total, norm, done: read >= norm, goal: before >= reps };
  });
  const lesson = o.lesson === undefined ? null : o.lesson === null ? null : { read: o.lesson, reached: o.lesson >= reps };
  return { user_id: `id-${name}`, name, me: o.me ?? false, reps, total, lesson, days };
}

describe('сортировка (GP-6)', () => {
  it('за часть на конец дня ↓, при равенстве — за день ↓, затем имя', () => {
    const list = [st('Бакыт', [6, 6, 0]), st('Айбек', [0, 6, 6]), st('Нурлан', [12, 0, 6]), st('Азамат', [6, 6, 0])];
    // Вт: Нурлан 18; Айбек 12 (сегодня 6); Азамат и Бакыт 12 (сегодня 0) — по алфавиту
    expect(sortRows(list, '2026-12-15', 'most').map((s) => s.name)).toEqual(['Нурлан', 'Айбек', 'Азамат', 'Бакыт']);
    // Пн: Азамат, Бакыт, Нурлан — по 12; за день у Азамата и Бакыта 6, у Нурлана 0; Айбек 6
    expect(sortRows(list, '2026-12-14', 'most').map((s) => s.name)).toEqual(['Азамат', 'Бакыт', 'Нурлан', 'Айбек']);
  });
  it('кыргызские имена — по алфавиту (ң, ө, ү после соседних букв)', () => {
    const list = [st('Үмүт', [1]), st('Өмүр', [1]), st('Улан', [1]), st('Омор', [1])];
    const names = sortRows(list, '2026-12-13').map((s) => s.name);
    expect(names.indexOf('Омор')).toBeLessThan(names.indexOf('Улан'));
    expect(names).toHaveLength(4);
  });
  it('не меняет исходный список', () => {
    const list = [st('Б', [0]), st('А', [5])];
    sortRows(list, '2026-12-13');
    expect(list.map((s) => s.name)).toEqual(['Б', 'А']);
  });
  it('итог к уроку — по итогу ↓, затем имя', () => {
    const list = [st('В', [], { lesson: 20 }), st('А', [], { lesson: 30 }), st('Б', [], { lesson: 20 })];
    expect(sortLesson(list, 'most').map((s) => s.name)).toEqual(['А', 'Б', 'В']);
  });
});

describe('порядок «Больше всех / Меньше всех» (student-progress AC-2b)', () => {
  // Пример спеки: день «Пн 14», цель 30 — Айбек 17 (за день 5), Бакыт 12 (6), Нурлан 12 (0), Эмир 12 (6)
  const list = [st('Эмир', [6, 6]), st('Нурлан', [12, 0]), st('Айбек', [12, 5]), st('Бакыт', [6, 6])];
  it('«Больше всех»: за часть ↓, за день ↓, имя А→Я', () => {
    expect(sortRows(list, '2026-12-14', 'most').map((s) => s.name)).toEqual(['Айбек', 'Бакыт', 'Эмир', 'Нурлан']);
  });
  it('«Меньше всех»: за часть ↑, за день ↑, имя по-прежнему А→Я', () => {
    expect(sortRows(list, '2026-12-14', 'least').map((s) => s.name)).toEqual(['Нурлан', 'Бакыт', 'Эмир', 'Айбек']);
  });
  it('по умолчанию — «Меньше всех»', () => {
    expect(sortRows(list, '2026-12-14').map((s) => s.name)).toEqual(['Нурлан', 'Бакыт', 'Эмир', 'Айбек']);
    expect(sortFor(list, '2026-12-14').map((s) => s.name)).toEqual(['Нурлан', 'Бакыт', 'Эмир', 'Айбек']);
  });
  it('«Итог части» в обоих порядках; равные итоги — по имени', () => {
    const l = [st('В', [], { lesson: 20 }), st('А', [], { lesson: 30 }), st('Б', [], { lesson: 20 }), st('Г', [], { lesson: 5 })];
    expect(sortFor(l, 'lesson', 'most').map((s) => s.name)).toEqual(['А', 'Б', 'В', 'Г']);
    expect(sortFor(l, 'lesson', 'least').map((s) => s.name)).toEqual(['Г', 'Б', 'В', 'А']);
  });
  it('строка «Вы» стоит на своём месте', () => {
    const l = [st('А', [10]), st('Б', [1], { me: true }), st('В', [5])];
    expect(sortRows(l, '2026-12-13', 'most').map((s) => s.name)).toEqual(['А', 'В', 'Б']);
    expect(sortRows(l, '2026-12-13', 'least').map((s) => s.name)).toEqual(['Б', 'В', 'А']);
  });
});

describe('строка итога', () => {
  it('день: выполнили норму k из n', () => {
    const list = [st('А', [6, 6, 5]), st('Б', [6, 6, 6]), st('В', [0, 0, 0])];
    expect(summary(list, '2026-12-15')).toEqual({ k: 1, n: 3 });
    expect(summary(list, '2026-12-14')).toEqual({ k: 2, n: 3 });
  });
  it('никто не читал — «0 из n» (GP-7)', () => {
    expect(summary([st('А', [0]), st('Б', [0])], '2026-12-13')).toEqual({ k: 0, n: 2 });
  });
  it('итог к уроку: дошли до цели', () => {
    expect(summary([st('А', [], { lesson: 30 }), st('Б', [], { lesson: 29 }), st('В', [], { lesson: 20, reps: 20 })], 'lesson')).toEqual({ k: 2, n: 3 });
  });
  it('пустой список', () => {
    expect(summary([], 'lesson')).toEqual({ k: 0, n: 0 });
  });
});

describe('подписи', () => {
  it('Сегодня / Вчера / «Вс 13»', () => {
    expect(dayLabel('2026-12-15', '2026-12-15', tr)).toBe('Сегодня');
    expect(dayLabel('2026-12-14', '2026-12-15', tr)).toBe('Вчера');
    expect(dayLabel('2026-12-13', '2026-12-15', tr)).toBe('Вс 13');
    expect(dayLabel('2026-12-01', '2026-12-03', tr)).toBe('Вт 1');
  });
  it('«Вчера» через границу месяца и года', () => {
    expect(dayLabel('2026-12-31', '2027-01-01', tr)).toBe('Вчера');
    expect(dayLabel('2026-02-28', '2026-03-01', tr)).toBe('Вчера');
  });
  it('ky', () => {
    const k = { today: DICTS.ky.time.today, yesterday: DICTS.ky.progress.yesterday, days: DICTS.ky.time.days };
    expect(dayLabel('2026-12-15', '2026-12-15', k)).toBe('Бүгүн');
    expect(dayLabel('2026-12-14', '2026-12-15', k)).toBe('Кечээ');
    expect(dayLabel('2026-12-13', '2026-12-15', k)).toBe('Жк 13');
  });
  it('«Часть A · 14.12–18.12» — по Бишкеку (урок Чт 21:00 = 15:00 UTC, а 23:30 Бишкека — ещё тот же день)', () => {
    const from = Date.parse('2026-12-14T18:00:00+06:00');
    const to = Date.parse('2026-12-18T21:00:00+06:00');
    expect(partLabel({ part: 'A', from, to }, DICTS.ru.progress.part)).toBe('Часть A · 14.12–18.12');
    expect(partLabel({ part: 'B', from: to, to: Date.parse('2026-12-21T18:00:00+06:00') }, DICTS.ky.progress.part)).toBe('B бөлүгү · 18.12–21.12');
    // Полночь по Бишкеку — 18:00 UTC предыдущего дня: дата берётся по Бишкеку
    expect(partLabel({ part: 'A', from: Date.parse('2026-03-01T00:30:00+06:00'), to }, DICTS.ru.progress.part)).toBe('Часть A · 01.03–18.12');
  });
  it('«ЧЧ:ММ» по Бишкеку', () => {
    expect(hhmm(Date.parse('2026-12-15T08:05:00Z'))).toBe('14:05');
    expect(hhmm(Date.parse('2026-12-15T18:30:00Z'))).toBe('00:30');
  });
});

describe('полоса', () => {
  it('0, доля, больше цели → 100, цель 0 без деления на ноль', () => {
    expect(barPct(0, 30)).toBe(0);
    expect(barPct(15, 30)).toBe(50);
    expect(barPct(45, 30)).toBe(100);
    expect(barPct(0, 0)).toBe(0);
    expect(barPct(3, 0)).toBe(100);
  });
});

describe('вид при открытии (GP-9, GP-14)', () => {
  it('focus lesson → итог к уроку', () => {
    expect(initialView({ focus: 'lesson', lesson_done: true, days: D })).toBe('lesson');
  });
  it('текущая часть → последний день (сегодня)', () => {
    expect(initialView({ focus: 'today', lesson_done: false, days: D })).toBe('2026-12-15');
  });
  it('прошедшая часть → итог к уроку', () => {
    expect(initialView({ focus: 'today', lesson_done: true, days: D })).toBe('lesson');
  });
  it('после обновления выбранный день остаётся; исчезнувший — вид по умолчанию', () => {
    const p = { focus: 'today' as const, lesson_done: false, days: D };
    expect(resolveView(p, '2026-12-13')).toBe('2026-12-13');
    expect(resolveView(p, '2026-12-01')).toBe('2026-12-15');
    expect(resolveView(p, null)).toBe('2026-12-15');
    expect(resolveView(p, 'lesson')).toBe('2026-12-15'); // итога ещё нет
    expect(resolveView({ ...p, lesson_done: true }, 'lesson')).toBe('lesson');
  });
});
