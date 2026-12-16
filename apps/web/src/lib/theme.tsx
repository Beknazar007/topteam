// Тема «Бумага» / «Ночь» / «Как в системе» (AC-62–AC-64). Хранится на устройстве (AC-37), не на сервере.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { applyTheme, DARK_QUERY, loadThemeMode, resolveTheme, saveThemeMode, systemDark, type ResolvedTheme, type ThemeMode } from './theme-mode';

export type { ResolvedTheme, ThemeMode };

type ThemeState = { mode: ThemeMode; theme: ResolvedTheme; setMode: (m: ThemeMode) => void };
const ThemeContext = createContext<ThemeState>({ mode: 'system', theme: 'paper', setMode: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(loadThemeMode);
  const [dark, setDark] = useState(systemDark);

  // Смена системной темы — без перезагрузки
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(DARK_QUERY);
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  const theme = resolveTheme(mode, dark);
  useEffect(() => applyTheme(theme), [theme]);

  const setMode = useCallback((m: ThemeMode) => {
    saveThemeMode(m);
    setModeState(m);
  }, []);

  return <ThemeContext.Provider value={{ mode, theme, setMode }}>{children}</ThemeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  return useContext(ThemeContext);
}
