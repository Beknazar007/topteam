import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { useStudentProgress, type StudentProgress } from '../../lib/api/student-progress';
import { hhmm } from '../../lib/group-progress';
import { dateKey } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';
import { isStaff, useMe } from '../../lib/me';
import { canNext, canPrev, defaultPeriod, loadPeriod, periodLabel, savePeriod, shiftPeriod, type Period, type Preset } from '../../lib/period';
import { PeriodSheet } from './PeriodSheet';
import { ProgressChart } from './ProgressChart';
import { ProgressTasks } from './ProgressTasks';
import { PlanBlock } from '../plan/PlanCard';
import { useGroupPlan } from '../../lib/api/plan';

/**
 * Прогресс ученика за период (/progress/:id, specs/student-progress.md AC-4…AC-17): неделя, календарный месяц или
 * свои даты; плитки итогов, график и — только себе, устазу и владельцу — «Задания за период».
 * Открывают все участники группы (строка «Прогресса группы», карточка «Мой прогресс», кнопка в карточке ученика);
 * права и набор полей решает RPC student_progress, кнопок действий (+1, «Сдал», «Своя страница») здесь нет.
 */
export function StudentProgressPage() {
  const { id = '' } = useParams();
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const staff = isStaff(me.data?.role);
  // «Сегодня» по Бишкеку: часовой пояс телефона не важен
  const today = dateKey(Date.now());
  const [period, setPeriodState] = useState<Period>(() => loadPeriod(today));
  const [sheet, setSheet] = useState(false);
  const setPeriod = (p: Period) => {
    setPeriodState(p);
    savePeriod(p);
  };
  const q = useStudentProgress(id, period.from, period.to);
  const plan = useGroupPlan(me.data?.group?.id);
  const p = q.data;
  const code = (q.error as Error | null)?.message ?? '';
  const denied = /forbidden|not_a_student/.test(code);
  const failed = q.isError || q.fetchStatus === 'paused';

  // «← Назад» — туда, откуда пришли; по прямой ссылке истории нет — на «Прогресс группы» (AC-4)
  const goBack = () => ((window.history.state as { idx?: number } | null)?.idx ? nav(-1) : nav('/progress'));
  const pickPreset = (v: Preset) => {
    if (v === 'custom') setSheet(true);
    else setPeriod(defaultPeriod(v, today));
  };
  const title = p ? (p.me ? t.sprog.myTitle : fmt(t.sprog.titleOf, { name: p.name })) : t.sprog.forPeriod;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex h-11 flex-none items-center gap-1 rounded-full border border-line bg-surface px-4 text-sm font-bold text-gold"
          data-testid="sprog-back"
        >
          ← {t.sprog.back}
        </button>
        {staff && (
          <button
            type="button"
            onClick={() => nav(`/students/${id}`)}
            className="inline-flex h-11 min-w-0 flex-none items-center rounded-full border border-line bg-surface px-4 text-sm font-bold"
            data-testid="sprog-card"
          >
            {t.sprog.card}
          </button>
        )}
      </div>
      <h1 className="mb-3 truncate text-[26px] font-black leading-tight tracking-tight" data-testid="sprog-title">
        {title}
      </h1>

      {denied ? (
        <div className="card py-8 text-center font-bold" data-testid="sprog-denied">
          {t.sprog.notFound}
        </div>
      ) : (
        <>
          <div className="mb-2">
            <Segmented
              value={period.preset}
              onChange={pickPreset}
              testId="sprog-preset"
              options={[
                { value: 'week', label: t.sprog.presetWeek },
                { value: 'month', label: t.sprog.presetMonth },
                { value: 'custom', label: t.sprog.presetCustom },
              ]}
            />
          </div>
          <div className="mb-3 flex items-center gap-2" data-testid="sprog-period">
            <button
              type="button"
              disabled={!canPrev(period, today)}
              onClick={() => setPeriod(shiftPeriod(period, -1, today))}
              aria-label={t.sprog.prev}
              className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
              data-testid="sprog-prev"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => setSheet(true)}
              aria-label={t.sprog.pick}
              className="num min-h-11 min-w-0 flex-1 truncate rounded-full text-center text-[15px] font-extrabold"
              data-testid="sprog-label"
            >
              {periodLabel(period, t.sprog.months)}
            </button>
            <button
              type="button"
              disabled={!canNext(period, today)}
              onClick={() => setPeriod(shiftPeriod(period, 1, today))}
              aria-label={t.sprog.next}
              className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
              data-testid="sprog-next"
            >
              ›
            </button>
          </div>

          {!p ? (
            failed ? (
              <div className="card text-center" data-testid="sprog-fail">
                <p className="mb-3">{t.sprog.loadFail}</p>
                <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void q.refetch()}>
                  {t.common.retry}
                </button>
              </div>
            ) : (
              <Spinner />
            )
          ) : (
            <>
              {failed && (
                <div className="mb-2" data-testid="sprog-offline">
                  <Chip kind="warn">{fmt(t.sprog.offlineAt, { time: hhmm(p._fetchedAt) })}</Chip>
                </div>
              )}
              <Tiles p={p} />
              <ProgressChart chart={p.chart} />
              {p.full && p.tasks && <ProgressTasks tasks={p.tasks} />}
              {/* «План группы» этого ученика — только цифры, видят все участники (AC-31) */}
              <PlanBlock data={plan.data} studentId={id} />
            </>
          )}
        </>
      )}
      {sheet && (
        <PeriodSheet
          open
          initial={period}
          today={today}
          onClose={() => setSheet(false)}
          onApply={(np) => {
            setPeriod(np);
            setSheet(false);
          }}
        />
      )}
    </>
  );
}

/** Плитки итогов сеткой в 2 колонки (AC-8): числа до 99 999 помещаются, подписи переносятся. */
function Tiles({ p }: { p: StudentProgress }) {
  const t = useT();
  const items: [string, string, string][] = [
    ['pages', t.sprog.pageReads, String(p.page_reads)],
    ['goals', t.sprog.goalReads, String(p.goal_reads)],
    ['days', t.sprog.daysRead, fmt(t.sprog.ofN, { k: p.days_read, n: p.days_total })],
    ['ontime', t.sprog.partsOnTime, fmt(t.sprog.ofN, { k: p.parts_on_time, n: p.parts_total })],
    ['passed', t.sprog.passed, fmt(t.sprog.ofN, { k: p.parts_passed, n: p.parts_total })],
    ['ayahs', t.sprog.newAyahs, String(p.new_ayahs)],
  ];
  return (
    <div className="mb-3 grid grid-cols-2 gap-2" data-testid="sprog-tiles">
      {items.map(([k, label, value]) => (
        <div key={k} className="card min-w-0 p-3" data-testid={`tile-${k}`}>
          <div className="text-[13px] leading-tight text-muted">{label}</div>
          <div className="num mt-1 break-words text-[22px] font-black leading-tight">{value}</div>
        </div>
      ))}
      <div className="card col-span-2 min-w-0 p-3" data-testid="tile-marks">
        <div className="text-[13px] leading-tight text-muted">{t.sprog.marks}</div>
        <div className="num mt-1 break-words text-[17px] font-extrabold">{fmt(t.sprog.marksLine, { e: p.marks_new, f: p.marks_fixed })}</div>
      </div>
    </div>
  );
}
