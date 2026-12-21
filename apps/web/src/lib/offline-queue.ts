// Офлайн-очередь нажатий +1 и отмен (AC-23, AC-25). Каждое нажатие сначала пишется на устройство
// (localStorage['kz.queue.<uid>']) с собственным id, затем пачкой уходит в RPC sync_reps.
// Сервер отбрасывает повторы по id (dup), поэтому повторная отправка после обрыва сети безопасна.
//
// Принятая сервером операция не удаляется сразу, а помечается ackedAt: счётчик на экране = данные сервера
// + операции, которых в этих данных ещё нет (не приняты или приняты после начала последней загрузки недели).
// Так число не «прыгает» назад между ответом sync_reps и перезагрузкой недели.

export type OpKind = 'page' | 'goal';
export interface QueueOp {
  id: string;
  op: 'add' | 'undo';
  kind: OpKind;
  week?: string;
  part?: 'A' | 'B';
  goal?: string;
  at: number; // мс эпохи, время нажатия
  ackedAt?: number;
  /** Сколько раз сервер ответил на операцию временной ошибкой (status 'error'). */
  tries?: number;
}
export interface OpResult {
  id: string;
  status: string;
}
/** Отправка пачки. Бросает исключение при сетевой ошибке / 5xx (повтор) или с кодом пакета (forbidden …). */
export type Sender = (ops: Omit<QueueOp, 'ackedAt'>[]) => Promise<{ results: OpResult[] }>;

/** Ответы, после которых операция считается доставленной. */
const ACCEPTED = new Set(['ok', 'dup', 'empty']);
/** Ошибки всего пакета: повтор не поможет, операции убираются. */
const FATAL = ['forbidden', 'too_many_ops', 'invalid_ops', 'not_authenticated'];
export const BATCH = 200;
/** Временная ошибка БД на одной операции (status 'error') — повтор, но не бесконечно (ревью этапа 1, м2в). */
export const MAX_TRIES = 5;

function errCode(e: unknown): string | null {
  const msg = (e as { message?: string } | null)?.message ?? '';
  return FATAL.find((c) => msg.includes(c)) ?? null;
}

export interface QueueOptions {
  onReject?: (status: string, op: QueueOp) => void;
  onFlushed?: () => void;
  now?: () => number;
  isOnline?: () => boolean;
}

export class OfflineQueue {
  private ops: QueueOp[];
  private listeners = new Set<() => void>();
  private inflight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;

  constructor(
    private key: string,
    private send: Sender,
    private opts: QueueOptions = {},
  ) {
    this.ops = this.read();
  }

  /** Обработчики ответа (тосты, перезагрузка недели) задаёт экран, который знает язык и кеш запросов. */
  configure(opts: QueueOptions) {
    this.opts = { ...this.opts, ...opts };
  }

