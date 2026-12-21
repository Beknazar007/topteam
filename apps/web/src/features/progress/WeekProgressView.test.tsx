// progress-catchup AC-6 (+ AC-3): кнопка «⏱ Дочитать» в строке итога «Недель» — только ученику, только на прошлой
// неделе и только при своей части «✗ Не дошёл»; ведёт на «Чтение» той недели, на первую недочитанную часть.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PartStatus, WeekProgress, WeekStudent } from '../../lib/group-progress';
import type { useGroupProgressWeek } from '../../lib/api/progress';
import { WeekProgressView } from './WeekProgressView';

const cell = (status: PartStatus) => ({ n: status === 'missed' ? 3 : 30, status, reached_on: null });
const student = (id: string, me: boolean, a: PartStatus, b: PartStatus): WeekStudent => ({
  user_id: id,
  name: id,
  me,
  reps: 30,
  parts: { A: cell(a), B: cell(b) },
});

function week(students: WeekStudent[], next: string | null = '2026-12-20'): WeekProgress {
  const info = { from: 0, to: 0, done: true };
  return {
    week_start: '2026-12-13',
    week_end: '2026-12-19',
    today: '2026-12-21',
    server_now: 0,
    prev: '2026-12-06',
    next,
    parts: { A: info, B: info },
    group_assigned: true,
    staff: false,
    students,
    _fetchedAt: 0,
  };
}

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function setup(w: WeekProgress, staff = false) {
  const q = { data: w, isError: false, fetchStatus: 'idle', refetch: () => undefined } as unknown as ReturnType<typeof useGroupProgressWeek>;
  // QueryClient нужен useT (язык берётся из профиля); без сессии — русский
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/progress']}>
        <Routes>
          <Route path="/progress" element={<WeekProgressView q={q} pending={0} onWeek={() => undefined} staff={staff} />} />
          <Route path="/" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('WeekProgressView: «⏱ Дочитать» (AC-6)', () => {
  it('ученик с «✗» в прошлой неделе: кнопка в строке итога ведёт на первую недочитанную часть', () => {
    setup(week([student('me', true, 'on_time', 'missed'), student('other', false, 'missed', 'missed')]));
    const btn = screen.getByTestId('catch-up-week');
    expect(btn).toHaveTextContent('⏱ Дочитать');
    // полная подпись — для экранного диктора
    expect(btn.getAttribute('aria-label')?.replace(/\u00a0/g, ' ')).toBe('Дочитать неделю 13.12 – 20.12');
    // в одном ряду с итогом, а не отдельным рядом над списком (AC-3)
    expect(btn.parentElement).toContainElement(screen.getByTestId('week-summary'));
    fireEvent.click(btn);
    expect(screen.getByTestId('where')).toHaveTextContent('/?week=2026-12-13&part=B');
  });

  it('обе части «✗» — открывается A', () => {
    setup(week([student('me', true, 'missed', 'missed')]));
    fireEvent.click(screen.getByTestId('catch-up-week'));
    expect(screen.getByTestId('where')).toHaveTextContent('/?week=2026-12-13&part=A');
  });

  it('у устаза и владельца (staff) кнопки нет', () => {
    setup(week([student('me', true, 'missed', 'missed')]), true);
    expect(screen.queryByTestId('catch-up-week')).toBeNull();
    expect(screen.getByTestId('week-summary')).toBeInTheDocument();
  });

  it('на текущей неделе (следующей нет) кнопки нет', () => {
    setup(week([student('me', true, 'missed', 'missed')], null));
    expect(screen.queryByTestId('catch-up-week')).toBeNull();
  });

  it('без своей части «✗» кнопки нет, даже если «✗» у других', () => {
    setup(week([student('me', true, 'on_time', 'late'), student('other', false, 'missed', 'missed')]));
    expect(screen.queryByTestId('catch-up-week')).toBeNull();
  });

  describe('итог рядом с кнопкой не влезает в строку (AC-4)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('показывает «✓ k · ⏱ m · ✗ x», полный итог — для экранного диктора; без кнопки — всегда полный', () => {
      // jsdom не считает ширину: образец текста шире строки
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(260);
      setup(week([student('me', true, 'on_time', 'missed'), student('other', false, 'missed', 'missed')]));
      const sum = screen.getByTestId('week-summary');
      expect(sum).toHaveAttribute('data-short', '1');
      expect(sum.querySelector('[aria-hidden]')).toHaveTextContent('✓ 1 · ⏱ 0 · ✗ 3');
      expect(sum.querySelector('.sr-only')).toHaveTextContent('✓ Вовремя 1 · ⏱ Позже 0 · ✗ Не дошли 3');
    });

    it('у устаза (кнопки нет) итог полный даже в узкой строке', () => {
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(260);
      setup(week([student('me', true, 'on_time', 'missed'), student('other', false, 'missed', 'missed')]), true);
      expect(screen.getByTestId('week-summary')).toHaveTextContent(/^✓ Вовремя 1 · ⏱ Позже 0 · ✗ Не дошли 3$/);
    });
  });
});
