// План страниц группы (group_plan и правка). Права проверяет БД: ученик, чужая группа, посторонний → forbidden.
// Последний ответ — на устройстве (по пользователю): без сети экран плана и карточка на «Неделе» показывают его.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuth } from '../auth';
import { GROUP_PAGE_KEY, STUDENTS_KEY } from './group';
import { PROGRESS_KEY } from './progress';
import type { GroupPlan, PlanPreview } from '../plan';

export const PLAN_KEY = 'group_plan';
const cacheName = (uid: string, gid: string) => `kz.plan.${uid}.${gid}`;

export function useGroupPlan(gid: string | undefined) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const key = uid && gid ? cacheName(uid, gid) : '';
  return useQuery({
    queryKey: [PLAN_KEY, gid, uid],
    enabled: Boolean(gid && uid),
    initialData: () => {
      try {
        const v = key ? localStorage.getItem(key) : null;
        return v ? (JSON.parse(v) as GroupPlan) : undefined;
      } catch {
        return undefined;
      }
    },
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<GroupPlan> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('group_plan', { p_gym: gid });
      if (error) throw new Error(error.message);
      const r = { ...(data as Omit<GroupPlan, '_fetchedAt'>), _fetchedAt: startedAt };
      try {
        if (key) localStorage.setItem(key, JSON.stringify(r));
      } catch {
        /* приватный режим */
      }
      return r;
    },
  });
}

/** Живой итог в шторке создания: запрос через 300 мс после последней правки полей. */
export function usePlanPreview(gid: string | undefined, args: { start: string; page: number | null; due: string | null } | null) {
  const [debounced, setDebounced] = useState(args);
  const sig = JSON.stringify(args);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(args), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- сравниваем по содержимому, а не по ссылке
  }, [sig]);
  return useQuery({
    queryKey: ['group_plan_preview', gid, JSON.stringify(debounced)],
    enabled: Boolean(gid && debounced),
    retry: false,
    queryFn: async (): Promise<PlanPreview> => {
      const { data, error } = await supabase.rpc('group_plan_preview', {
        p_gym: gid,
        p_start: debounced!.start,
        p_page: debounced!.page,
        p_due: debounced!.due,
      });
      if (error) throw new Error(error.message);
      return data as PlanPreview;
    },
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      [PLAN_KEY, GROUP_PAGE_KEY, STUDENTS_KEY, PROGRESS_KEY, 'student_week', 'student_stats'].map((k) => qc.invalidateQueries({ queryKey: [k] })),
    );
}

function usePlanMutation<A>(gid: string, fn: string, toArgs: (a: A) => Record<string, unknown>) {
  const qc = useQueryClient();
  const inv = useInvalidate();
  const { session } = useAuth();
  return useMutation({
    mutationFn: async (a: A): Promise<GroupPlan> => {
      const { data, error } = await supabase.rpc(fn, { p_gym: gid, ...toArgs(a) });
      if (error) throw new Error(error.message);
      return { ...(data as Omit<GroupPlan, '_fetchedAt'>), _fetchedAt: Date.now() };
    },
    onSuccess: (r) => {
      qc.setQueryData([PLAN_KEY, gid, session?.user.id], r);
      return inv();
    },
  });
}

export const useCreatePlan = (gid: string) =>
  usePlanMutation(gid, 'create_group_plan', (a: { title: string; due: string | null; start: string; page: number | null; remind: string }) => ({
    p_title: a.title,
    p_due: a.due,
    p_start: a.start,
    p_page: a.page,
    p_remind: a.remind,
  }));
export const useUpdatePlan = (gid: string) =>
  usePlanMutation(gid, 'update_group_plan', (a: { title: string; due: string | null; remind: string }) => ({
    p_title: a.title,
    p_due: a.due,
    p_remind: a.remind,
  }));
export const useDeletePlan = (gid: string) => usePlanMutation(gid, 'delete_group_plan', () => ({}));
export const useSetPlanWeek = (gid: string) =>
  usePlanMutation(gid, 'set_plan_week', (a: { week: string; mode: 'page' | 'repeat' | 'auto'; page: number | null }) => ({
    p_week: a.week,
    p_mode: a.mode,
    p_page: a.page,
  }));
