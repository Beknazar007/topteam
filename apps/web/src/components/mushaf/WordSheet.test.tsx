// Шторка слова: открыта до загрузки отметок → отметки пришли → закрытие ничего не отправляет (ревью этапа 3, №1).
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Mark } from '../../lib/marks';
import type { Mushaf } from '../../lib/mushaf';

const mutate = vi.fn();
vi.mock('../../lib/me', () => ({ useMe: () => ({ data: undefined }), isStaff: () => false }));
vi.mock('../../lib/api/marks', () => ({
  useMarkWord: () => ({ mutate, isPending: false }),
  useFixMark: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteMark: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { WordSheet } from './WordSheet';
import { wordSheetChanged } from '../../lib/marks';

const M: Mushaf = { bsm: '', surahs: [['', 'Аль-Мульк', 562, 30]], pages: [] };
const mark: Mark = {
  id: 'm1', user_id: 'u1', word_key: '1:5:2', page: 562, word: 'كَلِمَة', note: 'путаю огласовку',
  author: 'student', goal_id: null, fixed: false, updated_at: '',
};

describe('wordSheetChanged', () => {
  it('нетронутое поле — не правка, даже если отметка пришла позже', () => {
    expect(wordSheetChanged(mark, true, null)).toBe(false);
  });
  it('изменённый текст — правка; тот же текст — нет', () => {
    expect(wordSheetChanged(mark, true, 'другое')).toBe(true);
    expect(wordSheetChanged(mark, true, ' путаю огласовку ')).toBe(false);
  });
  it('без отметки и без права правки — не правка', () => {
    expect(wordSheetChanged(undefined, true, 'x')).toBe(false);
    expect(wordSheetChanged(mark, false, 'x')).toBe(false);
  });
});

describe('WordSheet', () => {
  beforeEach(() => mutate.mockReset());
  const props = { target: { key: '1:5:2', page: 562 }, mushaf: M, userId: 'u1', staff: false };

  it('отметки догрузились после открытия: поле показывает заметку, закрытие не вызывает mark_word', () => {
    const onClose = vi.fn();
    const { rerender } = render(<WordSheet {...props} marks={undefined} onClose={onClose} />);
    rerender(<WordSheet {...props} marks={[mark]} onClose={onClose} />);
    expect(screen.getByTestId('word-note')).toHaveValue('путаю огласовку');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('изменённая заметка сохраняется при закрытии', () => {
    const onClose = vi.fn();
    render(<WordSheet {...props} marks={[mark]} onClose={onClose} />);
    fireEvent.change(screen.getByTestId('word-note'), { target: { value: 'новая' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0]).toMatchObject({ note: 'новая', wordKey: '1:5:2' });
  });
});
