// Telegram Mini App: определение среды, оформление, параметр запуска (код группы).
import { pendingInvite } from './auth';

interface WebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number }; start_param?: string };
  platform: string;
  ready(): void;
  expand(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  disableVerticalSwipes?(): void;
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

export function initMiniApp() {
  if (!webApp) return;
  webApp.ready();
  webApp.expand();
  try {
    webApp.disableVerticalSwipes?.();
  } catch {
    /* старая версия Telegram */
  }
  // Цвета шапки ставит lib/theme.tsx (applyTheme → applyTelegramColors) по фону выбранной темы
  // t.me/<bot>/app?startapp=<КОД> или join_<КОД>
  const sp = webApp.initDataUnsafe.start_param?.match(/^(?:join_)?([A-Za-z0-9]{6})$/);
  if (sp) pendingInvite.set(sp[1]);
}

/** Шапка и фон Mini App — цвет фона темы (AC-64). В старых клиентах методов нет — вызовы в try. */
export function applyTelegramColors(color: string) {
  if (!webApp) return;
  for (const f of [() => webApp.setHeaderColor?.(color), () => webApp.setBackgroundColor?.(color)]) {
    try {
      f();
    } catch {
      /* старая версия Telegram */
    }
  }
}