  private now() {
    return this.opts.now?.() ?? Date.now();
  }
  private read(): QueueOp[] {
    try {
      const v = JSON.parse(localStorage.getItem(this.key) ?? '[]');
      return Array.isArray(v) ? v.filter((o) => o && typeof o.id === 'string' && (o.op === 'add' || o.op === 'undo')) : [];
    } catch {
      return [];
    }
  }
  private write() {
    try {
      localStorage.setItem(this.key, JSON.stringify(this.ops));
    } catch {
      /* приватный режим: очередь живёт в памяти */
    }
    // Новый массив — для useSyncExternalStore
    this.ops = [...this.ops];
    this.listeners.forEach((l) => l());
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.ops;

  /** Добавить операцию; повтор того же id игнорируется. Отправка — через 400 мс (несколько быстрых нажатий — одной пачкой). */
  enqueue(op: Omit<QueueOp, 'ackedAt'>) {
    if (this.ops.some((o) => o.id === op.id)) return;
    this.ops.push({ ...op });
    this.write();
    this.schedule(400);
  }

  /** Сколько нажатий ещё не доставлено (надпись «Не отправлено: n»). */
  pendingCount(): number {
    return this.ops.filter((o) => !o.ackedAt).length;
  }

  /**
   * Поправка к счётчику сервера: +1 за add, −1 за undo среди операций, которых нет в данных,
   * загруженных начиная с fetchedAt. match — какие операции считать (неделя и часть, фрагмент, день).
   */
  pendingDelta(match: (o: QueueOp) => boolean, fetchedAt = 0): number {
    let d = 0;
    for (const o of this.ops) {
      if (o.ackedAt && o.ackedAt <= fetchedAt) continue;
      if (match(o)) d += o.op === 'add' ? 1 : -1;
    }
    return d;
  }

  /**
   * Убрать доставленные операции, которые уже есть в данных, загруженных начиная с fetchedAt.
   * match — какие операции относятся к этим данным (страницы недели и фрагменты загружаются разными запросами).
   */
  prune(fetchedAt: number, match: (o: QueueOp) => boolean = () => true) {
    const before = this.ops.length;
    this.ops = this.ops.filter((o) => !o.ackedAt || o.ackedAt > fetchedAt || !match(o));
    if (this.ops.length !== before) this.write();
  }

  /**
   * Убрать доставленные операции, принятые сервером раньше cutoff (progress-catchup): prune идёт по неделе, и
   * операции недели, которую больше не открывали, иначе лежали бы в очереди вечно. Недоставленные не трогаются.
   */
  pruneAcked(cutoff: number) {
    const before = this.ops.length;
    this.ops = this.ops.filter((o) => !o.ackedAt || o.ackedAt > cutoff);
    if (this.ops.length !== before) this.write();
  }

  schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  /** Отправить недоставленное. Одновременно идёт только одна отправка. */
  flush(): Promise<void> {
    if (this.inflight) return this.inflight;
    if (this.opts.isOnline && !this.opts.isOnline()) return Promise.resolve();
    const batch = this.ops.filter((o) => !o.ackedAt).slice(0, BATCH);
    if (!batch.length) return Promise.resolve();
    this.inflight = (async () => {
      try {
        const { results } = await this.send(batch.map((o) => ({ ...o })));
        this.failures = 0;
        const byId = new Map(results.map((r) => [r.id, r.status]));
        const at = this.now();
        const rejected: [string, QueueOp][] = [];
        let retry = false;
        this.ops = this.ops.filter((o) => {
          const st = byId.get(o.id);
          if (st === undefined) return true;
          if (ACCEPTED.has(st)) {
            o.ackedAt = at;
            return true;
          }
          if (st === 'error') {
            o.tries = (o.tries ?? 0) + 1;
            if (o.tries < MAX_TRIES) {
              retry = true;
              return true;
            }
          }
          rejected.push([st, o]);
          return false;
        });
        this.write();
        if (retry) {
          // Сбой на сервере, а не отказ: нажатие остаётся в очереди, повтор с паузой
          this.failures++;
          this.schedule(Math.min(60_000, 2_000 * 2 ** (this.failures - 1)));
        }
        rejected.forEach(([st, o]) => this.opts.onReject?.(st, o));
        this.opts.onFlushed?.();
      } catch (e) {
        const code = errCode(e);
        if (code) {
          // Пакет не примут и при повторе (например, пользователь больше не ученик) — убираем, сообщаем
          const ids = new Set(batch.map((o) => o.id));
          this.ops = this.ops.filter((o) => !ids.has(o.id));
          this.write();
          batch.forEach((o) => this.opts.onReject?.(code, o));
        } else {
          // Нет сети или сервер недоступен — повтор с нарастающей паузой (2 с … 60 с)
          this.failures++;
          this.schedule(Math.min(60_000, 2_000 * 2 ** (this.failures - 1)));
        }
      } finally {
        this.inflight = null;
      }
      if (this.ops.some((o) => !o.ackedAt) && this.failures === 0) this.schedule(0);
    })();
    return this.inflight;
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
  }
}

/** uuid v4 для id нажатия: crypto.randomUUID, а в старых браузерах — из getRandomValues. */
export function newOpId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
