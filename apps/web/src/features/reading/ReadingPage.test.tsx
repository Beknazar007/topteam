// «Чтение» (reading-compact): верх — одна тонкая строка части, карточки A/B — по нажатию, состояние в prefs;
// чип листа — кнопка «Открыть в мусхафе».
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Mushaf } from '../../lib/mushaf';
import type { StudentWeek } from '../../lib/api/reading';

vi.mock('../../lib/me', () => ({ useMe: () => ({ data: undefined }), isStaff: () => false }));
vi.mock('../../components/mushaf/use-word-sheet', () => ({ useWordSheet: () => ({ marks: {}, onWordTap: undefined, node: null }) }));
vi.mock('../../lib/feedback', () => ({ haptic: vi.fn(), tick: vi.fn(), useWakeLock: vi.fn() }));

const H = 3_600_000;
const NOW = Date.now();
const part = (count: number, from: number, to: number) => ({ from, to, count, on_time: count, before_today: 0, today: count });
// Часть A идёт (урок через 2 дня), B — после неё
const WEEK: StudentWeek = {
  week_start: '2026-12-13',
  assigned: true,
  page_a: 64,
  page_b: 65,
  reps: 30,
  lesson_sun: '18:00',
  lesson_thu: '21:00',
  parts: { A: part(30, NOW - 48 * H, NOW + 48 * H), B: part(0, NOW + 48 * H, NOW + 144 * H) },
  days: [],
  verdicts: { a_passed: null, a_comment: null, b_passed: null, b_comment: null },
  server_now: NOW,
  _fetchedAt: NOW,
};
vi.mock('../../lib/api/reading', () => ({
  useMyWeek: () => ({ data: WEEK, pending: 0, uid: 'u1', isError: false, refetch: vi.fn() }),
  enqueueRep: vi.fn(),
}));

const w = (k: string): [string, string] => ['كَلِمَة', k];
const pages: Mushaf['pages'] = [];
pages[64] = { l: [['w', [w('3:109:1'), w('3:109:2')]]] } as Mushaf['pages'][number];
pages[65] = { l: [['w', [w('3:117:1')]]] } as Mushaf['pages'][number];
const surahs = Array.from({ length: 114 }, (_, i) => ['عمران', i === 2 ? 'Аль Имран' : `Сура ${i + 1}`, i === 2 ? 50 : i < 2 ? 1 : 77, 200]);
const M = { bsm: '', surahs, pages } as unknown as Mushaf;
vi.mock('../../lib/mushaf', async (orig) => ({ ...(await orig<typeof import('../../lib/mushaf')>()), useMushaf: () => ({ mushaf: M, error: false, retry: vi.fn() }) }));

import { ReadingPage } from './ReadingPage';
import { loadPrefs, savePrefs } from '../../lib/prefs';

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
}
const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<ReadingPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

describe('ReadingPage (reading-compact)', () => {
  beforeEach(() => {
    localStorage.clear();
    savePrefs({ partsOpen: false });
  });

  it('по умолчанию — одна строка «A · Стр. 64 · 30/30 ✓», карточек A/B нет; «Неделя» и «Aa» — иконки', () => {
    renderPage();
    const bar = screen.getByTestId('parts-toggle');
    expect(bar).toHaveAttribute('aria-expanded', 'false');
    expect(bar.textContent).toBe('AСтр. 6430/30 ✓');
    expect(screen.queryByRole('button', { name: /^A\s*Стр\./ })).toBeNull();
    expect(screen.queryByText(/До урока/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Неделя' }).textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Вид и размер шрифта' })).toBeTruthy();
  });

  it('нажатие раскрывает карточки A/B (смена части работает), повторное — сворачивает; состояние — в prefs', () => {
    renderPage();
    fireEvent.click(screen.getByTestId('parts-toggle'));
    expect(loadPrefs().partsOpen).toBe(true);
    expect(screen.getByTestId('parts-toggle')).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^B\s*Стр\. 65/ }));
    expect(screen.getByRole('button', { name: /^B\s*Стр\. 65/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('parts-toggle').textContent).toContain('Стр. 65');
    fireEvent.click(screen.getByTestId('parts-toggle'));
    expect(loadPrefs().partsOpen).toBe(false);
    expect(screen.queryByRole('button', { name: /^A\s*Стр\./ })).toBeNull();
  });

  it('развёрнутое состояние сохраняется между запусками', () => {
    savePrefs({ partsOpen: true });
    renderPage();
    expect(screen.getByRole('button', { name: /^A\s*Стр\. 64/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('чип листа — кнопка: открывает «Мусхаф» на этой странице', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^Стр\. 64 · Джуз 4 · Аль Имран\. Открыть в мусхафе$/ }));
    expect(screen.getByTestId('where').textContent).toBe('/mushaf?p=64');
  });
});
