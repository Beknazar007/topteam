import { useMemo, useState } from 'react';
import { Spinner } from '../../components/ui/Spinner';
import { Button } from '../../components/ui/Button';
import { goalPending, useGoals } from '../../lib/api/goals';
import { useQueueOps } from '../../lib/api/reading';
import { useT } from '../../lib/i18n';
import { groupGoals, MAX_OPEN_GOALS, openGoalsCount } from '../../lib/goals';
import { useMe } from '../../lib/me';
import { GoalRow } from './GoalRow';
import { GoalEditSheet } from './GoalEditSheet';
import { PageHeader } from '../../components/ui/PageHeader';
import { IconButton } from '../../components/ui/IconButton';
import { PlusIcon } from '../../components/ui/icons';

/**
 * «Заучивание» ученика (/hifz, AC-49, AC-50, AC-52): группы «В работе», «К сдаче», «Сданные», кнопка «Новая цель».
 * Счётчики повторений — с учётом недоставленных нажатий (офлайн-очередь, AC-25).
 */
export function GoalsPage() {
  const t = useT();
  const me = useMe();
  const q = useGoals();
  const ops = useQueueOps(me.data?.profile.id);
  const [sheet, setSheet] = useState(false);
  const goals = useMemo(() => {
    const d = q.data;
    if (!d) return undefined;
    return d.list.map((g) => ({ ...g, count: Math.max(0, g.count + goalPending(ops, g.id, d._fetchedAt).count) }));
  }, [q.data, ops]);
  const grp = goals ? groupGoals(goals) : null;
  const full = openGoalsCount(goals) >= MAX_OPEN_GOALS;
  const group = me.data?.group;

  const section = (title: string, list: NonNullable<typeof goals>, testid: string) =>
    list.length > 0 && (
      <section data-testid={testid}>
        <h2 className="h-section">
          {title} · <span className="num">{list.length}</span>
        </h2>
        <ul className="grid gap-2.5">
          {list.map((g) => (
            <GoalRow key={g.id} goal={g} />
          ))}
        </ul>
      </section>
    );

  return (
    <>
      {/* «+ Новая цель» — иконкой в шапке, когда фрагменты уже есть (решение 2026-12-22); пустой экран — большой призыв ниже */}
      <PageHeader
        title={t.hifz.title}
        right={
          goals && goals.length > 0 ? (
            <IconButton label={t.hifz.newGoal} tone="accent" disabled={!group || full} onClick={() => setSheet(true)} testid="new-goal">
              <PlusIcon />
            </IconButton>
          ) : undefined
        }
      />
      {!goals ? (
        q.isError ? (
          <div className="card text-center">{t.hifz.loadFail}</div>
        ) : (
          <Spinner />
        )
      ) : goals.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-10 text-center" data-testid="goals-empty">
          <div className="font-hafs text-4xl text-gold" aria-hidden>
            ﷽
          </div>
          <b className="text-lg">{t.hifz.empty}</b>
          <p className="max-w-[300px] text-sm text-muted">{t.hifz.emptyHint}</p>
          <div className="mt-2 w-full max-w-[320px]">
            <Button onClick={() => setSheet(true)} disabled={!group} data-testid="new-goal">
              + {t.hifz.newGoal}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {full && <p className="mt-2 text-center text-sm text-muted">{t.hifz.limit}</p>}
          {grp && section(t.hifz.inWork, grp.work, 'goals-work')}
          {grp && section(t.hifz.toPass, grp.ready, 'goals-ready')}
          {grp && section(t.hifz.passed, grp.passed, 'goals-passed')}
        </>
      )}
      {sheet && group && <GoalEditSheet onClose={() => setSheet(false)} userId={null} lessons={{ sun: group.lesson_sun, thu: group.lesson_thu }} />}
    </>
  );
}
