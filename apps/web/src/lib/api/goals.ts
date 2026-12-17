// Заучивание (этап 4): фрагменты ученика (student_goals, goal_detail) и RPC save_goal / delete_goal / set_goal_ready /
// set_goal_verdict / set_goal_note. Повторения +1 / отмена — через ту же офлайн-очередь, что и страницы (kind = 'goal', AC-25).
// Права проверяет БД: ученик — только свои, staff — ученики своей группы; скрытие кнопок — не защита.
import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuth } from '../auth';
import type { Goal } from '../goals';
import { newOpId, type QueueOp } from '../offline-queue';
import { getQueue, useQueueOps } from './reading';
import { STUDENTS_KEY } from './group';
import { MARKS_KEY } from './marks';

export const GOALS_KEY = 'student_goals';
export const GOAL_KEY = 'goal_detail';

type Loaded<T> = T & { _fetchedAt: number };
const cacheKey = (uid: string) => `kz.goals.${uid}`;

function readCache(uid: string): Loaded<{ list: Goal[] }> | undefined {
  try {
    const v = localStorage.getItem(cacheKey(uid));
    return v ? (JSON.parse(v) as Loaded<{ list: Goal[] }>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Фрагменты ученика. userId — для карточки ученика у устаза; без него — свои (последний список хранится на устройстве,
 * чтобы «Заучивание» открывалось и без сети, AC-25).
 */
export function useGoals(userId?: string) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const own = !userId || userId === uid;
  return useQuery({
    queryKey: [GOALS_KEY, own ? 'me' : userId, uid],
    enabled: Boolean(uid),
    initialData: () => (own && uid ? readCache(uid) : undefined),
    initialDataUpdatedAt: 0,
    staleTime: 15_000,
    queryFn: async (): Promise<Loaded<{ list: Goal[] }>> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('student_goals', own ? {} : { p_user: userId });
      if (error) throw error;
      const r = { list: (data ?? []) as Goal[], _fetchedAt: startedAt };
      if (own && uid) {
        try {
          localStorage.setItem(cacheKey(uid), JSON.stringify(r));
        } catch {
          /* приватный режим */
        }
      }
      return r;
    },
  });
}

/** Один фрагмент (/hifz/:id): ученику — свой, staff — ученика своей группы. Пока грузится — из списка на устройстве. */
export function useGoal(id: string) {
  const { session } = useAuth();
  const uid = session?.user.id;
  return useQuery({
    queryKey: [GOAL_KEY, id, uid],
    enabled: Boolean(uid && id),
    initialData: () => {
      const c = uid ? readCache(uid) : undefined;
      const g = c?.list.find((x) => x.id === id);
      return g && c ? { ...g, _fetchedAt: c._fetchedAt } : undefined;
    },
    initialDataUpdatedAt: 0,
    // Чужой или удалённый фрагмент — forbidden: повтор не поможет, сразу «Фрагмент не найден» (AC-57, AC-60)
    retry: (n, e) => !String((e as { message?: string })?.message).includes('forbidden') && n < 3,
    queryFn: async (): Promise<Loaded<Goal>> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('goal_detail', { p_id: id });
      if (error) throw error;
      return { ...(data as Goal), _fetchedAt: startedAt };
    },
  });
}

/** Поправка очереди к счётчику фрагмента: недоставленные +1 / отмены и принятые после загрузки (как applyPending у недели). */
export function goalPending(ops: readonly QueueOp[], goalId: string, fetchedAt: number, today?: (at: number) => boolean) {
  let count = 0;
  let todayN = 0;
  for (const o of ops) {
    if (o.kind !== 'goal' || o.goal !== goalId) continue;
    if (o.ackedAt && o.ackedAt <= fetchedAt) continue;
    const s = o.op === 'add' ? 1 : -1;
    count += s;
    if (today?.(o.at)) todayN += s;
  }
  return { count, today: todayN };
}

/** Фрагмент со счётчиком с учётом очереди; уже учтённое сервером убирается из очереди. */
export function useGoalWithQueue(id: string, isToday: (at: number) => boolean) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const q = useGoal(id);
  const ops = useQueueOps(uid);
  const g = q.data;
  const fetchedAt = g?._fetchedAt ?? 0;
  const mine = Boolean(g && uid && g.user_id === uid);
  useEffect(() => {
    if (uid && fetchedAt && mine) getQueue(uid).prune(fetchedAt, (o) => o.kind === 'goal' && o.goal === id);
  }, [uid, fetchedAt, mine, id]);
  const data = useMemo(() => {
    if (!g) return undefined;
    if (!mine) return g;
    const d = goalPending(ops, g.id, g._fetchedAt, isToday);
    return { ...g, count: Math.max(0, g.count + d.count), today: Math.max(0, g.today + d.today) };
  }, [g, ops, mine, isToday]);
  const pending = mine ? ops.filter((o) => !o.ackedAt && o.kind === 'goal' && o.goal === id).length : 0;
  return { ...q, data, pending, uid };
}

/** +1 и отмена повторения фрагмента: в очередь с временем нажатия (AC-53, AC-25). */
export function enqueueGoalRep(uid: string, op: 'add' | 'undo', goalId: string) {
  getQueue(uid).enqueue({ id: newOpId(), op, kind: 'goal', goal: goalId, at: Date.now() });
}

/** После правки — списки фрагментов, итоги, «К сдаче» у устаза и ошибки (удаление снимает привязку ошибок). */
function useInvalidateGoals() {
  const qc = useQueryClient();
  return () =>
    Promise.all([GOALS_KEY, GOAL_KEY, STUDENTS_KEY, 'student_stats', MARKS_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export interface SaveGoalInput {
  id: string | null;
  userId: string | null; // null — себе
  surah: number;
  from: number;
  to: number;
  due: string;
  reps: number | null;
}

export function useSaveGoal() {
  const inv = useInvalidateGoals();
  return useMutation({
    mutationFn: async (v: SaveGoalInput): Promise<Goal> => {
      const { data, error } = await supabase.rpc('save_goal', {
        p_id: v.id,
        p_user: v.userId,
        p_surah: v.surah,
        p_from: v.from,
        p_to: v.to,
        p_due: v.due,
        p_reps: v.reps,
      });
      if (error) throw error;
      return data as Goal;
    },
    onSuccess: () => inv(),
  });
}

export function useDeleteGoal() {
  const inv = useInvalidateGoals();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('delete_goal', { p_id: id });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}

export function useGoalReady() {
  const inv = useInvalidateGoals();
  return useMutation({
    mutationFn: async ({ id, ready }: { id: string; ready: boolean }) => {
      const { error } = await supabase.rpc('set_goal_ready', { p_id: id, p_ready: ready });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}

export function useGoalVerdict() {
  const inv = useInvalidateGoals();
  return useMutation({
    mutationFn: async ({ id, passed }: { id: string; passed: boolean }) => {
      const { error } = await supabase.rpc('set_goal_verdict', { p_id: id, p_passed: passed });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}

export function useGoalNote() {
  const inv = useInvalidateGoals();
  return useMutation({
    mutationFn: async ({ id, note }: { id: string; note: string }) => {
      const { error } = await supabase.rpc('set_goal_note', { p_id: id, p_note: note });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}
