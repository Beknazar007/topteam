import { describe, expect, it } from 'vitest';
import { DICTS } from '../../lib/i18n';
import { navItems } from './nav';

const ru = DICTS.ru;

describe('navItems (AC-6): «Прогресс» вместо «Мусхафа»', () => {
  it('ученик — Чтение, Заучивание, Прогресс, Ошибки, Ещё; мусхафа в меню нет', () => {
    const items = navItems('student', ru, 2);
    expect(items.map((i) => i.to)).toEqual(['/', '/hifz', '/progress', '/errors', '/more']);
    expect(items.map((i) => i.label)).toEqual(['Чтение', 'Заучивание', 'Прогресс', 'Ошибки', 'Ещё']);
    expect(items.find((i) => i.to === '/errors')?.badge).toBe(2);
  });
  it.each(['ustaz', 'owner'] as const)('%s — Ученики, Прогресс, Группа, Ещё', (role) => {
    const items = navItems(role, ru);
    expect(items.map((i) => i.to)).toEqual(['/students', '/progress', '/group', '/more']);
    expect(items.some((i) => i.to === '/mushaf')).toBe(false);
  });
  it('кыргызча — «Прогресс»', () => {
    expect(navItems('student', DICTS.ky).map((i) => i.label)).toEqual(['Окуу', 'Жаттоо', 'Прогресс', 'Каталар', 'Дагы']);
  });
});
