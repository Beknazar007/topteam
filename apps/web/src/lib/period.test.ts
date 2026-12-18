import {
  barRange,
  bucketChart,
  canNext,
  canPrev,
  defaultPeriod,
  loadPeriod,
  minFrom,
  monthPeriod,
  periodLabel,
  savePeriod,
  shiftPeriod,
  validateRange,
  weekPeriod,
  type ChartDay,
} from './period';
import { addDays } from './hifz-week';
import { DICTS } from './i18n';

const TODAY = '2026-12-19';
const months = DICTS.ru.sprog.months;
const wd = DICTS.ru.time.days;

describe('пресеты (AC-6)', () => {
  it('неделя — 7 дней, последний — сегодня; «›» неактивна', () => {
    const p = weekPeriod(TODAY);
    expect(p).toEqual({ preset: 'week', from: '2026-12-13', to: TODAY });
    expect(canNext(p, TODAY)).toBe(false);
    expect(periodLabel(p, months)).toBe('13.12 – 19.12');
  });
  it('неделя: «‹» и «›» сдвигают на 7 дней', () => {
    const prev = shiftPeriod(weekPeriod(TODAY), -1, TODAY);
    expect(prev).toEqual({ preset: 'week', from: '2026-12-06', to: '2026-12-12' });
    expect(canNext(prev, TODAY)).toBe(true);
    expect(shiftPeriod(prev, 1, TODAY)).toEqual(weekPeriod(TODAY));
  });
  it('месяц: текущий — с 1-го по сегодня, прошлый — целиком, «›» на текущем неактивна', () => {
    const cur = defaultPeriod('month', TODAY);
    expect(cur).toEqual({ preset: 'month', from: '2026-12-01', to: TODAY });
    expect(canNext(cur, TODAY)).toBe(false);
    expect(periodLabel(cur, months)).toBe('Декабрь 2026');
    const nov = shiftPeriod(cur, -1, TODAY);
    expect(nov).toEqual({ preset: 'month', from: '2026-11-01', to: '2026-11-30' });
    expect(shiftPeriod(monthPeriod(2026, 1, TODAY), -1, TODAY)).toEqual({ preset: 'month', from: '2025-12-01', to: '2025-12-31' });
    expect(monthPeriod(2028, 2, '2028-12-31').to).toBe('2028-02-29');
    expect(shiftPeriod(nov, 1, TODAY)).toEqual(cur);
  });
  it('граница 366 дней: «‹» неактивна', () => {
    expect(minFrom(TODAY)).toBe('2025-12-18');
    expect(canPrev(weekPeriod('2025-12-31'), TODAY)).toBe(true);
    expect(canPrev(weekPeriod('2025-12-24'), TODAY)).toBe(false);
    expect(canPrev(monthPeriod(2026, 1, TODAY), TODAY)).toBe(false);
    expect(canPrev(monthPeriod(2026, 2, TODAY), TODAY)).toBe(true);
  });
  it('период через Новый год подписан с годом', () => {
    expect(periodLabel({ preset: 'custom', from: '2025-12-28', to: '2026-01-03' }, months)).toBe('28.12.25 – 03.01.26');
  });
});

describe('свои даты (AC-7)', () => {
  it('три ошибки', () => {
    expect(validateRange('2026-12-10', '2026-12-01', TODAY)).toBe('invalid_range_order');
    expect(validateRange('2026-12-10', '2026-12-20', TODAY)).toBe('not_yet');
    expect(validateRange('2025-12-17', '2026-12-17', TODAY)).toBe('range_too_long');
    expect(validateRange('2025-11-01', '2025-11-10', TODAY)).toBe('range_too_long');
  });
  it('366 дней ровно — можно', () => {
    expect(validateRange('2025-12-19', TODAY, TODAY)).toBeNull();
    expect(validateRange('2025-12-18', '2025-12-18', TODAY)).toBeNull();
  });
  it('хранится до конца сессии; повреждённое — неделя', () => {
    sessionStorage.clear();
    expect(loadPeriod(TODAY)).toEqual(weekPeriod(TODAY));
    savePeriod({ preset: 'custom', from: '2026-11-01', to: '2026-12-19' });
    expect(loadPeriod(TODAY)).toEqual({ preset: 'custom', from: '2026-11-01', to: '2026-12-19' });
    sessionStorage.setItem('kz.period', '{"preset":"x"');
    expect(loadPeriod(TODAY)).toEqual(weekPeriod(TODAY));
  });
});

describe('график (AC-10)', () => {
  const days = (from: string, n: number): ChartDay[] =>
    Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), page: 1, goal: i % 2 }));
  it('неделя — подписи дней недели', () => {
    const b = bucketChart(days('2026-12-13', 7), wd);
    expect(b.map((x) => x.label)).toEqual(['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']);
  });
  it('31 день — столбик на день, подпись — число', () => {
    const b = bucketChart(days('2026-12-01', 31), wd);
    expect(b).toHaveLength(31);
    expect(b[14].label).toBe('15');
    expect(barRange(b[14])).toBe('15.12');
  });
  it('32 дня — по 7 дней от «С», подпись dd.mm, суммы', () => {
    const b = bucketChart(days('2026-11-01', 32), wd);
    expect(b).toHaveLength(5);
    expect(b[0]).toEqual({ from: '2026-11-01', to: '2026-11-07', label: '01.11', page: 7, goal: 3 });
    expect(b[4]).toEqual({ from: '2026-11-29', to: '2026-12-02', label: '29.11', page: 4, goal: 2 });
    expect(barRange(b[0])).toBe('01.11 – 07.11');
  });
});
