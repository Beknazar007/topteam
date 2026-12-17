// Отклик на нажатие +1: вибрация, звук, «Не гасить экран» (haptic / tick / wake в reference/hifz/app.js).
// Все вызовы в try: в части браузеров API нет или оно бросает исключение.
import { useEffect } from 'react';
import { loadPrefs } from './prefs';

let hapEl: HTMLLabelElement | null = null;
/** Вибрация: navigator.vibrate, а на iPhone (vibrate нет) — переключатель <input switch>, который Safari озвучивает «тиком». */
export function haptic(strong = false) {
  if (!loadPrefs().haptic) return;
  try {
    navigator.vibrate?.(strong ? [18, 40, 18] : 12);
  } catch {
    /* нет API */
  }
  try {
    if (!hapEl) {
      hapEl = document.createElement('label');
      hapEl.style.cssText = 'position:fixed;left:-99px;top:-99px;opacity:0;pointer-events:none';
      hapEl.innerHTML = '<input type="checkbox" switch>';
      document.body.appendChild(hapEl);
    }
    hapEl.click();
  } catch {
    /* нет DOM */
  }
}

let actx: AudioContext | null = null;
/** Короткий «тик»; high — при достижении цели. */
export function tick(high = false, force = false) {
  if (!force && !loadPrefs().sound) return;
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    actx ??= new Ctx();
    if (actx.state === 'suspended') void actx.resume();
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = 'sine';
    o.frequency.value = high ? 880 : 520;
    g.gain.setValueAtTime(0.0001, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, actx.currentTime + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.09);
    o.connect(g).connect(actx.destination);
    o.start();
    o.stop(actx.currentTime + 0.1);
  } catch {
    /* нет звука */
  }
}

/** «Не гасить экран» на «Чтении» и в «Мусхафе», пока включено в «Ещё». Возвращается после сворачивания. */
export function useWakeLock(active: boolean, enabled: boolean) {
  useEffect(() => {
    if (!active || !enabled) return;
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (!nav.wakeLock) return;
    let lock: { release(): Promise<void> } | null = null;
    let alive = true;
    const req = async () => {
      try {
        if (alive && document.visibilityState === 'visible' && !lock) {
          lock = await nav.wakeLock!.request('screen');
          if (!alive) void lock.release();
        }
      } catch {
        /* отказ браузера */
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        lock = null;
        void req();
      }
    };
    void req();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => {});
    };
  }, [active, enabled]);
}
