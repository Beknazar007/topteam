import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { Spinner } from '../../components/ui/Spinner';
import type { useGroupProgressWeek } from '../../lib/api/progress';
import { catchUpHref, firstMissedPart } from '../../lib/catchup';
import { hhmm, sortWeek, weekRangeLabel, weekSummary } from '../../lib/group-progress';
import { fmt, useT } from '../../lib/i18n';
import { usePrefs } from '../../lib/prefs';
import { WeekRow } from './WeekRow';

/**
 * Вид «Недели» «Прогресса группы» (student-progress AC-46; компактно — progress-catchup AC-1…AC-6): «‹ dd.mm – dd.mm ›»
 * без слова «Неделя», короткая строка итога по статусам (AC-4) и список строк в одну линию. Порядок — кнопка в шапке
 * ProgressPage (AC-2). У ученика с частью «✗ Не дошёл» в прошлой неделе — кнопка «⏱ Дочитать» в строке итога (AC-6).
 * Данные загружает ProgressPage: так переход «Недели» → «Части» знает, начался ли урок B (AC-52).
 */
export function WeekProgressView({
  q,
  pending,
  onWeek,
  staff,
}: {
  q: ReturnType<typeof useGroupProgressWeek>;
  pending: number;
  onWeek: (week: string) => void;
  staff: boolean;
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
  // AC-6: только ученику, только на прошлой неделе (есть следующая) и только при своей части «✗ Не дошёл»
  const mine = w.students.find((s) => s.me);
  const missedPart = !staff && w.next && mine ? firstMissedPart(mine.parts) : null;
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
          {weekRangeLabel(w.week_start)}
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
          {/* AC-6 + AC-3: кнопка «Дочитать» — справа в строке итога, а не отдельным рядом над списком, иначе шапка
              ученика с долгом выходит за 180px. Ряд — 32px (видимая «таблетка»), зона нажатия 44px выходит по 6px
              вверх и вниз в отступы, не задевая «‹ ›» и первую строку. Итог рядом с кнопкой может уйти в две строки
              (ky, двузначные числа) — поэтому leading-tight и отступ 6px: шапка остаётся около 178px. */}
          <div className={`flex items-center gap-2 ${missedPart ? 'mb-1.5 min-h-8' : 'mb-2'}`}>
            <div className={`num min-w-0 flex-1 text-[13px] font-bold ${missedPart ? 'leading-tight' : 'leading-snug'}`} data-testid="week-summary">
              {sum.started === 0 ? t.progress.weekRunning : fmt(t.progress.statusLineShort, sum)}
            </div>
            {missedPart && (
              <button
                type="button"
                onClick={() => nav(catchUpHref(w.week_start, missedPart))}
                aria-label={fmt(t.progress.catchUpWeek, { range: weekRangeLabel(w.week_start) })}
                className="-my-1.5 flex h-11 min-w-11 flex-none items-center"
                data-testid="catch-up-week"
              >
                <span className="flex h-8 items-center whitespace-nowrap rounded-full border border-gold/50 bg-gold/10 px-3 text-[13px] font-bold text-gold">
                  {t.progress.catchUpShort}
                </span>
              </button>
            )}
          </div>
          <ul className="grid grid-cols-1 gap-1.5" data-testid="week-list">
            {rows.map((s) => (
              <WeekRow key={s.user_id} s={s} onOpen={() => nav(`/progress/${s.user_id}`)} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
