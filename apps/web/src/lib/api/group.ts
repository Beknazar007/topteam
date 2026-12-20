// Данные устаза: список учеников (group_students), страница группы, своя страница ученика, личная цель, сдача частей, настройки группы.
// Права проверяет БД (RPC отвечают forbidden ученику и чужим); здесь — только вызовы и обновление кешей.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { ME_KEY, type Group } from '../me';
import type { PartStats } from './reading';

export interface StudentRow {
  user_id: string;
  name: string;
  avatar: string | null;
  assigned: boolean;
  page_a: number | null;
  page_b: number | null;
  /** Своя страница на эту неделю (исключение из страницы группы, group-page). */
  personal?: boolean;
  reps: number;
  personal_reps: number | null;
  week_start: string;
  parts: { A: PartStats; B: PartStats };
  /** Этап 3: открытые ошибки. */
  open_marks?: number;
  /** Этап 4: фрагменты «Готов к сдаче». */
  ready_goals?: number;
}

/** Строка week_pages (RLS: staff видит учеников своей группы, ученик — себя). */
export interface WeekRow {
  week_start: string;
  page_a: number;
  page_b: number;
  reps: number;
  auto: boolean;
  a_passed: boolean | null;
  a_comment: string | null;
  b_passed: boolean | null;
  b_comment: string | null;
}

/** Страница группы на текущую неделю (group_page / set_group_page). personal — сколько учеников со своей страницей. */
export interface GroupPage {
  week_start: string;
  assigned: boolean;
  page_a: number | null;
  page_b: number | null;
  personal: number;
}

export const STUDENTS_KEY = 'group_students';
export const GROUP_PAGE_KEY = 'group_page';
const WEEKS_KEY = 'week_rows';

/** Все ученики группы одним RPC. Обновляется не чаще раза в 30 с (план, «Производительность»). */
export function useGroupStudents(gymId: string | undefined) {
  return useQuery({
    queryKey: [STUDENTS_KEY, gymId],
    enabled: Boolean(gymId),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<StudentRow[]> => {
      const { data, error } = await supabase.rpc('group_students', { p_gym: gymId });
      if (error) throw error;
      return (data ?? []) as StudentRow[];
    },
  });
}

/** Последние недели ученика с отметками сдачи (для блока «Сдача» и «Прошлых недель»). */
export function useWeekRows(userId: string | undefined, limit = 9) {
  return useQuery({
    queryKey: [WEEKS_KEY, userId, limit],
    enabled: Boolean(userId),
    queryFn: async (): Promise<WeekRow[]> => {
      const { data, error } = await supabase
        .from('week_pages')
        .select('week_start, page_a, page_b, reps, auto, a_passed, a_comment, b_passed, b_comment')
        .eq('user_id', userId!)
        .order('week_start', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as WeekRow[];
    },
  });
}

/** После любой правки устаза — перечитать список, неделю и итоги ученика. */
function useInvalidateStudent() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      // group_plan: «Изменить для всех» сдвигает страницы будущих недель плана (student-progress AC-23)
      [STUDENTS_KEY, GROUP_PAGE_KEY, WEEKS_KEY, 'student_week', 'student_stats', 'group_plan'].map((k) => qc.invalidateQueries({ queryKey: [k] })),
    );
}

export function useAssignPage(gymId: string) {
  const inv = useInvalidateStudent();
  return useMutation({
    mutationFn: async ({ userId, page }: { userId: string; page: number }): Promise<WeekRow> => {
      const { data, error } = await supabase.rpc('assign_page', { p_gym: gymId, p_user: userId, p_page: page });
      if (error) throw error;
      return data as WeekRow;
    },
    onSuccess: () => inv(),
  });
}

/** Страница группы на эту неделю — блок сверху «Учеников» (AC-11). */
export function useGroupPage(gymId: string | undefined) {
  return useQuery({
    queryKey: [GROUP_PAGE_KEY, gymId],
    enabled: Boolean(gymId),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<GroupPage> => {
      const { data, error } = await supabase.rpc('group_page', { p_gym: gymId });
      if (error) throw error;
      return data as GroupPage;
    },
  });
}

/** «Изменить для всех»: страница группы на текущую неделю, сразу у всех без своей страницы (AC-13). */
export function useSetGroupPage(gymId: string) {
  const inv = useInvalidateStudent();
  return useMutation({
    mutationFn: async (page: number): Promise<GroupPage> => {
      const { data, error } = await supabase.rpc('set_group_page', { p_gym: gymId, p_page: page });
      if (error) throw error;
      return data as GroupPage;
    },
    onSuccess: () => inv(),
  });
}

/** «Как у группы»: снять свою страницу ученика на эту неделю. */
export function useClearStudentPage(gymId: string) {
  const inv = useInvalidateStudent();
  return useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await supabase.rpc('clear_student_page', { p_gym: gymId, p_user: userId });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}

/** reps = null — «Как у группы». */
export function useStudentReps(gymId: string) {
  const inv = useInvalidateStudent();
  return useMutation({
    mutationFn: async ({ userId, reps }: { userId: string; reps: number | null }) => {
      const { error } = await supabase.rpc('set_student_reps', { p_gym: gymId, p_user: userId, p_reps: reps });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}

export function usePartVerdict(gymId: string) {
  const inv = useInvalidateStudent();
  return useMutation({
    mutationFn: async (v: { userId: string; week: string; part: 'A' | 'B'; passed: boolean | null; comment: string }) => {
      const { error } = await supabase.rpc('set_part_verdict', {
        p_gym: gymId,
        p_user: v.userId,
        p_week: v.week,
        p_part: v.part,
        p_passed: v.passed,
        p_comment: v.comment,
      });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}

export interface GroupSettings {
  lesson_sun: string; // 'HH:MM'
  lesson_thu: string;
  morning_at: string;
  reps: number;
}

export function useGroupSettings(gymId: string) {
  const qc = useQueryClient();
  const inv = useInvalidateStudent();
  return useMutation({
    mutationFn: async (s: GroupSettings): Promise<Group> => {
      const { data, error } = await supabase.rpc('update_group_settings', {
        p_gym: gymId,
        p_lesson_sun: s.lesson_sun,
        p_lesson_thu: s.lesson_thu,
        p_morning_at: s.morning_at,
        p_reps: s.reps,
      });
      if (error) throw error;
      return data as Group;
    },
    // Группа живёт в профиле (useMe): время уроков нужно всем экранам сразу
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ME_KEY }), inv()]),
  });
}

/** Метрика 4 спеки: устаз открыл карточку ученика (analytics_events, только от своего имени). */
export async function logCardOpen(uid: string, studentId: string) {
  await supabase.from('analytics_events').insert({ user_id: uid, name: 'student_card_open', props: { student: studentId } });
}
