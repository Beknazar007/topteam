// Данные чтения ученика: неделя (student_week), итоги (student_stats) и нажатия +1 / отмена через офлайн-очередь.
// Счётчик на экране = данные сервера + недоставленные нажатия (AC-23: растёт сразу, без ожидания сети; AC-25).
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, errorText } from '../supabase';
import { useAuth } from '../auth';
import { DICTS, useLang } from '../i18n';
import { toast } from '../toast';
import { addDays, dateKey, nextPages, partBounds, weekAt, type Lessons } from '../hifz-week';
import { newOpId, OfflineQueue, type QueueOp } from '../offline-queue';
import type { PartStatus } from '../group-progress';
import type { ReadingWeeks } from '../catchup';

export interface PartStats {
  from: number; // мс эпохи: начало части (урок)
  to: number; // урок, к которому сдаётся часть
  count: number;
  on_time: number;
  before_today: number;
  today: number;
  /** Только прошлая неделя (student_week_at, progress-catchup AC-9): статус части и день «дошёл». */
  status?: PartStatus;
  reached_on?: string | null;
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
  /** Своя страница на эту неделю (исключение из страницы группы). */
  personal?: boolean;
  /** Страница группы этой недели (null — у группы нет страницы); основа следующих недель для rollWeek. */
  group_page_a?: number | null;
  group_page_b?: number | null;
  reps: number;
  lesson_sun: string;
  lesson_thu: string;
  parts: { A: PartStats; B: PartStats };
  days: DayStats[];
  verdicts: { a_passed: boolean | null; a_comment: string | null; b_passed: boolean | null; b_comment: string | null };
  server_now: number;
  /** true — неделя построена на устройстве (урок прошёл, а сервер недоступен), см. rollWeek. */
  _local?: boolean;
  /** true — прошлая неделя для дочитывания (student_week_at, progress-catchup AC-9). */
  past?: boolean;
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
  /** progress-catchup AC-17: статус каждой части; у импортированной недели и в старом кеше — нет (тогда чип on_time). */
  imported?: boolean;
  a_status?: PartStatus | null;
  b_status?: PartStatus | null;
  a_reached_on?: string | null;
  b_reached_on?: string | null;
}
export interface StudentStats {
  streak: number;
  total: number;
  today_total: number;
  weeks_on_time: number;
  past_weeks: PastWeek[];
  activity: { date: string; n: number }[];
  /** Этап 4 (AC-61): уникальные аяты сданных фрагментов, полностью выученные суры, сданные фрагменты (новые сверху). */
  learned_ayahs?: number;
  learned_surahs?: number;
  passed_goals?: { id: string; surah: number; surah_name: string; ayah_from: number; ayah_to: number; verdict_at: string }[];
  _fetchedAt: number;
}

const WEEK_KEY = 'student_week';
const STATS_KEY = 'student_stats';
const WEEKS_KEY = 'student_reading_weeks';
const WEEK_AT_KEY = 'student_week_at';
/** Доставленные операции старше суток убираются из очереди: недели, которые больше не открывали, не копят хвост. */
const ACKED_TTL = 24 * 3_600_000;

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
      onReject: (status, op) => {
        if (status === 'too_fast') return; // дубль защиты 300 мс — молча
        // Нажатие в прошлую неделю, где у ученика не было страницы (progress-catchup AC-12) — понятный тост
        const cur = cacheGet<StudentWeek>(`kz.week.${uid}`)?.week_start;
        if (status === 'no_page' && op.kind === 'page' && op.week && cur && op.week < cur) return void toast(t.reading.noPastPage);
        toast(errorText({ message: status }, t));
      },
      onFlushed: () => {
        // Фрагменты заучивания (этап 4) — те же нажатия, счётчики в student_goals / goal_detail;
        // group_progress(_week) — своя строка в «Прогрессе группы» (части и недели) после отправки нажатий (GP-16);
        // student_week_at / student_reading_weeks — прошлая неделя на «Чтении» (progress-catchup AC-14)
        for (const k of [WEEK_KEY, STATS_KEY, WEEK_AT_KEY, WEEKS_KEY, 'student_goals', 'goal_detail', 'group_progress', 'group_progress_week', 'student_progress'])
          void qc.invalidateQueries({ queryKey: [k] });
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

/**
 * Неделя на устройстве, если воскресный урок уже прошёл, а свежей недели с сервера нет (нет сети) — как weekKeyAt и
 * pagesFor в reference. Без этого нажатия +1 уходили бы в старую неделю, и сервер отклонял их с invalid_week (ревью
 * этапа 1, №1, AC-25). Страницы — по правилу ensure_group_week (group-page): +2 за каждую неделю от страницы группы;
 * своя страница ученика действует только свою неделю, «Не сдал» сдвиг не останавливает. У группы нет страницы — нет и
 * у ученика. Цель — прежняя, счётчики — 0 (плюс очередь через applyPending). Сервер посчитает ту же неделю.
 */
export function rollWeek(w: StudentWeek, now: number): StudentWeek {
  if (now < w.parts.B.to) return w;
  const L: Lessons = { sun: w.lesson_sun, thu: w.lesson_thu };
  const week = weekAt(now, L);
  if (week <= w.week_start) return w;
  // Кеш до group-page (без group_page_a) — от своей страницы, как сервер выводил раньше без «Не сдал»
  let a: number | null = w.group_page_a !== undefined ? w.group_page_a : w.assigned ? w.page_a : null;
  let b: number | null = null;
  if (a !== null) {
    for (let k = w.week_start; k < week; k = addDays(k, 7)) ({ a, b } = nextPages(a!));
  }
  const part = (p: 'A' | 'B') => ({ ...partBounds(week, p, L), count: 0, on_time: 0, before_today: 0, today: 0 });
  return {
    ...w,
    week_start: week,
    assigned: a !== null,
    page_a: a,
    page_b: b,
    personal: false,
    group_page_a: a,
    group_page_b: b,
    parts: { A: part('A'), B: part('B') },
    days: Array.from({ length: 8 }, (_, i) => ({ date: addDays(week, i), a: 0, b: 0, any: 0 })),
    verdicts: { a_passed: null, a_comment: null, b_passed: null, b_comment: null },
    _local: true,
  };
}

/**
 * Своя неделя для «Чтения» и «Недели»: сервер + очередь; prune убирает из очереди то, что уже учтено.
 * now — время экрана (обновляется раз в 30 с): после воскресного урока без сети неделя строится на устройстве.
 */
export function useMyWeek(now: number = Date.now()) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const week = useStudentWeek();
  const ops = useQueueOps(uid);
  const fetchedAt = week.data?._fetchedAt ?? 0;
  const weekStart = week.data?.week_start;
  useEffect(() => {
    if (!uid || !fetchedAt) return;
    // Только операции этой недели: нажатия прошлой недели учтёт её собственная загрузка (progress-catchup AC-14),
    // иначе счётчик прошлой недели на миг падал бы до перезагрузки её данных
    const q = getQueue(uid);
    q.prune(fetchedAt, (o) => o.kind === 'page' && o.week === weekStart);
    q.pruneAcked(Date.now() - ACKED_TTL);
  }, [uid, fetchedAt, weekStart]);
  const data = useMemo(() => (week.data ? applyPending(rollWeek(week.data, now), ops, now) : undefined), [week.data, ops, now]);
  const pending = ops.filter((o) => !o.ackedAt).length;
  return { ...week, data, pending, uid };
}

