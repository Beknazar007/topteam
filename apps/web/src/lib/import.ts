// Импорт файла старого приложения (AC-38): hifz-backup-*.json — состояние localStorage «qt.v1» из reference/hifz/app.js.
// Клиент проверяет форму так же, как старый импорт (events — массив, marks — объект), и отправляет на сервер только
// events / marks / pw: остальное (время уроков, цель) теперь задаёт устаз. Подробная проверка записей — в import_legacy.
// Вибрацию, звук и «Не гасить экран» из файла применяем на устройстве — это настройки устройства (AC-37).
import type { Prefs } from './prefs';

/** Лимит сервера (import_legacy → file_too_large). Проверяем заранее, чтобы не гнать лишние мегабайты по мобильной сети. */
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_EVENTS = 100_000;

export type LegacyPayload = { events: unknown[]; marks: Record<string, unknown>; pw: Record<string, unknown> };
export type ParsedBackup =
  | { ok: true; payload: LegacyPayload; prefs: Partial<Pick<Prefs, 'haptic' | 'sound' | 'awake'>> }
  | { ok: false; code: 'invalid_file' | 'file_too_large' };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseBackup(text: string, bytes = new Blob([text]).size): ParsedBackup {
  if (bytes > IMPORT_MAX_BYTES) return { ok: false, code: 'file_too_large' };
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return { ok: false, code: 'invalid_file' };
  }
  if (!isObj(d) || !Array.isArray(d.events) || !isObj(d.marks)) return { ok: false, code: 'invalid_file' };
  if (d.events.length > IMPORT_MAX_EVENTS) return { ok: false, code: 'file_too_large' };
  const prefs: Partial<Pick<Prefs, 'haptic' | 'sound' | 'awake'>> = {};
  for (const k of ['haptic', 'sound', 'awake'] as const) if (typeof d[k] === 'boolean') prefs[k] = d[k] as boolean;
  return { ok: true, payload: { events: d.events, marks: d.marks, pw: isObj(d.pw) ? d.pw : {} }, prefs };
}

export type ImportResult = { readings: number; marks: number; weeks: number };
