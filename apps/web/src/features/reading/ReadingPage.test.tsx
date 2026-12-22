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
const toastFn = vi.fn();
vi.mock('../../lib/toast', () => ({ toast: (m: string) => toastFn(m) }));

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
// Прошлая неделя 06.12 (progress-catchup AC-9): A — 22 вовремя из 30 (не дошёл), B — 30 вовремя + 2 после урока
const pastPart = (count: number, onTime: number, status: string, reached: string | null) => ({ from: 0, to: 0, count, on_time: onTime, before_today: count, today: 0, status, reached_on: reached });
const PAST: StudentWeek = {
  ...WEEK,
  week_start: '2026-12-06',
  page_a: 62,
  page_b: 63,
  past: true,
  parts: { A: pastPart(22, 22, 'missed', null) as StudentWeek['parts']['A'], B: pastPart(32, 30, 'on_time', '2026-12-13') as StudentWeek['parts']['B'] },
};
const enqueueRep = vi.fn();
let pastState: { data?: StudentWeek; isError?: boolean; codeError?: string | null; fetchStatus?: string } = {};
vi.mock('../../lib/api/reading', () => ({
  useMyWeek: () => ({ data: WEEK, pending: 0, uid: 'u1', isError: false, refetch: vi.fn() }),
  useReadingWeeks: () => ({ data: { current: '2026-12-13', weeks: [{ week_start: '2026-12-06', page_a: 62, page_b: 63, reps: 30 }] } }),
  usePastWeek: (week: string | null) => ({ refetch: vi.fn(), codeError: null, isError: false, fetchStatus: 'idle', ...(week ? pastState : {}), data: week ? pastState.data : undefined }),
  enqueueRep: (...a: unknown[]) => enqueueRep(...a),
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
const renderPage = (url = '/') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/" element={<><ReadingPage /><Where /></>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

describe('ReadingPage (reading-compact)', () => {
  beforeEach(() => {
    localStorage.clear();
    savePrefs({ partsOpen: false, readingChrome: true });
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
    savePrefs({ partsOpen: true, readingChrome: true });
    renderPage();
    expect(screen.getByRole('button', { name: /^A\s*Стр\. 64/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('чип листа — кнопка: открывает «Мусхаф» на этой странице', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^Стр\. 64 · Джуз 4 · Аль Имран\. Открыть в мусхафе$/ }));
    const where = screen.getAllByTestId('where');
    expect(where[where.length - 1].textContent).toBe('/mushaf?p=64');
  });
});

describe('ReadingPage: прошлая неделя (progress-catchup AC-8…AC-11)', () => {
  beforeEach(() => {
    localStorage.clear();
    savePrefs({ partsOpen: true, readingChrome: true });
    enqueueRep.mockClear();
    pastState = { data: PAST };
  });

  it('AC-8: «‹ Эта неделя ›» — ‹ ведёт к прошлой неделе ученика, › на текущей неактивна', () => {
    renderPage();
    expect(screen.getByTestId('week-nav-label').textContent).toBe('Эта неделя');
    expect(screen.getByTestId('week-nav-next')).toBeDisabled();
    fireEvent.click(screen.getByTestId('week-nav-prev'));
    expect(screen.getAllByTestId('where')[0].textContent).toBe('/?week=2026-12-06');
  });

  it('AC-9: плашка, страница и число той недели, статус части, «Осталось k» вместо нормы дня', () => {
    renderPage('/?week=2026-12-06&part=A');
    expect(screen.getByTestId('past-banner').textContent!.replace(/\u00a0/g, ' ')).toContain('Прошлая неделя · 06.12 – 13.12');
    expect(screen.getByTestId('past-banner').textContent).toContain('Прочтения засчитаются как «Позже»');
    expect(screen.getByTestId('parts-toggle').textContent).toContain('Стр. 6222/30');
    expect(screen.getByTestId('past-remain').textContent).toBe('Осталось 8');
    expect(screen.queryByTestId('today')).toBeNull();
    expect(screen.queryByText(/До урока/)).toBeNull();
    expect(screen.getAllByTestId('part-status').map((x) => x.textContent)).toEqual(['✓ Вовремя', '✗ Не дошёл']); // B, A — справа налево (2026-12-22)
    expect(screen.getByTestId('week-nav-label').textContent).toBe('06.12 – 13.12');
    expect(screen.getByTestId('week-nav-prev')).toBeDisabled(); // самая ранняя неделя ученика
  });

  it('AC-10: +1 пишется в ту неделю и часть', () => {
    renderPage('/?week=2026-12-06&part=A');
    fireEvent.click(screen.getByRole('button', { name: /Прочитал страницу/ }));
    expect(enqueueRep).toHaveBeenCalledWith('u1', 'add', '2026-12-06', 'A');
  });

  it('AC-11: «Отмена» неактивна без прочтений после урока и активна, если они есть', () => {
    renderPage('/?week=2026-12-06&part=A');
    expect(screen.getByTestId('undo')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^B\s*Стр\. 63/ }));
    expect(screen.getAllByTestId('where')[0].textContent).toBe('/?week=2026-12-06&part=B');
  });

  it('AC-11: часть с поздними прочтениями — «Отмена» активна; «✓ Готово» при n ≥ цели', () => {
    renderPage('/?week=2026-12-06&part=B');
    expect(screen.getByTestId('undo')).not.toBeDisabled();
    expect(screen.getByTestId('past-remain').textContent).toBe('✓ Готово');
  });

  it('AC-8: ссылка не на неделю ученика — текущая неделя и тост', () => {
    renderPage('/?week=2026-11-29&part=A');
    expect(screen.queryByTestId('past-banner')).toBeNull();
    expect(screen.getAllByTestId('where')[0].textContent).toBe('/');
    expect(toastFn).toHaveBeenCalledWith('В эту неделю у вас не было страницы');
  });

  it('AC-14: без сети и без кеша — «Нет сети — эта неделя не загружена» и «Повторить»', () => {
    pastState = { data: undefined, fetchStatus: 'paused' };
    renderPage('/?week=2026-12-06');
    expect(screen.getByTestId('week-not-loaded').textContent).toContain('Нет сети — эта неделя не загружена');
    fireEvent.click(screen.getByRole('button', { name: 'К этой неделе' }));
    expect(screen.getAllByTestId('where')[0].textContent).toBe('/');
  });

  it('«К этой неделе» в плашке возвращает на текущую', () => {
    renderPage('/?week=2026-12-06');
    fireEvent.click(screen.getByTestId('to-this-week'));
    expect(screen.queryByTestId('past-banner')).toBeNull();
    expect(screen.getByTestId('week-nav-label').textContent).toBe('Эта неделя');
  });
});
