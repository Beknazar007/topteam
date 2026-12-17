import { useNavigate } from 'react-router-dom';
import { Spinner } from '../../components/ui/Spinner';
import { useMyWeek, useStudentStats } from '../../lib/api/reading';
import { useWeekRows } from '../../lib/api/group';
import { useAuth } from '../../lib/auth';
import { useT } from '../../lib/i18n';
import { weekRange } from '../../lib/hifz-week';
import { WeekView } from './WeekView';

/** «Неделя» (/week, AC-29): открывается кнопкой с «Чтения». Нажатие на карточку части — назад к чтению этой части. */
export function WeekPage() {
  const t = useT();
  const nav = useNavigate();
  const week = useMyWeek();
  const stats = useStudentStats();
  const { session } = useAuth();
  const rows = useWeekRows(session?.user.id);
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
