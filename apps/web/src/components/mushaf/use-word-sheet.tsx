import { useMemo, useState } from 'react';
import { useMarks } from '../../lib/api/marks';
import { marksMap } from '../../lib/marks';
import type { Mushaf } from '../../lib/mushaf';
import { WordSheet, type WordTarget } from './WordSheet';

/**
 * Ошибки ученика userId на листе и шторка слова по нажатию — одинаково на «Чтении», в «Мусхафе» и на листе ученика у устаза.
 * userId не задан (у staff в общем «Мусхафе» нет ученика) — без отметок, нажатие на слово ничего не делает.
 */
export function useWordSheet({ mushaf, userId, staff }: { mushaf: Mushaf | null; userId: string | undefined; staff: boolean }) {
  const marks = useMarks(userId);
  const [target, setTarget] = useState<WordTarget | null>(null);
  const map = useMemo(() => marksMap(marks.data), [marks.data]);
  // Шторка открывается только когда отметки загружены: иначе на уже отмеченном слове она открылась бы как новая
  // (пустая заметка, «Отметить ошибку» стёрла бы заметку — ревью этапа 3, №1)
  const onWordTap = userId && marks.isSuccess ? (key: string, page: number) => setTarget({ key, page }) : undefined;
  const node =
    target && mushaf && userId ? (
      <WordSheet key={target.key} target={target} onClose={() => setTarget(null)} mushaf={mushaf} marks={marks.data} userId={userId} staff={staff} />
    ) : null;
  return { marks: map, onWordTap, node };
}
