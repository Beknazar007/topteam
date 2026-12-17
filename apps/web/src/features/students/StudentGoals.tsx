import { useState } from 'react';
import { Spinner } from '../../components/ui/Spinner';
import { useGoals } from '../../lib/api/goals';
import { useT } from '../../lib/i18n';
import { groupGoals } from '../../lib/goals';
import type { Group } from '../../lib/me';
import { GoalRow } from '../hifz/GoalRow';
import { GoalEditSheet } from '../hifz/GoalEditSheet';

/**
 * Блок «Заучивание» в карточке ученика (AC-58): все фрагменты ученика со статусом, сроком, повторениями и открытыми
 * ошибками фрагмента; «Задать фрагмент» — шторка как у ученика (AC-50), фрагмент получит пометку «Поставил устаз».
 * Правка, удаление, вердикт и замечание — на экране фрагмента (/hifz/:id).
 */
export function StudentGoals({ userId, group }: { userId: string; group: Group }) {
  const t = useT();
  const q = useGoals(userId);
  const [sheet, setSheet] = useState(false);
  const g = q.data ? groupGoals(q.data.list) : null;
  const list = g ? [...g.ready, ...g.work, ...g.passed] : [];
  return (
    <section className="mb-2" data-testid="student-goals">
      <h2 className="h-section">{t.hifz.title}</h2>
      <button
        type="button"
        onClick={() => setSheet(true)}
        className="mb-3 flex min-h-12 w-full items-center justify-center rounded-2xl border border-line bg-surface px-4 font-extrabold text-gold"
        data-testid="set-goal"
      >
        + {t.hifz.setGoal}
      </button>
      {!q.data ? (
        q.isError ? <div className="card text-center">{t.hifz.loadFail}</div> : <Spinner />
      ) : list.length ? (
        <ul className="grid gap-2.5">
          {list.map((x) => (
            <GoalRow key={x.id} goal={x} showMarks />
          ))}
        </ul>
      ) : (
        <div className="card py-6 text-center text-muted">{t.hifz.empty}</div>
      )}
      {sheet && <GoalEditSheet onClose={() => setSheet(false)} userId={userId} lessons={{ sun: group.lesson_sun, thu: group.lesson_thu }} />}
    </section>
  );
}
