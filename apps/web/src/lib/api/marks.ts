// Ошибки на словах (этап 3): чтение word_marks через RLS и RPC mark_word / set_mark_fixed / delete_mark.
// Права проверяет БД: ученик — только себе, staff — ученикам своей группы; скрытие кнопок — не защита.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorText, supabase } from '../supabase';
import { useT } from '../i18n';
import { toast } from '../toast';
import { openCount, type Mark } from '../marks';
import { useMe } from '../me';
import { STUDENTS_KEY } from './group';

export const MARKS_KEY = 'word_marks';

/** Все отметки ученика (открытые и исправленные). Ученик видит только свои — RLS can_read_student. */
export function useMarks(userId: string | undefined) {
  return useQuery({
    queryKey: [MARKS_KEY, userId],
    enabled: Boolean(userId),
    staleTime: 30_000,
    queryFn: async (): Promise<Mark[]> => {
      const { data, error } = await supabase
        .from('word_marks')
        .select('id, user_id, word_key, page, word, note, author, goal_id, fixed, updated_at')
        .eq('user_id', userId!)
        .order('page')
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as Mark[];
    },
  });
}

/** После правки — отметки ученика и «Ошибки (n)» в списке учеников. */
function useInvalidateMarks() {
  const qc = useQueryClient();
  return () => Promise.all([MARKS_KEY, STUDENTS_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export interface MarkWordInput {
  userId: string;
  wordKey: string;
  page: number;
  word: string;
  note: string;
  /** Фрагмент заучивания, к которому относится слово (этап 4, AC-59). */
  goalId?: string;
}

export function useMarkWord() {
  const inv = useInvalidateMarks();
  const t = useT();
  return useMutation({
    mutationFn: async (v: MarkWordInput): Promise<Mark> => {
      const { data, error } = await supabase.rpc('mark_word', {
        p_user: v.userId,
        p_word_key: v.wordKey,
        p_page: v.page,
        p_word: v.word,
        p_note: v.note,
        p_goal: v.goalId ?? null,
      });
      if (error) throw error;
      return data as Mark;
    },
    onSuccess: () => inv(),
    // Тост — здесь, а не в mutate(): автосохранение при закрытии шторки идёт после размонтирования (ревью этапа 3, м1)
    onError: (e) => toast(errorText(e, t)),
  });
}

export function useFixMark() {
  const qc = useQueryClient();
  const inv = useInvalidateMarks();
  return useMutation({
    mutationFn: async ({ id, fixed }: { id: string; fixed: boolean }): Promise<Mark> => {
      const { data, error } = await supabase.rpc('set_mark_fixed', { p_mark: id, p_fixed: fixed });
      if (error) throw error;
      return data as Mark;
    },
    // Галочка в «Ошибках» переносит строку сразу, не дожидаясь сервера; при ошибке список перечитывается
    onMutate: ({ id, fixed }) => {
      qc.setQueriesData<Mark[]>({ queryKey: [MARKS_KEY] }, (old) => old?.map((m) => (m.id === id ? { ...m, fixed } : m)));
    },
    onSettled: () => inv(),
  });
}

export function useDeleteMark() {
  const inv = useInvalidateMarks();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('delete_mark', { p_mark: id });
      if (error) throw error;
    },
    onSuccess: () => inv(),
  });
}

/** Бейдж вкладки «Ошибки» (AC-33): открытые ошибки ученика. У staff вкладки нет — запрос не делается. */
export function useOpenMarksCount(): number {
  const me = useMe();
  const student = me.data?.role === 'student';
  const marks = useMarks(student ? me.data?.profile.id : undefined);
  return openCount(marks.data);
}
