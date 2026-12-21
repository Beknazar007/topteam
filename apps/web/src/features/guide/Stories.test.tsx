// Плеер «Как пользоваться»: оглавление, открытие главы, переход по нажатию, закрытие; отметка «просмотрено».
import { act, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';

vi.mock('../../lib/me', () => ({ useMe: () => ({ data: { role: 'student', group: { reps_default: 30 }, profile: { lang: 'ru' } } }) }));
vi.mock('../../lib/i18n', () => ({ useLang: () => 'ru' }));

// В jsdom нет PointerEvent: без него у события нет clientX
if (!('PointerEvent' in window)) (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = MouseEvent;

import Stories from './Stories';
import { closeGuide } from './guide-store';
import { loadPrefs } from '../../lib/prefs';

describe('Stories', () => {
  beforeEach(() => localStorage.clear());

  it('оглавление → глава → слайды по нажатию → закрытие и отметка «просмотрено»', () => {
    render(<Stories />);
    expect(screen.getByRole('dialog', { name: 'Как пользоваться' })).toBeInTheDocument();
    expect(screen.getByText('Смотреть всё подряд')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Отмечай ошибки'));
    const story = screen.getByTestId('story');
    expect(story).toHaveTextContent('Нажми на это слово на листе и подержи палец');
    // Нажатие справа — следующий слайд (быстрое касание без сдвига)
    const tap = () => {
      fireEvent.pointerDown(story, { clientX: 300, clientY: 300 });
      fireEvent.pointerUp(story, { clientX: 300, clientY: 300 });
    };
    act(tap);
    expect(story).toHaveTextContent('Запиши, что сказал устаз');
    act(tap);
    expect(story).toHaveTextContent('Отметить ошибку');
    expect(loadPrefs().guideSeen).toContain(3);
    act(tap); // после последнего слайда главы — назад к оглавлению
    expect(screen.queryByTestId('story')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    closeGuide();
  });
});
