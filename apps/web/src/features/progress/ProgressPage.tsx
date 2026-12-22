import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { Segmented } from '../../components/ui/Segmented';
import { OrderButton } from './OrderButton';
import { Spinner } from '../../components/ui/Spinner';
import { useGroupProgress, useGroupProgressWeek } from '../../lib/api/progress';
import { useQueueOps } from '../../lib/api/reading';
import { useAuth } from '../../lib/auth';
import { dayLabel, hhmm, lessonSummary, partLabel, partToWeek, resolveView, sortFor, summary, weekToPart, type ProgressView } from '../../lib/group-progress';
import { weekdayTime } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';
import { isStaff, useMe } from '../../lib/me';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { ProgressRow } from './ProgressRow';
import { WeekProgressView } from './WeekProgressView';
import { PageHeader } from '../../components/ui/PageHeader';

type Sel = { week: string; part: 'A' | 'B' } | null;

/**
 * «Прогресс группы» (/progress, GP-3): переключатель части, лента дней с «Итог части», строка итога и список.
 * Это вкладка нижнего меню (вместо «Мусхафа»), поэтому кнопки «Назад» нет.
 * Один экран для ученика, устаза и владельца. Строка любого ученика открывает его прогресс за период /progress/:id
 * у всех ролей (student-progress AC-2, меняет GP-18 и GP-21): одногруппнику там видны только цифры.
 * Порядок «↓ Больше всех / ↑ Меньше всех» хранится на устройстве (prefs.progressOrder, AC-2c), по умолчанию — меньше всех.
 * Вид «Части / Недели» — тоже на устройстве (prefs.progressView, AC-45); переход между видами сохраняет неделю (AC-52).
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
  const [weekSel, setWeekSel] = useState<string | null>(null);
  const { progressOrder, progressView } = usePrefs();
  const weeks = progressView === 'weeks';
  // Запрос идёт только у видимого вида: невидимый не дёргает сервер раз в минуту
  const q = useGroupProgress(gid, sel, !weeks);
  const qw = useGroupProgressWeek(gid, weekSel, weeks);
  const ops = useQueueOps(staff ? undefined : uid);
  const pending = ops.filter((o) => !o.ackedAt).length;
  const p = q.data;
  const view = p ? resolveView(p, picked) : null;
  const rows = useMemo(() => (p && view ? sortFor(p.students, view, progressOrder) : []), [p, view, progressOrder]);
  const sum = p && view && view !== 'lesson' ? summary(p.students, view) : null;
  // «Итог части» — строка статусов (AC-47, AC-49) вместо «Дошли до цели»
  const lsum = p && view === 'lesson' ? lessonSummary(p.students) : null;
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

  // AC-52: «Части» → «Недели» — неделя выбранной части; «Недели» → «Части» — часть B этой недели, если её урок
  // начался, иначе A. Пока данных нет — вид по умолчанию на сервере.
  const switchView = (v: 'parts' | 'weeks') => {
    if (v === progressView) return;
    if (v === 'weeks') setWeekSel(p ? partToWeek(p) : null);
    else goPart(qw.data ? weekToPart(qw.data) : null);
    savePrefs({ progressView: v });
  };

  // AC-2a: кнопка порядка видна, когда виден список
  const listShown = weeks ? (qw.data?.students.length ?? 0) > 0 : (p?.students.length ?? 0) > 0;

  return (
    <>
      {/* progress-catchup AC-1: заголовок без подзаголовка, «Части | Недели» и кнопка порядка — один ряд 44px.
          Шапка общая для всех экранов (24px, решение 2026-12-22) */}
      <PageHeader title={t.progress.title} titleTestId="progress-title" />
      <div className="mb-2 flex items-center gap-2" data-testid="progress-head">
        <div className="min-w-0 flex-1">
          <Segmented
            compact
            value={progressView}
            onChange={switchView}
            ariaLabel={t.progress.viewLabel}
            testId="progress-view"
            options={[
              { value: 'parts', label: t.progress.viewParts },
              { value: 'weeks', label: t.progress.viewWeeks },
            ]}
          />
        </div>
        {listShown && <OrderButton />}
      </div>

      {weeks ? (
        <WeekProgressView q={qw} pending={pending} onWeek={setWeekSel} staff={staff} />
      ) : !p ? (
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
          <div ref={chipsRef} className="-mx-1 mb-1.5 overflow-x-auto px-1 pb-1" data-testid="day-chips">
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
                className={`inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[14px] font-bold disabled:border-dashed disabled:bg-transparent disabled:text-muted ${
                  view === 'lesson' ? 'border-accent bg-accent text-onaccent' : 'border-line bg-surface text-text'
                }`}
                data-testid="lesson-chip"
              >
                {/* До урока — замок: итог откроется с началом урока (ревью дизайна 2026-12-22) */}
                {!p.lesson_done && (
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden>
                    <rect x="5" y="11" width="14" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 018 0v4" />
                  </svg>
                )}
                {t.progress.lessonTotal}
              </button>
            </div>
          </div>
          {!p.lesson_done && (
            <p className="mb-1.5 text-[13px] leading-snug text-muted" data-testid="lesson-soon">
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
              {/* AC-4: строка итога 13px в одну строку; порядок — кнопка в шапке (AC-2) */}
              {sum && (
                <div className="num mb-2 text-[13px] font-bold leading-snug" data-testid="progress-summary">
                  {fmt(t.progress.normDone, sum)}
                </div>
              )}
              {lsum && (
                <div className="num mb-2 text-[13px] font-bold leading-snug" data-testid="progress-summary">
                  {fmt(t.progress.statusLineShort, lsum)}
                </div>
              )}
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
