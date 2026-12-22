import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * Жесты навигации на телефоне (решение 2026-12-22, по видео человека):
 * - свайп слева направо — «назад», как в приложениях iPhone. В Telegram и PWA своего жеста «назад» нет;
 * - прокрутка вниз прячет нижнее меню, прокрутка вверх возвращает: больше места для списка.
 * На «Чтении» и листах мусхафа свайп листает страницы, поэтому «назад» там не работает,
 * а меню «Чтения» прячется нажатием на лист (ReadingPage, data-immersive).
 */

/** Экраны, где горизонтальный свайп листает страницы мусхафа. */
export function isPageSwipeScreen(path: string, studentHome: boolean): boolean {
  if (path === '/mushaf') return true;
  if (/^\/students\/[^/]+\/page\/[^/]+$/.test(path)) return true;
  // Фрагмент заучивания листается свайпом, как «Чтение» (решение 2026-12-22); назад — «‹» в шапке
  if (/^\/hifz\/[^/]+$/.test(path)) return true;
  return studentHome && path === '/';
}

/** Жест «назад»: от левой половины экрана вправо, почти горизонтально. */
export function isBackSwipe(start: { x: number; y: number }, end: { x: number; y: number }, width: number): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return start.x < width / 2 && dx > 80 && dx > Math.abs(dy) * 2;
}

/** Прятать ли меню после прокрутки с prev на cur: вверху страницы оно всегда видно, мелкая дрожь не считается. */
export function navHiddenAfter(prev: number, cur: number, hidden: boolean): boolean {
  if (cur < 40) return false;
  if (cur - prev > 6) return true;
  if (prev - cur > 6) return false;
  return hidden;
}

/** Палец на горизонтальной ленте (чипы дней, таблица) или в шторке — свайп принадлежит им. */
function ownsHorizontalSwipe(el: Element | null): boolean {
  if (!el || el.closest('[role="dialog"], input, textarea')) return true;
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const ox = getComputedStyle(n).overflowX;
    if ((ox === 'auto' || ox === 'scroll') && n.scrollWidth > n.clientWidth) return true;
  }
  return false;
}

export function useNavGestures(studentHome: boolean, home: string) {
  const loc = useLocation();
  const navigate = useNavigate();
  const path = loc.pathname;

  useEffect(() => {
    if (isPageSwipeScreen(path, studentHome)) return;
    let start: { x: number; y: number } | null = null;
    const onStart = (e: TouchEvent) => {
      start =
        e.touches.length === 1 && !ownsHorizontalSwipe(e.target as Element) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    };
    const onEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (!start || !t || !isBackSwipe(start, { x: t.clientX, y: t.clientY }, window.innerWidth)) return;
      start = null;
      // idx — номер записи истории у React Router: 0 — экран открыт первым (ссылкой или вкладкой), назад некуда
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) navigate(-1);
      else if (path !== home) navigate(home, { replace: true });
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
    };
  }, [path, studentHome, home, navigate]);

  useEffect(() => {
    // У «Чтения» своё правило (нажатие на лист), здесь меню не трогаем
    if (studentHome && path === '/') return;
    const root = document.documentElement;
    let prev = window.scrollY;
    let hidden = false;
    const onScroll = () => {
      const cur = window.scrollY;
      const next = navHiddenAfter(prev, cur, hidden);
      prev = cur;
      if (next === hidden) return;
      hidden = next;
      if (hidden) root.dataset.navhidden = '1';
      else delete root.dataset.navhidden;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      delete root.dataset.navhidden;
    };
  }, [path, studentHome]);
}
