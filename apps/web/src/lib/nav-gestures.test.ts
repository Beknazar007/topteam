import { describe, expect, it } from 'vitest';
import { isBackSwipe, isPageSwipeScreen, navHiddenAfter } from './nav-gestures';

describe('isPageSwipeScreen', () => {
  it('«Чтение» ученика, «Мусхаф» и лист ученика у устаза листают страницы', () => {
    expect(isPageSwipeScreen('/', true)).toBe(true);
    expect(isPageSwipeScreen('/mushaf', true)).toBe(true);
    expect(isPageSwipeScreen('/students/u1/page/63', false)).toBe(true);
    expect(isPageSwipeScreen('/hifz/g1', true)).toBe(true); // фрагмент листается, как «Чтение»
  });
  it('остальные экраны — свайп «назад»', () => {
    expect(isPageSwipeScreen('/', false)).toBe(false); // у устаза «/» — переход на «Учеников»
    for (const p of ['/progress', '/hifz', '/more', '/errors', '/students', '/students/u1', '/plan', '/week'])
      expect(isPageSwipeScreen(p, true)).toBe(false);
  });
});

describe('isBackSwipe', () => {
  const W = 390;
  it('слева направо из левой половины — назад', () => {
    expect(isBackSwipe({ x: 10, y: 300 }, { x: 120, y: 320 }, W)).toBe(true);
    expect(isBackSwipe({ x: 150, y: 300 }, { x: 260, y: 300 }, W)).toBe(true);
  });
  it('короткий, косой, влево или из правой половины — нет', () => {
    expect(isBackSwipe({ x: 10, y: 300 }, { x: 70, y: 300 }, W)).toBe(false);
    expect(isBackSwipe({ x: 10, y: 300 }, { x: 110, y: 380 }, W)).toBe(false);
    expect(isBackSwipe({ x: 150, y: 300 }, { x: 20, y: 300 }, W)).toBe(false);
    expect(isBackSwipe({ x: 250, y: 300 }, { x: 380, y: 300 }, W)).toBe(false);
  });
});

describe('navHiddenAfter', () => {
  it('вниз — прячет, вверх — показывает, вверху страницы — всегда видно', () => {
    expect(navHiddenAfter(100, 130, false)).toBe(true);
    expect(navHiddenAfter(300, 250, true)).toBe(false);
    expect(navHiddenAfter(60, 30, true)).toBe(false);
    expect(navHiddenAfter(0, 30, false)).toBe(false);
  });
  it('дрожь до 6px ничего не меняет', () => {
    expect(navHiddenAfter(200, 204, false)).toBe(false);
    expect(navHiddenAfter(200, 197, true)).toBe(true);
  });
});
