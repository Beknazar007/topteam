// Тексты бота Kazyk · Хифз (@TopTeam07Bot) на русском и кыргызском (AC-37, AC-41).
// Чистый модуль без импортов Deno: его проверяет vitest (apps/web/src/lib/bot-texts.test.ts).
// Сообщения отправляются без parse_mode — как простой текст. Поэтому заметки устаза (до 1000 символов,
// любые «<», «&») не нужно экранировать и они не могут сломать разметку (мелочь м5 ревью этапа 3).

export type Lang = 'ru' | 'ky';

/** Язык профиля, иначе — язык Telegram-клиента (новый пользователь ещё без профиля), иначе ru. */
export function pickLang(profileLang: string | null | undefined, tgLanguageCode?: string | null): Lang {
  if (profileLang === 'ru' || profileLang === 'ky') return profileLang;
  return tgLanguageCode?.toLowerCase().startsWith('ky') ? 'ky' : 'ru';
}

export const APP_NAME = 'Kazyk · Хифз';

type Keys = 'start' | 'open' | 'join' | 'joinButton' | 'loginOk' | 'loginExpired' | 'notifyOn' | 'notifyOff' | 'cmdStart' | 'cmdStop' | 'cmdNotify';
export type BotTexts = Record<Keys, string>;

const T: Record<Lang, BotTexts> = {
  ru: {
    start:
      'Ассаламу алейкум! Я бот Kazyk · Хифз — трекер чтения и заучивания Корана. ' +
      'Каждое утро я буду присылать норму на день, а также замечания устаза. /stop — выключить, /notify — включить.',
    open: '📖 Открыть Kazyk · Хифз',
    join: '👋 Ассаламу алейкум! Жми кнопку — вступишь в группу.',
    joinButton: '📖 Вступить в группу',
    loginOk: '✅ Вход выполнен! Вернись в браузер — или открой Kazyk · Хифз прямо здесь 👇',
    loginExpired: '⌛ Ссылка для входа устарела. Открой Kazyk · Хифз кнопкой ниже — вход произойдёт сам.',
    notifyOn: '🔔 Напоминания включены.',
    notifyOff: '🔕 Напоминания выключены. Включить снова: /notify',
    cmdStart: 'Открыть Kazyk · Хифз',
    cmdStop: 'Выключить напоминания',
    cmdNotify: 'Включить напоминания',
  },
  ky: {
    start:
      'Ассаламу алейкум! Мен Kazyk · Хифз ботумун — Куран окууну жана жаттоону эсепке алам. ' +
      'Ар бир таңда күндүк норманы жана устаздын эскертүүлөрүн жөнөтөм. /stop — өчүрүү, /notify — күйгүзүү.',
    open: '📖 Kazyk · Хифзди ачуу',
    join: '👋 Ассаламу алейкум! Баскычты бас — топко кошуласың.',
    joinButton: '📖 Топко кошулуу',
    loginOk: '✅ Кирүү ийгиликтүү! Браузерге кайт — же Kazyk · Хифзди ушул жерден ач 👇',
    loginExpired: '⌛ Кирүү шилтемесинин мөөнөтү өттү. Kazyk · Хифзди төмөнкү баскыч менен ач — кирүү өзү болот.',
    notifyOn: '🔔 Эскертмелер күйгүзүлдү.',
    notifyOff: '🔕 Эскертмелер өчүрүлдү. Кайра күйгүзүү: /notify',
    cmdStart: 'Kazyk · Хифзди ачуу',
    cmdStop: 'Эскертмелерди өчүрүү',
    cmdNotify: 'Эскертмелерди күйгүзүү',
  },
};

export const botTexts = (lang: Lang): BotTexts => T[lang];

/** Команды для setMyCommands (по языку: ru — по умолчанию, ky — для клиентов на кыргызском). */
export function botCommands(lang: Lang) {
  const t = T[lang];
  return [
    { command: 'start', description: t.cmdStart },
    { command: 'stop', description: t.cmdStop },
    { command: 'notify', description: t.cmdNotify },
  ];
}

/** Кнопка Mini App под сообщением. */
export function appKeyboard(text: string, url: string) {
  return { inline_keyboard: [[{ text, web_app: { url } }]] };
}

/** Сообщение из очереди notifications: текст как есть (без parse_mode) и кнопка «Открыть» на языке получателя. */
export function notificationPayload(n: { tg_id: number; text: string; lang: string | null }, siteUrl: string) {
  return {
    chat_id: n.tg_id,
    text: n.text,
    disable_web_page_preview: true,
    reply_markup: appKeyboard(T[pickLang(n.lang)].open, siteUrl),
  };
}

/** Код группы из «/start join_<КОД>» (QR и ссылка приглашения) — 6 символов, как gen_invite_code. */
export function parseJoin(text: string): string | null {
  const m = text.match(/^\/start\s+join_([A-Za-z0-9]{6})$/);
  return m ? m[1].toUpperCase() : null;
}

/** nonce из «/start login_<nonce>» (вход из браузера). */
export function parseLogin(text: string): string | null {
  const m = text.match(/^\/start\s+login_([A-Za-z0-9_-]{16,64})$/);
  return m ? m[1] : null;
}

/**
 * Код привязки Telegram-группы (фича chat-report, CR-3) из команды в чате:
 *   /start@<бот> link_<КОД>  — так команду подставляет сам Telegram по ссылке ?startgroup=link_<КОД>;
 *   /start link_<КОД>, /link@<бот> <КОД>, /link <КОД> — запасной путь «Скопировать команду».
 * Код — 8 символов, без учёта регистра. Суффикс другого бота (команда адресована не нам) → null.
 */
export function parseLinkCommand(text: string, botUsername: string): string | null {
  const m = text.trim().match(/^\/(start|link)(?:@([A-Za-z0-9_]+))?\s+(link_)?([A-Za-z0-9]+)$/);
  if (!m) return null;
  const [, cmd, bot, prefix, code] = m;
  if (bot && bot.toLowerCase() !== botUsername.toLowerCase()) return null;
  if ((cmd === 'start') !== Boolean(prefix)) return null; // /start — только с link_, /link — только без
  return code.length === 8 ? code.toUpperCase() : null;
}
