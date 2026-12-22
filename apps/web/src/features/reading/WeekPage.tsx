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
import { PageHeader } from '../../components/ui/PageHeader';
import { IconButton } from '../../components/ui/IconButton';
import { BarsIcon, TrendIcon } from '../../components/ui/icons';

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
      {/* «Прогресс группы» (GP-1) и «Мой прогресс» (student-progress AC-1) — иконками в шапке (решение 2026-12-22):
          раньше две большие карточки над неделей */}
      <PageHeader
        title={t.week.title}
        sub={w && weekRange(w.week_start, t.time.days)}
        back={{ label: t.week.back, onClick: () => nav('/') }}
        right={
          <div className="flex flex-none gap-2">
            <IconButton label={t.progress.title} onClick={() => nav('/progress')} testid="progress-card">
              <BarsIcon />
            </IconButton>
            {session?.user.id && (
              <IconButton label={t.sprog.myTitle} onClick={() => nav(`/progress/${session.user.id}`)} testid="my-progress-card">
                <TrendIcon />
              </IconButton>
            )}
          </div>
        }
      />
      {/* «План группы» — первой карточкой, если план действует (student-progress AC-29) */}
      <PlanCard data={plan.data} userId={session?.user.id} />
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
