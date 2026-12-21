import { DICTS } from './i18n';
import { fmt } from './i18n/fmt';
import {
  barPct,
  lessonStatus,
  lessonSummary,
  partToWeek,
  sortWeek,
  statusLabel,
  statusTone,
  weekCellAria,
  weekCellText,
  weekLabel,
  weekRangeLabel,
  weekSummary,
  weekToPart,
  type PartStatus,
  type StatusDict,
  type WeekCell,
  type WeekStudent,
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

// ===== Этап 1b (student-progress AC-47…AC-52) =====
const cell = (status: PartStatus, n = 30, reached_on: string | null = null): WeekCell => ({ status, n, reached_on });
const wst = (name: string, A: WeekCell, B: WeekCell): WeekStudent => ({ user_id: `id-${name}`, name, me: false, reps: 30, parts: { A, B } });
const tS: StatusDict = {
  onTime: DICTS.ru.progress.stOnTime,
  late: DICTS.ru.progress.stLate,
  missed: DICTS.ru.progress.stMissed,
  running: DICTS.ru.progress.stRunning,
  days: DICTS.ru.time.days,
};

describe('sortWeek (AC-50)', () => {
  // Айбек — A ✓, B ✓; Бакыт — A ⏱, B ✓; Эмир — A ✗, B ⏱; Нурлан — A ✗, B ✗
  const ex = [
    wst('Айбек', cell('on_time'), cell('on_time')),
    wst('Бакыт', cell('late'), cell('on_time')),
    wst('Эмир', cell('missed', 23), cell('late')),
    wst('Нурлан', cell('missed', 10), cell('missed', 5)),
  ];
  const names = (r: WeekStudent[]) => r.map((s) => s.name).join();
  it('«Меньше всех» → Нурлан, Эмир, Бакыт, Айбек (по умолчанию)', () => {
    expect(names(sortWeek(ex))).toBe('Нурлан,Эмир,Бакыт,Айбек');
    expect(names(sortWeek(ex, 'least'))).toBe('Нурлан,Эмир,Бакыт,Айбек');
  });
  it('«Больше всех» → Айбек, Бакыт, Эмир, Нурлан', () => {
    expect(names(sortWeek(ex, 'most'))).toBe('Айбек,Бакыт,Эмир,Нурлан');
  });
  it('«Идёт» не считается в ключах 1–2, но считается в сумме прочтений', () => {
    const a = wst('А', cell('on_time'), cell('running', 25));
    const b = wst('Б', cell('on_time'), cell('missed', 10));
    // по ключам 1–2 равны (1 дошедшая, 1 вовремя), решает сумма: А 55, Б 40
    expect(names(sortWeek([a, b], 'least'))).toBe('Б,А');
    expect(names(sortWeek([a, b], 'most'))).toBe('А,Б');
  });
  it('при равенстве — имя А→Я в обоих порядках', () => {
    const x = [wst('Я', cell('missed', 0), cell('running', 0)), wst('А', cell('missed', 0), cell('running', 0))];
    expect(names(sortWeek(x, 'least'))).toBe('А,Я');
    expect(names(sortWeek(x, 'most'))).toBe('А,Я');
  });
});

describe('statusSummary (AC-49)', () => {
  it('пример AC-50: «Вовремя: 3 · Позже: 2 · Не дошли: 3»', () => {
    const w = {
      students: [
        wst('Айбек', cell('on_time'), cell('on_time')),
        wst('Бакыт', cell('late'), cell('on_time')),
        wst('Эмир', cell('missed'), cell('late')),
        wst('Нурлан', cell('missed'), cell('missed')),
      ],
    };
    const s = weekSummary(w);
    expect(s).toEqual({ k: 3, m: 2, x: 3, started: 8 });
    expect(fmt(DICTS.ru.progress.statusLine, s)).toBe('Вовремя: 3 · Позже: 2 · Не дошли: 3');
  });
  it('неделя без начавшихся уроков → started 0', () => {
    expect(weekSummary({ students: [wst('А', cell('running', 3), cell('running', 0))] }).started).toBe(0);
  });
  it('итог части — одна часть; старый кеш без status — по reached', () => {
    const a = st('a', [10], { lesson: 30 });
    const b = st('b', [10], { lesson: 20 });
    const c = { ...st('c', [10], { lesson: 30 }), lesson: { read: 30, reached: true, status: 'late' as const, reached_on: '2026-12-18' } };
    expect(lessonSummary([a, b, c])).toEqual({ k: 1, m: 1, x: 1, started: 3 });
    expect(lessonSummary([st('d', [1])]).started).toBe(0);
    expect(lessonStatus({ read: 3, reached: false })).toBe('missed');
  });
});

describe('statusLabel (AC-46, AC-47)', () => {
  // между днём и датой — неразрывный пробел (\u00a0), чтобы «Пт 18.12» переносился целиком
  it('четыре вида подписи', () => {
    expect(statusLabel(cell('on_time', 30, '2026-12-16'), 30, tS)).toBe('✓ Вовремя');
    expect(statusLabel(cell('late', 30, '2026-12-18'), 30, tS)).toBe('⏱ Позже · Пт\u00a018.12');
    expect(statusLabel(cell('missed', 23), 30, tS)).toBe('✗ Не дошёл');
    expect(statusLabel(cell('running', 12), 30, tS)).toBe('Идёт · 12/30');
  });
  it('день недели — по дате из ответа, пояс телефона не важен', () => {
    // dowOf считает от полуночи Бишкека; дата — строка, поэтому результат не зависит от TZ процесса
    expect(statusLabel(cell('late', 30, '2026-12-17'), 30, tS)).toBe('⏱ Позже · Чт\u00a017.12');
    expect(statusLabel(cell('late', 30, '2026-12-20'), 30, tS)).toBe('⏱ Позже · Вс\u00a020.12');
  });
  it('ky', () => {
    const k: StatusDict = { onTime: DICTS.ky.progress.stOnTime, late: DICTS.ky.progress.stLate, missed: DICTS.ky.progress.stMissed, running: DICTS.ky.progress.stRunning, days: DICTS.ky.time.days };
    expect(statusLabel(cell('late', 30, '2026-12-18'), 30, k)).toBe('⏱ Кечигип · Жм\u00a018.12');
  });
  it('цвет статуса — классы темы', () => {
    expect([statusTone('on_time'), statusTone('late'), statusTone('missed'), statusTone('running')]).toEqual(['text-ok', 'text-gold', 'text-err', 'text-muted']);
  });
});

describe('переход «Части» ↔ «Недели» (AC-52)', () => {
  const info = (done: boolean) => ({ from: 0, to: 0, done });
  it('«Недели» → «Части»: B, если урок B начался, иначе A', () => {
    expect(weekToPart({ week_start: '2026-12-13', parts: { A: info(true), B: info(true) } })).toEqual({ week: '2026-12-13', part: 'B' });
    expect(weekToPart({ week_start: '2026-12-13', parts: { A: info(true), B: info(false) } })).toEqual({ week: '2026-12-13', part: 'A' });
    expect(weekToPart({ week_start: '2026-12-20', parts: { A: info(false), B: info(false) } })).toEqual({ week: '2026-12-20', part: 'A' });
  });
  it('«Части» → «Недели»: неделя выбранной части', () => {
    expect(partToWeek({ week_start: '2026-12-13' })).toBe('2026-12-13');
  });
  it('weekLabel — «Неделя 13.12 – 20.12», через год — «Неделя 27.12 – 03.01»', () => {
    expect(weekLabel('2026-12-13', DICTS.ru.progress.week)).toBe('Неделя 13.12 – 20.12');
    expect(weekLabel('2026-12-27', DICTS.ru.progress.week)).toBe('Неделя 27.12 – 03.01');
  });
});

describe('progress-catchup: ячейки «Недель» (AC-5)', () => {
  const days = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const t = { cellAria: 'Часть {p}: {status}, {n} из {reps}', ariaOnTime: 'Вовремя', ariaLate: 'Позже, {day}', ariaMissed: 'Не дошёл', ariaRunning: 'Идёт', days };
  it('weekCellText: значок, n/цель и у «Позже» — день', () => {
    expect(weekCellText({ n: 30, status: 'on_time', reached_on: '2026-12-16' }, 30, days)).toEqual({ icon: '✓', value: '30/30', date: null });
    expect(weekCellText({ n: 30, status: 'late', reached_on: '2026-12-18' }, 30, days)).toEqual({ icon: '⏱', value: '30/30', date: 'Пт\u00a018.12' });
    expect(weekCellText({ n: 23, status: 'missed', reached_on: null }, 30, days)).toEqual({ icon: '✗', value: '23/30', date: null });
    expect(weekCellText({ n: 12, status: 'running', reached_on: null }, 30, days)).toEqual({ icon: '…', value: '12/30', date: null });
  });
  it('weekCellAria: «Часть A: Позже, Пт 18.12, 30 из 30»', () => {
    expect(weekCellAria('A', { n: 30, status: 'late', reached_on: '2026-12-18' }, 30, t)).toBe('Часть A: Позже, Пт 18.12, 30 из 30');
    expect(weekCellAria('B', { n: 30, status: 'on_time', reached_on: '2026-12-16' }, 30, t)).toBe('Часть B: Вовремя, 30 из 30');
    expect(weekCellAria('A', { n: 23, status: 'missed', reached_on: null }, 30, t)).toBe('Часть A: Не дошёл, 23 из 30');
    expect(weekCellAria('B', { n: 12, status: 'running', reached_on: null }, 30, t)).toBe('Часть B: Идёт, 12 из 30');
  });
  it('weekRangeLabel: «13.12 – 20.12» без слова «Неделя»', () => {
    expect(weekRangeLabel('2026-12-13')).toBe('13.12 – 20.12');
    expect(weekRangeLabel('2026-12-27')).toBe('27.12 – 03.01');
  });
});
