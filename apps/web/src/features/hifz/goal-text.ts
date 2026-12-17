// Тексты строки фрагмента (AC-49) — общие для «Заучивания», экрана фрагмента и карточки ученика.
import { fmt, type Dict } from '../../lib/i18n';
import { ddmm, dowOf } from '../../lib/hifz-week';
import { plural } from '../../lib/goals';

/** «до Чт 18.12». */
export const dueText = (t: Dict, due: string) => fmt(t.hifz.due, { d: `${t.time.days[dowOf(due)]} ${ddmm(due)}` });

/** «12 повторений» или «12/20 повторений», если задана цель. */
export const repsText = (t: Dict, count: number, target: number | null) =>
  `${target ? `${count}/${target}` : count} ${plural(target ?? count, t.hifz.reps)}`;
