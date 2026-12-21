// Прогресс ученика за период (student_progress, specs/student-progress.md AC-8…AC-14).
// Последние загруженные периоды — на устройстве (до 20, по пользователю): без сети экран показывает их с плашкой
// «Нет сети — данные на ЧЧ:ММ» (AC-13). Неотправленные нажатия +1 не учитываются — числа считает сервер.
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuth } from '../auth';
import type { ChartDay } from '../period';

export interface ProgressPart {
  week: string;
  part: 'A' | 'B';
  lesson_at: number;
  page: number;
  reps: number;
  count: number;
  on_time: boolean;
  passed: boolean | null;
  comment: string | null;
  /** progress-catchup AC-18: «Вовремя / Позже / Не дошёл»; у импортированной недели и в старом кеше — нет. */
  status?: 'on_time' | 'late' | 'missed' | null;
  reached_on?: string | null;
}
export interface ProgressGoal {
  id: string;
  surah: number;
  surah_name: string;
  ayah_from: number;
  ayah_to: number;
  due_date: string;
  status: 'active' | 'ready' | 'passed' | 'failed';
  count: number;
}
export interface ProgressTasks {
  parts: ProgressPart[];
  goals: ProgressGoal[];
}
export interface StudentProgress {
  name: string;
  me: boolean;
  /** «Задания за период» видны: сам ученик, устаз, владелец. Одногруппнику — только цифры (AC-14). */
  full: boolean;
  from: string;
  to: string;
  today: string;
  server_now: number;
  days_total: number;
  page_reads: number;
  goal_reads: number;
  days_read: number;
  parts_total: number;
  parts_on_time: number;
  parts_passed: number;
  new_ayahs: number;
  marks_new: number;
  marks_fixed: number;
  chart: ChartDay[];
  tasks?: ProgressTasks;
  /** Клиентское время загрузки — «данные на ЧЧ:ММ» без сети. */
  _fetchedAt: number;
}

const MAX_CACHED = 20;
type Cache = Record<string, StudentProgress>;
const cacheName = (uid: string) => `kz.sprog.${uid}`;
function readCache(uid: string): Cache {
  try {
    return JSON.parse(localStorage.getItem(cacheName(uid)) ?? '{}') as Cache;
  } catch {
    return {};
  }
}
function writeCache(uid: string, key: string, v: StudentProgress) {
  try {
    const all = readCache(uid);
    delete all[key];
    all[key] = v;
    // Самые старые по времени загрузки — вон: держим не больше 20 периодов
    const keys = Object.keys(all).sort((a, b) => all[a]._fetchedAt - all[b]._fetchedAt);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_CACHED))) delete all[k];
    localStorage.setItem(cacheName(uid), JSON.stringify(all));
  } catch {
    /* приватный режим или нет места */
  }
}

export function useStudentProgress(studentId: string | undefined, from: string, to: string) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const key = `${studentId}.${from}.${to}`;
  return useQuery({
    queryKey: ['student_progress', studentId, from, to, uid],
    enabled: Boolean(studentId && uid && from && to),
    initialData: () => (uid ? readCache(uid)[key] : undefined),
    initialDataUpdatedAt: 0, // сразу перезагрузить с сервера
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: (n, e) => n < 2 && !/forbidden|not_a_student|invalid_range|range_too_long/.test((e as Error)?.message ?? ''),
    queryFn: async (): Promise<StudentProgress> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('student_progress', { p_user: studentId, p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      const r = { ...(data as Omit<StudentProgress, '_fetchedAt'>), _fetchedAt: startedAt };
      if (uid) writeCache(uid, key, r);
      return r;
    },
  });
}
