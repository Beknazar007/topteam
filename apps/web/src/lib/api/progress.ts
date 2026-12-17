// «Прогресс группы» (group_progress): вся выбранная часть одним запросом; чипы дней переключаются без запросов.
// Последний ответ — на устройстве: без сети экран показывает его с плашкой «Нет сети — данные на ЧЧ:ММ» (GP-16).
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuth } from '../auth';
import type { GroupProgress } from '../group-progress';

export type { GroupProgress, ProgressDay, ProgressStudent } from '../group-progress';

export const PROGRESS_KEY = 'group_progress';

function cacheGet(key: string): GroupProgress | undefined {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as GroupProgress) : undefined;
  } catch {
    return undefined;
  }
}
function cacheSet(key: string, v: GroupProgress) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* приватный режим */
  }
}

/** sel = null — часть по умолчанию (сервер выбирает: текущая или только что сданная, GP-9). */
export function useGroupProgress(gid: string | undefined, sel: { week: string; part: 'A' | 'B' } | null) {
  const { session } = useAuth();
  const uid = session?.user.id;
  // Кеш — по пользователю: на общем телефоне чужой прогресс не показывается
  const cacheKey = uid ? `kz.progress.${uid}.${sel?.week ?? 'auto'}.${sel?.part ?? ''}` : '';
  return useQuery({
    queryKey: [PROGRESS_KEY, gid, sel?.week ?? 'auto', sel?.part ?? '', uid],
    enabled: Boolean(gid && uid),
    initialData: () => (cacheKey ? cacheGet(cacheKey) : undefined),
    initialDataUpdatedAt: 0, // сразу перезагрузить с сервера
    // «Сегодня» обновляется при открытии экрана, при возврате на вкладку и не реже раза в минуту (GP-11):
    // staleTime 0 — иначе общий staleTime 30 с пропустил бы возврат на вкладку
    staleTime: 0,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<GroupProgress> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('group_progress', {
        p_gym: gid,
        p_week: sel?.week ?? null,
        p_part: sel?.part ?? null,
      });
      if (error) throw error;
      const r = { ...(data as Omit<GroupProgress, '_fetchedAt'>), _fetchedAt: startedAt };
      if (cacheKey) cacheSet(cacheKey, r);
      return r;
    },
  });
}