/** +1 и отмена: запись в очередь с временем нажатия; отправка — useQueueRunner. */
export function enqueueRep(uid: string, op: 'add' | 'undo', week: string, part: 'A' | 'B') {
  getQueue(uid).enqueue({ id: newOpId(), op, kind: 'page', week, part, at: Date.now() });
}

// ===== progress-catchup: прошлые недели на «Чтении» (AC-8, AC-9, AC-14) =====

/** Коды ответа, при которых прошлую неделю открыть нельзя: повтор запроса не поможет. */
export const PAST_WEEK_CODES = ['no_page', 'invalid_week', 'bad_week', 'forbidden', 'not_a_student'];
const isCode = (e: unknown) => PAST_WEEK_CODES.some((c) => ((e as { message?: string } | null)?.message ?? '').includes(c));
/** Сколько прошлых недель держать на устройстве для открытия без сети. */
export const MAX_WEEK_AT_CACHE = 8;

/** Недели ученика для «‹ неделя ›». Грузится, только когда нужна (раскрыты части или открыта ссылка ?week). */
export function useReadingWeeks(enabled: boolean) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const cacheKey = uid ? `kz.weeks.${uid}` : '';
  return useQuery({
    queryKey: [WEEKS_KEY, uid],
    enabled: Boolean(uid) && enabled,
    initialData: () => (cacheKey ? cacheGet<ReadingWeeks>(cacheKey) : undefined),
    initialDataUpdatedAt: 0,
    queryFn: async (): Promise<ReadingWeeks> => {
      const { data, error } = await supabase.rpc('student_reading_weeks');
      if (error) throw error;
      if (cacheKey) cacheSet(cacheKey, data);
      return data as ReadingWeeks;
    },
  });
}

/** Оставить на устройстве не больше max прошлых недель (новые — по дате недели). */
export function trimWeekAtCache(uid: string, max = MAX_WEEK_AT_CACHE) {
  try {
    const prefix = `kz.weekat.${uid}.`;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix)) keys.push(k);
    }
    keys.sort().reverse().slice(max).forEach((k) => localStorage.removeItem(k));
  } catch {
    /* приватный режим */
  }
}

/** Прошлая неделя ученика с сервера (student_week_at); без сети — последняя загруженная на этом устройстве. */
export function useStudentWeekAt(week: string | null) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const cacheKey = uid && week ? `kz.weekat.${uid}.${week}` : '';
  return useQuery({
    queryKey: [WEEK_AT_KEY, week, uid],
    enabled: Boolean(uid && week),
    initialData: () => (cacheKey ? cacheGet<StudentWeek>(cacheKey) : undefined),
    initialDataUpdatedAt: 0,
    retry: (n, e) => !isCode(e) && n < 2,
    queryFn: async (): Promise<StudentWeek> => {
      const startedAt = Date.now();
      const { data, error } = await supabase.rpc('student_week_at', { p_week: week });
      if (error) throw error;
      const w = { ...(data as Omit<StudentWeek, '_fetchedAt'>), _fetchedAt: startedAt };
      if (cacheKey) {
        cacheSet(cacheKey, w);
        trimWeekAtCache(uid!);
      }
      return w;
    },
  });
}

/** Прошлая неделя для «Чтения»: сервер + недоставленные нажатия этой недели (не других, AC-14). */
export function usePastWeek(week: string | null, now: number = Date.now()) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const q = useStudentWeekAt(week);
  const ops = useQueueOps(uid);
  const fetchedAt = q.data?._fetchedAt ?? 0;
  useEffect(() => {
    if (uid && fetchedAt && week) getQueue(uid).prune(fetchedAt, (o) => o.kind === 'page' && o.week === week);
  }, [uid, fetchedAt, week]);
  const data = useMemo(() => (q.data && q.data.week_start === week ? applyPending(q.data, ops, now) : undefined), [q.data, ops, now, week]);
  return { ...q, data, codeError: q.isError && isCode(q.error) ? ((q.error as { message?: string }).message ?? '') : null };
}
