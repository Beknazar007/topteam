// Данные чтения ученика: неделя (student_week), итоги (student_stats) и нажатия +1 / отмена через офлайн-очередь.
// Счётчик на экране = данные сервера + недоставленные нажатия (AC-23: растёт сразу, без ожидания сети; AC-25).
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, errorText } from '../supabase';
import { useAuth } from '../auth';
import { DICTS, useLang } from '../i18n';
import { toast } from '../toast';
import { dateKey } from '../hifz-week';
import { newOpId, OfflineQueue, type QueueOp } from '../offline-queue';

export interface PartStats {
  from: number; // мс эпохи: начало части (урок)
  to: number; // урок, к которому сдаётся часть
  count: number;
  on_time: number;
  before_today: number;
  today: number;
}
export interface DayStats {
  date: string;
  a: number;
  b: number;
  any: number; // все прочтения дня, включая фрагменты (лента недели)
}
export interface StudentWeek {
  week_start: string;
  assigned: boolean;
  page_a: number | null;
  page_b: number | null;
  reps: number;
  lesson_sun: string;
  lesson_thu: string;
  parts: { A: PartStats; B: PartStats };
  days: DayStats[];
  verdicts: { a_passed: boolean | null; a_comment: string | null; b_passed: boolean | null; b_comment: string | null };
  server_now: number;
  /** Клиентское время начала загрузки — граница «уже учтено сервером» для очереди. */
  _fetchedAt: number;
}
export interface PastWeek {
  week_start: string;
  page_a: number;
  page_b: number;
  reps: number;
  a: number;
  b: number;
  on_time: boolean;
  a_passed: boolean | null;
  b_passed: boolean | null;
}
export interface StudentStats {
  streak: number;
  total: number;
  today_total: number;
  weeks_on_time: number;
  past_weeks: PastWeek[];
  activity: { date: string; n: number }[];
  _fetchedAt: number;
}

const WEEK_KEY = 'student_week';
const STATS_KEY = 'student_stats';

// ----- очередь: одна на пользователя (ключ в localStorage — по uid, чужие нажатия на общем телефоне не смешиваются) -----
const queues = new Map<string, OfflineQueue>();

export function getQueue(uid: string): OfflineQueue {
  let q = queues.get(uid);
  if (!q) {
    q = new OfflineQueue(
      `kz.queue.${uid}`,
      async (ops) => {
        const { data, error } = await supabase.rpc('sync_reps', { p_ops: ops });
        if (error) throw error;
        return data as { results: { id: string; status: string }[] };
      },
      { isOnline: () => navigator.onLine !== false },
    );
    queues.set(uid, q);
  }
  return q;
}

/** Подписка на очередь: перерисовка при каждом нажатии и ответе сервера. */
export function useQueueOps(uid: string | undefined): QueueOp[] {
  const q = uid ? getQueue(uid) : null;
  return useSyncExternalStore(q?.subscribe ?? noopSub, q?.snapshot ?? emptyOps);
}
const noopSub = () => () => {};
const EMPTY: QueueOp[] = [];
const emptyOps = () => EMPTY;

/**
 * Запускает отправку очереди ученика: при нажатии (дебаунс 400 мс), появлении сети, возврате в приложение и раз в 15 с.
 * Отклонённые сервером нажатия убираются с тостом (invalid_time, forbidden_past_week …). Монтируется в AppLayout.
 */
export function useQueueRunner(uid: string | undefined, enabled: boolean) {
  const qc = useQueryClient();
  const lang = useLang();
  useEffect(() => {
    if (!uid || !enabled) return;
    const q = getQueue(uid);
    const t = DICTS[lang];
    q.configure({
      onReject: (status) => {
        if (status === 'too_fast') return; // дубль защиты 300 мс — молча
        toast(errorText({ message: status }, t));
      },
      onFlushed: () => {
        void qc.invalidateQueries({ queryKey: [WEEK_KEY] });
        void qc.invalidateQueries({ queryKey: [STATS_KEY] });
      },
    });
    const flush = () => void q.flush();
    const onVis = () => document.visibilityState === 'visible' && flush();
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVis);
    const iv = setInterval(flush, 15_000);
    flush();
    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(iv);
    };
  }, [uid, enabled, lang, qc]);
}

