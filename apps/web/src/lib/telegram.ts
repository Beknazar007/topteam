// Telegram Mini App: определение среды, оформление, параметр запуска (код группы).
import { pendingInvite } from './auth';

interface Inset {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
/** Часть Telegram WebApp SDK (telegram-web-app.js в index.html), которой пользуется приложение. Методы новых версий — необязательные. */
export interface WebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number }; start_param?: string };
  platform: string;
  version?: string;
  ready(): void;
  expand(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  disableVerticalSwipes?(): void;
  isVersionAtLeast?(v: string): boolean;
  requestFullscreen?(): void;
  isFullscreen?: boolean;
  viewportHeight?: number;
  viewportStableHeight?: number;
  safeAreaInset?: Inset;
  contentSafeAreaInset?: Inset;
  onEvent?(event: string, cb: (...args: unknown[]) => void): void;
  /** Открыть t.me-ссылку внутри Telegram (Mini App не закрывается). */
  openTelegramLink?(url: string): void;
}
declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

/** WebApp, только если приложение реально открыто внутри Telegram (есть подписанные initData). */
export const webApp: WebApp | null =
  typeof window !== 'undefined' && window.Telegram?.WebApp?.initData ? window.Telegram.WebApp : null;

export const BOT_USERNAME = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined) ?? 'TopTeam07Bot';

/**
 * Ссылка, открывающая главное Mini App бота сразу (без «Start»).
 * С кодом группы — startapp=<КОД>: initMiniApp() сохранит код, онбординг вступит в группу автоматически.
 * Бот пока прежний (@TopTeam07Bot, решение 1 спеки) — его имя допустимо в сборке как исключение AC-47.
 */
export function botLink(inviteCode?: string) {
  return `https://t.me/${BOT_USERNAME}?startapp=${inviteCode ?? 'open'}`;
}

/**
 * Открыть ссылку t.me (например, «добавить бота в группу» — фича chat-report): внутри Mini App — openTelegramLink,
 * в браузере — новая вкладка, а если её заблокировали — переход в этой.
 */
export function openTgLink(url: string, wa: WebApp | null = webApp) {
  if (wa?.openTelegramLink) {
    try {
      wa.openTelegramLink(url);
      return;
    } catch {
      /* старый клиент — откроем как обычную ссылку */
    }
  }
  // Без 'noopener': с ним window.open всегда возвращает null и мы ушли бы со страницы
  const w = window.open(url, '_blank');
  if (!w) window.location.href = url;
}

const atLeast = (wa: WebApp, v: string) => {
  try {
    return Boolean(wa.isVersionAtLeast?.(v));
  } catch {
    return false;
  }
};
const quiet = (f: () => void) => {
  try {
    f();
  } catch {
    /* метода нет в этой версии Telegram или клиент отказал — остаёмся как есть */
  }
};

/** Телефоны: только там Mini App открывается на весь экран (на tdesktop, macos, web — обычное окно). */
export const FULLSCREEN_PLATFORMS = ['ios', 'android'];

/**
 * Окно и безопасные зоны → CSS-переменные на <html>. telegram-web-app.js ставит их и сам; дублируем по событиям —
 * на случай клиента, где скрипт этого не сделал. Верстка читает --app-height, --safe-top, --safe-bottom (styles/index.css).
 */
export function syncViewport(wa: WebApp, root: HTMLElement) {
  const px = (v: number | undefined) => `${Math.max(0, Math.round(v ?? 0))}px`;
  if (wa.viewportHeight) root.style.setProperty('--tg-viewport-height', px(wa.viewportHeight));
  if (wa.viewportStableHeight) root.style.setProperty('--tg-viewport-stable-height', px(wa.viewportStableHeight));
  for (const [prefix, inset] of [
    ['--tg-safe-area-inset-', wa.safeAreaInset],
    ['--tg-content-safe-area-inset-', wa.contentSafeAreaInset],
  ] as const) {
    if (!inset) continue;
    for (const side of ['top', 'bottom', 'left', 'right'] as const) root.style.setProperty(prefix + side, px(inset[side]));
  }
  root.classList.toggle('tg-fullscreen', Boolean(wa.isFullscreen));
}

/**
 * Запуск внутри Telegram — на весь экран, как мини-приложение BotFather:
 *  - ready + expand всегда;
 *  - Bot API 7.7+: disableVerticalSwipes — листание мусхафа не закрывает окно свайпом вниз;
 *  - Bot API 8.0+ на телефоне (ios/android): requestFullscreen; отказ (fullscreenFailed) — тихо остаёмся развёрнутыми;
 *  - viewportChanged / safeAreaChanged / contentSafeAreaChanged / fullscreenChanged — пересчёт высоты и отступов
 *    (поворот, клавиатура, выход из полноэкранного режима).
 * html.tg-app включает в CSS зоны Telegram: кнопки «Закрыть» / «⋯» не перекрывают заголовок, меню — над полосой жестов.
 */
export function setupMiniApp(wa: WebApp, root: HTMLElement) {
  root.classList.add('tg-app');
  quiet(() => wa.ready());
  quiet(() => wa.expand());
  if (atLeast(wa, '7.7')) quiet(() => wa.disableVerticalSwipes?.());
  const sync = () => syncViewport(wa, root);
  for (const e of ['viewportChanged', 'safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged', 'fullscreenFailed'])
    quiet(() => wa.onEvent?.(e, sync));
  sync();
  if (atLeast(wa, '8.0') && FULLSCREEN_PLATFORMS.includes(wa.platform)) quiet(() => wa.requestFullscreen?.());
}

export function initMiniApp() {
  if (!webApp) return;
  setupMiniApp(webApp, document.documentElement);
  // Цвета шапки ставит lib/theme.tsx (applyTheme → applyTelegramColors) по фону выбранной темы
  // t.me/<bot>/app?startapp=<КОД> или join_<КОД>
  const sp = webApp.initDataUnsafe.start_param?.match(/^(?:join_)?([A-Za-z0-9]{6})$/);
  if (sp) pendingInvite.set(sp[1]);
}

/** Шапка, фон и нижняя панель Mini App — цвет фона темы (AC-64): «Бумага» — бумажный, «Ночь» — #101820. В старых клиентах методов нет — вызовы в try. */
export function applyTelegramColors(color: string) {
  if (!webApp) return;
  for (const f of [() => webApp.setHeaderColor?.(color), () => webApp.setBackgroundColor?.(color), () => webApp.setBottomBarColor?.(color)]) {
    try {
      f();
    } catch {
      /* старая версия Telegram */
    }
  }
}
