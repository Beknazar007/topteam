// Язык интерфейса: у вошедшего — profiles.lang (на сервере, AC-37), до входа — язык браузера.
import { useMe } from '../me';
import { ky } from './ky';
import { ru, type Dict } from './ru';
export { fmt } from './fmt';

export type Lang = 'ru' | 'ky';
export type { Dict };
export const DICTS: Record<Lang, Dict> = { ru, ky };

/** До входа языка в профиле нет — берём язык браузера (ky-KG → ky). */
export function detectLang(nav: { language?: string; languages?: readonly string[] } = navigator): Lang {
  const list = [...(nav.languages ?? []), nav.language ?? ''];
  return list.some((l) => l.toLowerCase().startsWith('ky')) ? 'ky' : 'ru';
}

export function useLang(): Lang {
  const me = useMe();
  const lang = me.data?.profile.lang;
  return lang === 'ky' || lang === 'ru' ? lang : detectLang();
}

/** Словарь текущего языка: const t = useT(); t.tabs.reading */
export function useT(): Dict {
  return DICTS[useLang()];
}
