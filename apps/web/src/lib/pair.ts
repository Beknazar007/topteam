import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** Категория доски: в обычном блоке — пол, в парном — пол пары (x — смешанная пара м+ж). */
export type Category = 'm' | 'f' | 'x';
export type CategoryFilter = 'all' | Category;

/** Строка доски, достаточная для подписи пары. */
export interface PairRowLike {
  display_name: string;
  paired?: boolean | null;
  partner_name?: string | null;
}

/** «Нурлан + Эрмек» / «Нурлан (без напарника)» в парном блоке, «Нурлан» — в обычном. */
export function pairLabel(row: PairRowLike): string {
  if (!row.paired) return row.display_name;
  return row.partner_name ? `${row.display_name} + ${row.partner_name}` : `${row.display_name} (без напарника)`;
}

/**
 * Фильтр доски по уровню и категории. Категория null (у кого-то не указан пол) видна только во «Все» —
 * так же, как места в БД считаются отдельно для неё.
 */
export function filterBoard<T extends { scale: string; category?: string | null }>(
  rows: T[],
  scale: string,
  cat: CategoryFilter,
): T[] {
  return rows.filter((r) => r.scale === scale && (cat === 'all' || r.category === cat));
}

export interface PairCandidate {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  sex: 'm' | 'f' | null;
  /** Уже есть результат в этом блоке — выбрать нельзя. */
  logged: boolean;
}

const norm = (s: string) => s.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').trim();

/** Поиск напарника по имени: без учёта регистра, «ё» = «е»; пустой запрос — весь список. */
export function filterCandidates<T extends { display_name: string }>(list: T[], query: string): T[] {
  const q = norm(query);
  if (!q) return list;
  return list.filter((c) => norm(c.display_name).includes(q));
}

/** Текст ошибки сохранения в парном блоке: с именем напарника, если он уже записан (AC-11). */
export function pairErrorText(code: string, partnerName: string | null | undefined): string | null {
  if (code.includes('partner_already_logged') && partnerName)
    return `${partnerName} уже записан в этом блоке — выберите другого напарника`;
  return null;
}

/** Участники зала для выбора напарника (кроме меня), свободные — первыми. */
export function usePairCandidates(wodId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['pair-candidates', wodId],
    enabled: Boolean(wodId) && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('pair_candidates', { p_wod: wodId! });
      if (error) throw error;
      return (data ?? []) as PairCandidate[];
    },
  });
}