// ----- последние данные — на устройстве, чтобы «Чтение» открывалось и без сети (AC-25, AC-35) -----
function cacheGet<T>(key: string): T | undefined {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : undefined;
  } catch {
    return undefined;
  }
}
function cacheSet(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* приватный режим */
  }
}

/** Неделя ученика с сервера. userId — для карточки ученика у устаза (этап 2); без него — своя. */
export function useStudentWeek(userId?: string) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const own = !userId || userId === uid;
  const cacheKey = own && uid ? `kz.week.${uid}` : '';
  return useQuery({
    queryKey: [WEEK_KEY, userId ?? 'me', uid],
    enabled: Boolean(uid),
    initialData: () => (cacheKey ? cacheGet<StudentWeek>(cacheKey) : undefined),
    initialDataUpdatedAt: 0, // сразу перезагрузить с сервера
    refetchInterval: 60_000, // смена дня и части, норма на сегодня
    queryFn: async (): Promise<StudentWeek> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('student_week', userId ? { p_user: userId } : {});
      if (error) throw error;
      const w = { ...(data as Omit<StudentWeek, '_fetchedAt'>), _fetchedAt: startedAt };
      if (cacheKey) cacheSet(cacheKey, w);
      return w;
    },
  });
}

export function useStudentStats(userId?: string) {
  const { session } = useAuth();
  const uid = session?.user.id;
  return useQuery({
    queryKey: [STATS_KEY, userId ?? 'me', uid],
    enabled: Boolean(uid),
    queryFn: async (): Promise<StudentStats> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('student_stats', userId ? { p_user: userId } : {});
      if (error) throw error;
      return { ...(data as Omit<StudentStats, '_fetchedAt'>), _fetchedAt: startedAt };
    },
  });
}

/**
 * Неделя с учётом недоставленных нажатий. Отменённое и принятое сервером после загрузки недели — тоже учитывается,
 * пока неделя не перезагрузится. Чистая функция — проверяется в vitest.
 */
export function applyPending(w: StudentWeek, ops: readonly QueueOp[], now: number): StudentWeek {
  const today = dateKey(now);
  const parts = { A: { ...w.parts.A }, B: { ...w.parts.B } };
  const days = w.days.map((d) => ({ ...d }));
  for (const o of ops) {
    if (o.ackedAt && o.ackedAt <= w._fetchedAt) continue;
    if (o.kind !== 'page' || o.week !== w.week_start || !o.part) continue;
    const s = o.op === 'add' ? 1 : -1;
    const p = parts[o.part];
    p.count = Math.max(0, p.count + s);
    const k = dateKey(o.at);
    if (k === today) p.today = Math.max(0, p.today + s);
    else if (k < today) p.before_today = Math.max(0, p.before_today + s);
    const d = days.find((x) => x.date === k);
    if (d) {
      if (o.part === 'A') d.a = Math.max(0, d.a + s);
      else d.b = Math.max(0, d.b + s);
      d.any = Math.max(0, d.any + s);
    }
  }
  return { ...w, parts, days };
}

/** Своя неделя для «Чтения» и «Недели»: сервер + очередь; prune убирает из очереди то, что уже учтено. */
export function useMyWeek() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const week = useStudentWeek();
  const ops = useQueueOps(uid);
  const fetchedAt = week.data?._fetchedAt ?? 0;
  useEffect(() => {
    if (uid && fetchedAt) getQueue(uid).prune(fetchedAt);
  }, [uid, fetchedAt]);
  const data = useMemo(() => (week.data ? applyPending(week.data, ops, Date.now()) : undefined), [week.data, ops]);
  const pending = ops.filter((o) => !o.ackedAt).length;
  return { ...week, data, pending, uid };
}

/** +1 и отмена: запись в очередь с временем нажатия; отправка — useQueueRunner. */
export function enqueueRep(uid: string, op: 'add' | 'undo', week: string, part: 'A' | 'B') {
  getQueue(uid).enqueue({ id: newOpId(), op, kind: 'page', week, part, at: Date.now() });
}
