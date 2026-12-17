import { useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { useDeleteMark, useFixMark, useMarkWord } from '../../lib/api/marks';
import { useT } from '../../lib/i18n';
import { findWord, surahName, type Mushaf } from '../../lib/mushaf';
import { keyParts, markRights, wordSheetChanged, type Mark } from '../../lib/marks';
import { errorText } from '../../lib/supabase';
import { haptic } from '../../lib/feedback';
import { toast } from '../../lib/toast';

export interface WordTarget {
  key: string;
  page: number;
}

/**
 * Шторка слова (wordSheet в reference, AC-17, AC-18, AC-32): слово крупно, «<сура> · s:a · Стр. p», заметка,
 * «Отметить ошибку» или «Исправлено» / «Вернуть», «Удалить», «Сохранить».
 * Ученик (staff = false) — свои отметки; на замечании устаза только «Исправлено» / «Вернуть».
 * Staff — отметки ученика userId: любая правка, удаление; поле называется «Замечание устаза».
 * Как в reference: изменённая заметка существующей отметки сохраняется и при закрытии шторки.
 */
export function WordSheet({
  target,
  onClose,
  mushaf,
  marks,
  userId,
  staff,
  goalFor,
}: {
  target: WordTarget;
  onClose: () => void;
  mushaf: Mushaf;
  marks: readonly Mark[] | undefined;
  userId: string;
  staff: boolean;
  /** Фрагмент заучивания для слова (экран фрагмента): замечание привязывается к нему (AC-59). */
  goalFor?: (key: string) => string | undefined;
}) {
  const t = useT();
  const mark = marks?.find((m) => m.word_key === target.key);
  // Пока поле не трогали, оно показывает заметку с сервера (отметки могли догрузиться после открытия — ревью этапа 3, №1)
  const [draft, setDraft] = useState<string | null>(null);
  const note = draft ?? mark?.note ?? '';
  const markWord = useMarkWord();
  const fix = useFixMark();
  const del = useDeleteMark();
  const rights = markRights(mark, staff);
  const [s, a] = keyParts(target.key);
  const word = findWord(mushaf, target.key, target.page) || mark?.word || '';
  const busy = markWord.isPending || fix.isPending || del.isPending;
  const fail = (e: unknown) => toast(errorText(e, t));
  const changed = wordSheetChanged(mark, rights.edit, draft);

  const save = (after?: () => void) =>
    markWord.mutate(
      { userId, wordKey: target.key, page: target.page, word, note: note.trim(), goalId: goalFor?.(target.key) },
      // Ошибку сохранения показывает сам useMarkWord: при закрытии шторки компонент уже размонтирован (ревью этапа 3, м1)
      { onSuccess: () => after?.() },
    );

  const close = () => {
    if (changed && !busy) save();
    onClose();
  };

  return (
    <Sheet open onClose={close}>
      <div className="font-hafs pb-0.5 pt-1.5 text-center text-[56px] leading-[1.35] text-text" dir="rtl" data-testid="word-big">
        {word}
      </div>
      <div className="mb-3.5 flex flex-wrap items-center justify-center gap-2 text-center text-sm text-muted">
        <span className="num">
          {surahName(mushaf, s)} · {s}:{a} · {t.reading.page} {target.page}
        </span>
        {mark?.author === 'ustaz' && <Chip kind="warn">{t.errors.ustaz}</Chip>}
      </div>
      <textarea
        // Длинное замечание устаза ученику видно целиком (поле у него только для чтения)
        rows={Math.min(8, Math.max(2, Math.ceil(note.length / 38)))}
        maxLength={1000}
        value={note}
        readOnly={!rights.edit}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={staff ? t.errors.noteStaff : t.errors.noteStudent}
        aria-label={staff ? t.errors.noteStaff : t.errors.noteStudent}
        className="w-full resize-none rounded-2xl border border-line bg-surface2 px-4 py-3 text-base text-text placeholder:text-dim read-only:opacity-80"
        data-testid="word-note"
      />
      <div className="h-3" />
      {!mark ? (
        <Button
          disabled={busy}
          onClick={() =>
            save(() => {
              haptic(true);
              onClose();
            })
          }
          data-testid="mark-word"
        >
          {t.errors.markErr}
        </Button>
      ) : (
        <>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const toggle = () =>
                  fix.mutate(
                    { id: mark.id, fixed: !mark.fixed },
                    {
                      onSuccess: () => {
                        haptic();
                        onClose();
                      },
                      onError: fail,
                    },
                  );
                // Как в reference: «Исправлено» сохраняет и изменённую заметку
                if (changed) save(toggle);
                else toggle();
              }}
              className="min-h-[54px] flex-1 rounded-2xl border border-ok/40 bg-ok/10 px-3 text-base font-extrabold text-ok disabled:opacity-50"
              data-testid="fix-mark"
            >
              {mark.fixed ? t.errors.unfix : `✓ ${t.errors.markFixed}`}
            </button>
            {rights.del && (
              <button
                type="button"
                disabled={busy}
                onClick={() => del.mutate(mark.id, { onSuccess: onClose, onError: fail })}
                className="min-h-[54px] flex-1 rounded-2xl border border-err/40 bg-err/10 px-3 text-base font-extrabold text-err disabled:opacity-50"
                data-testid="delete-mark"
              >
                {t.errors.del}
              </button>
            )}
          </div>
          {rights.edit && (
            <>
              <div className="h-2.5" />
              <Button disabled={busy || !changed} onClick={() => save(onClose)} data-testid="save-mark">
                {t.errors.save}
              </Button>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
