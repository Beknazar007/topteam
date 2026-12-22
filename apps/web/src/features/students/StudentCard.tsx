import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Avatar } from '../../components/ui/Avatar';
import { Chip } from '../../components/ui/Chip';
import { Spinner } from '../../components/ui/Spinner';
import { logCardOpen, useGroupPage, useGroupStudents, useWeekRows } from '../../lib/api/group';
import { useStudentStats, useStudentWeek } from '../../lib/api/reading';
import { fmt, useT } from '../../lib/i18n';
import { weekRange, type Part } from '../../lib/hifz-week';
import { useMe } from '../../lib/me';
import { useNow } from '../../lib/use-now';
import { WeekView } from '../reading/WeekView';
import { AssignSheet } from './AssignSheet';
import { GoalSheet } from './GoalSheet';
import { VerdictBlock } from './VerdictBlock';
import { StudentErrors } from './StudentErrors';
import { StudentGoals } from './StudentGoals';
import { BackButton } from '../../components/ui/PageHeader';
import { IconButton } from '../../components/ui/IconButton';
import { EditIcon, FlagIcon, TargetIcon, TrendIcon } from '../../components/ui/icons';

/**
 * Карточка ученика (/students/:id, AC-12): «Неделя» ученика только для чтения (без +1 — AC-19), «Своя страница»
 * (исключение из страницы группы на эту неделю, «Как у группы» — в той же шторке),
 * «Цель ученика», «Ошибки (n)» (AC-18), блок «Сдача» (над «Неделей»), блок «Заучивание» (AC-58).
 */
export function StudentCard() {
  const { id = '' } = useParams();
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const gid = me.data?.group?.id;
  const list = useGroupStudents(gid);
  const gp = useGroupPage(gid);
  const week = useStudentWeek(id);
  const stats = useStudentStats(id);
  const rows = useWeekRows(id);
  const now = useNow();
  const [sheet, setSheet] = useState<'page' | 'goal' | null>(null);
  const [errs, setErrs] = useState(false);
  const row = list.data?.find((r) => r.user_id === id);
  const uid = me.data?.profile.id;

  // Метрика 4 спеки: доля учеников, чью карточку устаз открыл за неделю. Ошибка записи не мешает работе.
  useEffect(() => {
    if (uid && id) void logCardOpen(uid, id).catch(() => {});
  }, [uid, id]);

  const back = <BackButton to="/students" label={t.card.back} className="mb-3" />;
  if (!gid) return null;
  if (list.data && !row) {
    return (
      <>
        {back}
        <div className="card py-8 text-center font-bold">{t.card.notFound}</div>
      </>
    );
  }
  const w = week.data;
  const partNow: Part = w && now >= w.parts.A.to ? 'B' : 'A';

  return (
    <>
      {/* Общая шапка (components/ui/PageHeader): «‹» слева в одном ряду с именем */}
      <div className="mb-4 flex items-center gap-2.5">
        <BackButton to="/students" label={t.card.back} />
        <Avatar name={row?.name ?? '…'} url={row?.avatar} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[24px] font-black leading-tight tracking-tight">{row?.name ?? ''}</h1>
          {w && <div className="num text-sm text-muted">{weekRange(w.week_start, t.time.days)}</div>}
          {row?.personal && (
            <div className="mt-1" data-testid="card-own-page">
              <Chip kind="neutral">{t.card.ownNow}</Chip>
            </div>
          )}
        </div>
      </div>

      {/* Действия — ряд иконок с короткой подписью (решение 2026-12-22): раньше четыре большие кнопки на пол-экрана */}
      {row && (
        <div className="card mb-4 flex justify-around gap-1 px-2 py-3">
          <IconButton label={t.card.changePage} caption={t.card.pageShort} onClick={() => setSheet('page')} testid="card-page">
            <EditIcon />
          </IconButton>
          <IconButton label={`${t.card.goal} · ${row.reps}`} caption={`${t.card.goalShort} ${row.reps}`} onClick={() => setSheet('goal')} testid="card-goal">
            <TargetIcon />
          </IconButton>
          <IconButton
            label={fmt(t.errors.count, { n: row.open_marks ?? 0 })}
            caption={fmt(t.errors.count, { n: row.open_marks ?? 0 })}
            pressed={errs}
            tone={(row.open_marks ?? 0) > 0 ? 'danger' : 'default'}
            onClick={() => setErrs((v) => !v)}
            testid="card-errors"
          >
            <FlagIcon />
          </IconButton>
          {/* Прогресс за неделю, месяц или свои даты (student-progress AC-3) */}
          <IconButton label={t.sprog.forPeriod} caption={t.card.progressShort} onClick={() => nav(`/progress/${id}`)} testid="card-progress">
            <TrendIcon />
          </IconButton>
        </div>
      )}
      {row && errs && <StudentErrors userId={id} page={row.page_a} />}

      {/* «Сдача» — сразу под кнопками: устаз отмечает её на уроке, листать до конца «Недели» неудобно */}
      {w && gid && <VerdictBlock key={w.week_start} gymId={gid} userId={id} week={w.week_start} partNow={partNow} />}
      {row && me.data?.group && <StudentGoals userId={id} group={me.data.group} />}
      {w && <h2 className="h-section">{t.common.week}</h2>}

      {!w ? (
        week.isError ? (
          <div className="card text-center">{t.reading.loadFail}</div>
        ) : (
          <Spinner />
        )
      ) : !w.assigned ? (
        <div className="card py-8 text-center font-bold" data-testid="card-no-page">
          {t.students.noPage}
        </div>
      ) : (
        <WeekView week={w} stats={stats.data} weekRows={rows.data} now={now} readOnly />
      )}

      {row && sheet === 'page' && (
        <AssignSheet
          open
          onClose={() => setSheet(null)}
          gymId={gid}
          student={row}
          current={row.page_a}
          personal={row.personal}
          groupPage={gp.data?.page_a ?? null}
        />
      )}
      {row && sheet === 'goal' && me.data?.group && (
        <GoalSheet open onClose={() => setSheet(null)} gymId={gid} student={row} personal={row.personal_reps} groupReps={me.data.group.reps_default} />
      )}
    </>
  );
}
