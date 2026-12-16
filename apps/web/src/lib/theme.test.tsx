import { act, render, screen } from '@testing-library/react';
import { ThemeProvider, useTheme } from './theme';
import { loadThemeMode, resolveTheme, saveThemeMode, THEME_KEY } from './theme-mode';

/** Подмена matchMedia с возможностью переключить системную тему. */
function mockMatchMedia(initialDark: boolean) {
  let dark = initialDark;
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('dark') ? dark : false;
    },
    media: query,
    addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.delete(l),
  })) as unknown as typeof window.matchMedia;
  return (next: boolean) => {
    dark = next;
    listeners.forEach((l) => l({ matches: next } as MediaQueryListEvent));
  };
}

function Probe() {
  const { mode, theme, setMode } = useTheme();
  return (
    <>
      <span data-testid="mode">{mode}</span>
      <span data-testid="theme">{theme}</span>
      <button onClick={() => setMode('night')}>night</button>
    </>
  );
}

describe('тема (AC-62–AC-64)', () => {
  beforeEach(() => localStorage.clear());

  it('«Как в системе»: тёмный телефон — «Ночь», светлый — «Бумага»', () => {
    expect(resolveTheme('system', true)).toBe('night');
    expect(resolveTheme('system', false)).toBe('paper');
    expect(resolveTheme('paper', true)).toBe('paper');
    expect(resolveTheme('night', false)).toBe('night');
  });

  it('тема не выбрана → «Как в системе»; выбор сохраняется на устройстве', () => {
    expect(loadThemeMode()).toBe('system');
    saveThemeMode('night');
    expect(localStorage.getItem(THEME_KEY)).toBe('night');
    expect(loadThemeMode()).toBe('night');
    localStorage.setItem(THEME_KEY, 'мусор');
    expect(loadThemeMode()).toBe('system');
  });

  it('первый запуск при тёмном телефоне — «Ночь»; смена системной темы — без перезагрузки', () => {
    const setDark = mockMatchMedia(true);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('night');
    expect(document.documentElement.dataset.theme).toBe('night');
    act(() => setDark(false));
    expect(screen.getByTestId('theme').textContent).toBe('paper');
    expect(document.documentElement.dataset.theme).toBe('paper');
  });

  it('выбор «Ночь» применяется сразу и переживает перезапуск', () => {
    mockMatchMedia(false);
    const { unmount } = render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('paper');
    act(() => screen.getByText('night').click());
    expect(document.documentElement.dataset.theme).toBe('night');
    unmount();
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('mode').textContent).toBe('night');
  });
});
