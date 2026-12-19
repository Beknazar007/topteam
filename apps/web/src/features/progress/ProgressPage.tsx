import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { useGroupProgress } from '../../lib/api/progress';
import { useQueueOps } from '../../lib/api/reading';
import { useAuth } from '../../lib/auth';
import { dayLabel, hhmm, partLabel, resolveView, sortFor, summary, type ProgressView } from '../../lib/group-progress';
import { weekdayTime } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';
import { isStaff, useMe } from '../../lib/me';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { ProgressRow } from './ProgressRow';

type Sel = { week: string; part: 'A' | 'B' } | null;

/**
 * «Прогресс группы» (/progress, GP-3): переключатель части, лента дней с «Итог части», строка итога и список.
 * Это вкладка нижнего меню (вместо «Мусхафа»), поэтому кнопки «Назад» нет.
 * Один экран для ученика, устаза и владельца. Строка любого ученика открывает его прогресс за период /progress/:id
 * у всех ролей (student-progress AC-2, меняет GP-18 и GP-21): одногруппнику там видны только цифры.
 * Порядок «↓ Больше всех / ↑ Меньше всех» хранится на устройстве (prefs.progressOrder, AC-2c), по умолчанию — меньше всех.
 */
export function ProgressPage() {
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const { session } = useAuth();
  const uid = session?.user.id;
  const staff = isStaff(me.data?.role);
  const gid = me.data?.group?.id;
  const [sel, setSel] = useState<Sel>(null);
  const [picked, setPicked] = useState<ProgressView | null>(null);
  const { progressOrder } = usePrefs();
  const q = useGroupProgress(gid, sel);
  const ops = useQueueOps(staff ? undefined : uid);
  const pending = ops.filter((o) => !o.ackedAt).length;
  const p = q.data;
  const view = p ? resolveView(p, picked) : null;
  const rows = useMemo(() => (p && view ? sortFor(p.students, view, progressOrder) : []), [p, view, progressOrder]);
  const sum = p && view ? summary(p.students, view) : null;
  const dayT = { today: t.time.today, yesterday: t.progress.yesterday, days: t.time.days };
  // Нет сети (запрос на паузе) или сервер не ответил: на экране — сохранённые данные или «Не удалось загрузить» (GP-16)
  const failed = q.isError || q.fetchStatus === 'paused';
  const stale = Boolean(p && failed);

  // Выбранный чип (на уроке — «Итог части», он последний) прокручивается в видимую часть ленты: иначе на 390px
  // активный вид оказывается за краем экрана. Только по горизонтали ленты — страница не прыгает.
  const chipsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = chipsRef.current;
    const el = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !el) return;
    const left = el.offsetLeft - box.offsetLeft;
    if (left < box.scrollLeft || left + el.offsetWidth > box.scrollLeft + box.clientWidth) {
      box.scrollLeft = Math.max(0, left + el.offsetWidth - box.clientWidth + 8);
    }
  }, [view, p?.week_start, p?.part]);

  const goPart = (s: Sel) => {
    setSel(s);
    setPicked(null); // новая часть открывается на своём последнем дне или на итоге (GP-14)
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-2.5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-black leading-tight tracking-tight">{t.progress.title}</h1>
          <div className="text-sm text-muted">{t.progress.subtitle}</div>
        </div>
      </div>

      {!p ? (
        failed ? (
          <div className="card text-center" data-testid="progress-fail">
            <p className="mb-3">{t.progress.loadFail}</p>
            <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void q.refetch()}>
              {t.common.retry}
            </button>
          </div>
        ) : (
          <Spinner />
        )
      ) : (
        <>
          <div className="mb-2 flex items-center gap-2" data-testid="part-switch">
            <button
              type="button"
              disabled={!p.prev}
              onClick={() => p.prev && goPart(p.prev)}
              aria-label={t.progress.prev}
              className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
              data-testid="part-prev"
            >
              ‹
            </button>
            <div className="num min-w-0 flex-1 truncate text-center text-[15px] font-extrabold" data-testid="part-label">
              {partLabel(p, t.progress.part)}
            </div>
            <button
              type="button"
              disabled={!p.next}
              onClick={() => p.next && goPart(p.next)}
              aria-label={t.progress.next}
              className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
              data-testid="part-next"
            >
              ›
            </button>
          </div>

          {/* Лента дней прокручивается сама; страница по горизонтали — нет (GP-3) */}
          <div ref={chipsRef} className="-mx-1 mb-2 overflow-x-auto px-1 pb-1" data-testid="day-chips">
            <div className="flex w-max gap-2">
              {p.days.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setPicked(d)}
                  aria-pressed={view === d}
                  className={`min-h-11 min-w-11 whitespace-nowrap rounded-full border px-3.5 text-[14px] font-bold ${
                    view === d ? 'border-accent bg-accent text-onaccent' : 'border-line bg-surface text-text'
                  }`}
                  data-testid="day-chip"
                >
                  {dayLabel(d, p.today, dayT)}
                </button>
              ))}
              <button
                type="button"
                disabled={!p.lesson_done}
                onClick={() => setPicked('lesson')}
                aria-pressed={view === 'lesson'}
                className={`min-h-11 whitespace-nowrap rounded-full border px-3.5 text-[14px] font-bold disabled:opacity-45 ${
                  view === 'lesson' ? 'border-accent bg-accent text-onaccent' : 'border-line bg-surface text-text'
                }`}
                data-testid="lesson-chip"
              >
                {t.progress.lessonTotal}
              </button>
            </div>
          </div>
          {!p.lesson_done && (
            <p className="mb-2 text-[13px] text-muted" data-testid="lesson-soon">
              {fmt(t.progress.lessonSoon, { when: weekdayTime(p.lesson_at, t.time) })}
            </p>
          )}

          {(stale || pending > 0) && (
            <div className="mb-2 flex flex-wrap gap-2">
              {stale && (
                <span data-testid="progress-offline">
                  <Chip kind="warn">{fmt(t.progress.offlineAt, { time: hhmm(p._fetchedAt) })}</Chip>
                </span>
              )}
              {pending > 0 && (
                <span data-testid="pending">
                  <Chip kind="warn">{fmt(t.reading.pending, { n: pending })}</Chip>
                </span>
              )}
            </div>
          )}

          {p.students.length === 0 ? (
            <div className="card py-8 text-center font-bold" data-testid="progress-empty">
              {p.group_assigned ? t.progress.empty : t.reading.noPage}
            </div>
          ) : (
            <>
              {sum && (
                <div className="num mb-2 text-[15px] font-bold" data-testid="progress-summary">
                  {fmt(view === 'lesson' ? t.progress.reachedCount : t.progress.normDone, sum)}
                </div>
              )}
              <div className="mb-2">
                <Segmented
                  value={progressOrder}
                  onChange={(v) => savePrefs({ progressOrder: v })}
                  ariaLabel={t.progress.orderLabel}
                  testId="progress-order"
                  options={[
                    { value: 'most', label: t.progress.orderMost },
                    { value: 'least', label: t.progress.orderLeast },
                  ]}
                />
              </div>
              <ul className="grid grid-cols-1 gap-2" data-testid="progress-list">
                {rows.map((s, i) => (
                  <ProgressRow
                    key={s.user_id || `${s.name}-${i}`}
                    s={s}
                    view={view!}
                    dayText={view && view !== 'lesson' ? dayLabel(view, p.today, dayT) : ''}
                    onOpen={s.user_id ? () => nav(`/progress/${s.user_id}`) : undefined}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}
