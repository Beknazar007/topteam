import { useNavigate } from 'react-router-dom';
import { Spinner } from '../../components/ui/Spinner';
import { useMyWeek, useStudentStats } from '../../lib/api/reading';
import { useWeekRows } from '../../lib/api/group';
import { useAuth } from '../../lib/auth';
import { useT } from '../../lib/i18n';
import { weekRange } from '../../lib/hifz-week';
import { WeekView } from './WeekView';
import { PlanCard } from '../plan/PlanCard';
import { useGroupPlan } from '../../lib/api/plan';
import { useMe } from '../../lib/me';

/** «Неделя» (/week, AC-29): открывается кнопкой с «Чтения». Нажатие на карточку части — назад к чтению этой части. */
export function WeekPage() {
  const t = useT();
  const nav = useNavigate();
  const week = useMyWeek();
  const stats = useStudentStats();
  const { session } = useAuth();
  const rows = useWeekRows(session?.user.id);
  const me = useMe();
  const plan = useGroupPlan(me.data?.group?.id);
  const w = week.data;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-2.5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-black leading-tight tracking-tight">{t.week.title}</h1>
          {w && <div className="num text-sm text-muted">{weekRange(w.week_start, t.time.days)}</div>}
        </div>
        <button type="button" onClick={() => nav('/')} className="h-11 rounded-full border border-line bg-surface px-4 text-sm font-bold text-gold">
          {t.week.back}
        </button>
      </div>
      {/* «План группы» — первой карточкой, если план действует (student-progress AC-29) */}
      <PlanCard data={plan.data} userId={session?.user.id} />
      {/* «Прогресс группы» (GP-1): кто сколько прочитал в группе */}
      <button
        type="button"
        onClick={() => nav('/progress')}
        className="card mb-3 flex min-h-14 w-full items-center gap-3 p-3.5 text-left"
        data-testid="progress-card"
      >
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[16px]">{t.progress.title}</b>
          <span className="block truncate text-[13px] text-muted">{t.progress.subtitle}</span>
        </span>
        <span className="flex-none text-2xl font-black text-gold" aria-hidden>
          ›
        </span>
      </button>
      {/* «Мой прогресс» — сразу под «Прогрессом группы» (student-progress AC-1): неделя, месяц или свои даты */}
      {session?.user.id && (
        <button
          type="button"
          onClick={() => nav(`/progress/${session.user.id}`)}
          className="card mb-3 flex min-h-14 w-full items-center gap-3 p-3.5 text-left"
          data-testid="my-progress-card"
        >
          <span className="min-w-0 flex-1">
            <b className="block truncate text-[16px]">{t.sprog.myTitle}</b>
            <span className="block truncate text-[13px] text-muted">{t.sprog.myHint}</span>
          </span>
          <span className="flex-none text-2xl font-black text-gold" aria-hidden>
            ›
          </span>
        </button>
      )}
      {!w ? (
        week.isError ? (
          <div className="card text-center">{t.reading.loadFail}</div>
        ) : (
          <Spinner />
        )
      ) : !w.assigned ? (
        <div className="card py-8 text-center font-bold">{t.reading.noPage}</div>
      ) : (
        <WeekView week={w} stats={stats.data} weekRows={rows.data} now={Date.now()} onOpenPart={(p) => nav('/', { state: { part: p } })} />
      )}
    </>
  );
}
