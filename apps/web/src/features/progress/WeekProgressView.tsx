import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { Spinner } from '../../components/ui/Spinner';
import type { useGroupProgressWeek } from '../../lib/api/progress';
import { catchUpHref, firstMissedPart } from '../../lib/catchup';
import { hhmm, sortWeek, weekRangeLabel, weekSummary } from '../../lib/group-progress';
import { fmt, useLang, useT } from '../../lib/i18n';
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
      {/* Как в Коране — справа налево: следующая неделя слева (‹), прошлая справа (›); решение 2026-12-22 */}
      <div className="mb-2 flex items-center gap-2" data-testid="week-switch">
        <button
          type="button"
          disabled={!w.next}
          onClick={() => w.next && onWeek(w.next)}
          aria-label={t.progress.nextWeek}
          className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
          data-testid="week-next"
        >
          ‹
        </button>
        <div className="num min-w-0 flex-1 truncate text-center text-[15px] font-extrabold" data-testid="week-label">
          {weekRangeLabel(w.week_start)}
        </div>
        <button
          type="button"
          disabled={!w.prev}
          onClick={() => w.prev && onWeek(w.prev)}
          aria-label={t.progress.prevWeek}
          className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
          data-testid="week-prev"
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
          <SummaryRow
            full={sum.started === 0 ? t.progress.weekRunning : fmt(t.progress.statusLineShort, sum)}
            tiny={sum.started === 0 ? null : fmt(t.progress.statusLineTiny, sum)}
            catchUp={
              missedPart
                ? { label: t.progress.catchUpShort, aria: fmt(t.progress.catchUpWeek, { range: weekRangeLabel(w.week_start) }), go: () => nav(catchUpHref(w.week_start, missedPart)) }
                : null
            }
          />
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

/**
 * Строка итога (AC-4) и справа «⏱ Дочитать» (AC-6). Кнопка не добавляет ряд: шапка «Недель» укладывается в 180px (AC-3).
 * Видимая «таблетка» нарисована подложкой за пределами кнопки (в зазор и в поле страницы), поэтому место в ряду
 * занимает только подпись: «✓ Вовремя 1 · ⏱ Позже 0 · ✗ Не дошли 3» и «⏱ Дочитать» помещаются в 358px одной строкой.
 * Если на ru полный итог рядом с кнопкой всё же не влезает (двузначные числа), показываем «✓ 12 · ⏱ 10 · ✗ 18»
 * с полным текстом для экранного диктора: AC-4 требует на ru одну строку. На ky AC-4 разрешает перенос — там итог
 * полный, а две строки с плотным интерлиньяжем (32px) занимают ровно высоту ряда кнопки, шапка остаётся ≤ 180px.
 */
function SummaryRow({ full, tiny, catchUp }: { full: string; tiny: string | null; catchUp: { label: string; aria: string; go: () => void } | null }) {
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  const lang = useLang();
  const watch = Boolean(catchUp && tiny) && lang === 'ru';

  useLayoutEffect(() => {
    if (!watch) return;
    // Ширину полного текста меряет невидимый образец в одну строку; при повороте экрана и смене шрифта — заново
    const check = () => setFits(!box.current || !probe.current || probe.current.offsetWidth <= box.current.clientWidth);
    check();
    if (typeof ResizeObserver === 'undefined' || !box.current) return;
    const ro = new ResizeObserver(check);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [watch, full]);

  const short = watch && !fits;
  return (
    <div className={`flex items-center ${catchUp ? 'mb-1.5 min-h-8 gap-2.5' : 'mb-2 gap-2'}`}>
      <div ref={box} className="relative min-w-0 flex-1">
        <div
          className={`num text-[13px] font-bold ${catchUp ? 'leading-tight' : 'leading-snug'}`}
          data-testid="week-summary"
          data-short={short ? '1' : undefined}
        >
          {short ? (
            <>
              <span aria-hidden>{tiny}</span>
              <span className="sr-only">{full}</span>
            </>
          ) : (
            full
          )}
        </div>
        {watch && (
          <span ref={probe} aria-hidden className="num pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap text-[13px] font-bold">
            {full}
          </span>
        )}
      </div>
      {catchUp && (
        <button
          type="button"
          onClick={catchUp.go}
          aria-label={catchUp.aria}
          className="relative -my-1.5 flex h-11 min-w-11 flex-none items-center justify-center text-[13px] font-bold text-gold"
          data-testid="catch-up-week"
        >
          {/* подложка шире подписи на 6px с каждой стороны: справа — в поле страницы (16px), слева — в зазор 10px */}
          <span aria-hidden className="absolute -inset-x-1.5 inset-y-1.5 rounded-full border border-gold/50 bg-gold/10" />
          <span className="relative whitespace-nowrap">{catchUp.label}</span>
        </button>
      )}
    </div>
  );
}
