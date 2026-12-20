import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import type { useGroupProgressWeek } from '../../lib/api/progress';
import { hhmm, sortWeek, weekLabel, weekSummary } from '../../lib/group-progress';
import { fmt, useT } from '../../lib/i18n';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { WeekRow } from './WeekRow';

/**
 * Вид «Недели» «Прогресса группы» (student-progress AC-46): «‹ Неделя dd.mm – dd.mm ›», строка итога по статусам
 * (AC-49), порядок «Больше / Меньше всех» (тот же prefs.progressOrder, AC-50) и список строк с ячейками A и B.
 * Данные загружает ProgressPage: так переход «Недели» → «Части» знает, начался ли урок B (AC-52).
 */
export function WeekProgressView({
  q,
  pending,
  onWeek,
}: {
  q: ReturnType<typeof useGroupProgressWeek>;
  pending: number;
  onWeek: (week: string) => void;
}) {
  const t = useT();
  const nav = useNavigate();
  const { progressOrder } = usePrefs();
  const w = q.data;
  const rows = useMemo(() => (w ? sortWeek(w.students, progressOrder) : []), [w, progressOrder]);
  const failed = q.isError || q.fetchStatus === 'paused';
  const stale = Boolean(w && failed);

  if (!w) {
    return failed ? (
      <div className="card text-center" data-testid="progress-fail">
        <p className="mb-3">{t.progress.loadFail}</p>
        <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void q.refetch()}>
          {t.common.retry}
        </button>
      </div>
    ) : (
      <Spinner />
    );
  }

  const sum = weekSummary(w);
  return (
    <>
      <div className="mb-2 flex items-center gap-2" data-testid="week-switch">
        <button
          type="button"
          disabled={!w.prev}
          onClick={() => w.prev && onWeek(w.prev)}
          aria-label={t.progress.prevWeek}
          className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
          data-testid="week-prev"
        >
          ‹
        </button>
        <div className="num min-w-0 flex-1 truncate text-center text-[15px] font-extrabold" data-testid="week-label">
          {weekLabel(w.week_start, t.progress.week)}
        </div>
        <button
          type="button"
          disabled={!w.next}
          onClick={() => w.next && onWeek(w.next)}
          aria-label={t.progress.nextWeek}
          className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
          data-testid="week-next"
        >
          ›
        </button>
      </div>

      {(stale || pending > 0) && (
        <div className="mb-2 flex flex-wrap gap-2">
          {stale && (
            <span data-testid="progress-offline">
              <Chip kind="warn">{fmt(t.progress.offlineAt, { time: hhmm(w._fetchedAt) })}</Chip>
            </span>
          )}
          {pending > 0 && (
            <span data-testid="pending">
              <Chip kind="warn">{fmt(t.reading.pending, { n: pending })}</Chip>
            </span>
          )}
        </div>
      )}

      {/* Как в виде «Части»: «не назначал» — только если и учеников недели нет. У ученика со своей страницей
          данные есть и без страницы группы — их не прячем, иначе два вида показывали бы одну неделю по-разному. */}
      {w.students.length === 0 ? (
        <div className="card py-8 text-center font-bold" data-testid={w.group_assigned ? 'progress-empty' : 'week-nopage'}>
          {w.group_assigned ? t.progress.empty : t.progress.weekNoPage}
        </div>
      ) : (
        <>
          <div className="num mb-2 text-[15px] font-bold" data-testid="week-summary">
            {sum.started === 0 ? t.progress.weekRunning : fmt(t.progress.statusLine, sum)}
          </div>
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
          <ul className="grid grid-cols-1 gap-2" data-testid="week-list">
            {rows.map((s) => (
              <WeekRow key={s.user_id} s={s} onOpen={() => nav(`/progress/${s.user_id}`)} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
