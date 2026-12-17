// Карточка «Telegram-группа» на экране «Группа» (фича chat-report): чистые функции без React.
// Время — по Бишкеку (хелперы lib/hifz-week.ts), а не по часовому поясу телефона.
import { dateKey, ddmm } from './hifz-week';

/** Ответ group_chat_status / set_chat_report / unlink_group_chat. Время — мс эпохи. chat_id сервер не отдаёт. */
export interface ChatStatus {
  linked: boolean;
  title: string | null;
  enabled: boolean;
  blocked: boolean;
  last_report_at: number | null;
  pending_code: { code: string; expires_at: number } | null;
}

/** Ответ chat_link_code. */
export interface LinkCode {
  code: string;
  expires_at: number;
}

export type ChatCardState = 'unlinked' | 'code' | 'linked' | 'blocked';

/** Ссылка «добавить бота в группу»: Telegram сам отправит в выбранный чат /start@бот link_<КОД> (CR-2). */
export const startGroupUrl = (code: string, bot: string) => `https://t.me/${bot}?startgroup=link_${code}`;

/** Запасная команда, если бот уже в чате. Суффикс @бот — чтобы бот в privacy mode получил её (CR-2). */
export const linkCommand = (code: string, bot: string) => `/link@${bot} ${code}`;

/** Действующий код привязки (не просрочен к now). */
export function activeCode(s: ChatStatus | undefined, now: number) {
  return s?.pending_code && s.pending_code.expires_at > now ? s.pending_code : null;
}

/** Состояние карточки: не привязана (CR-1), ждём привязки по коду (CR-2), привязана (CR-3), бот без доступа (CR-17). */
export function chatCardState(s: ChatStatus | undefined, now: number): ChatCardState {
  if (s?.linked) return s.blocked ? 'blocked' : 'linked';
  return activeCode(s, now) ? 'code' : 'unlinked';
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** «ЧЧ:ММ» по Бишкеку. */
export function fmtHm(ms: number): string {
  const d = new Date(ms + 6 * 3_600_000);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** «Последний отчёт: <dd.mm> в <ЧЧ:ММ>» (CR-19) — по Бишкеку. */
export function fmtDayTime(ms: number): { date: string; time: string } {
  return { date: ddmm(dateKey(ms)), time: fmtHm(ms) };
}
