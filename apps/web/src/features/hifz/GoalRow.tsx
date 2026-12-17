import { Link } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { fmt, useT } from '../../lib/i18n';
import type { ChipKind } from '../../lib/hifz-week';
import type { Goal, GoalStatus } from '../../lib/goals';
import { dueText, repsText } from './goal-text';

const KIND: Record<GoalStatus, ChipKind> = { active: 'neutral', ready: 'warn', passed: 'ok', failed: 'bad' };

/** Чип статуса фрагмента: «В работе», «Готов к сдаче», «Сдал ✓», «Не сдал» (AC-49). */
export function GoalStatusChip({ status }: { status: GoalStatus }) {
  const t = useT();
  return <Chip kind={KIND[status]}>{t.hifz[`st_${status}`]}</Chip>;
}

/**
 * Строка фрагмента (AC-49, AC-58): «<сура> · аяты с–по», «до <день dd.mm>», «n повторений», «Поставил устаз», чип статуса;
 * в карточке ученика у устаза — ещё открытые ошибки фрагмента.
 */
export function GoalRow({ goal, showMarks = false }: { goal: Goal; showMarks?: boolean }) {
  const t = useT();
  return (
    <li>
      <Link to={`/hifz/${goal.id}`} className="card flex min-h-[64px] flex-col gap-1.5 p-3.5 active:scale-[0.99]" data-testid="goal-row">
        <div className="flex items-start gap-2">
          <b className="num min-w-0 flex-1 text-[16px] leading-snug">
            {goal.surah_name} · <span className="whitespace-nowrap">{fmt(t.hifz.ayahs, { a: goal.ayah_from, b: goal.ayah_to })}</span>
          </b>
          <GoalStatusChip status={goal.status} />
        </div>
        <div className="num flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-muted">
          <span>{dueText(t, goal.due_date)}</span>
          <span>{repsText(t, goal.count, goal.reps_target)}</span>
          {goal.by_ustaz && <span className="font-semibold text-gold">{t.hifz.byUstaz}</span>}
          {showMarks && goal.open_marks > 0 && <span className="font-semibold text-err">{fmt(t.hifz.marks, { n: goal.open_marks })}</span>}
        </div>
      </Link>
    </li>
  );
}
