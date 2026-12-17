import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { useAssignPage, useClearStudentPage, useSetGroupPage } from '../../lib/api/group';
import { fmt, useT } from '../../lib/i18n';
import { pageTitle, useMushaf, wrapPage } from '../../lib/mushaf';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';
import { assignedToast } from './assigned-toast';
import { GROUP_TARGET } from './group-target';

/**
 * Номер страницы 1–604: A = номер, B = номер + 1 (после 604 — 1); рядом — выбор в мусхафе (AC-13, AC-14).
 * Без student — «Изменить для всех» (страница группы на эту неделю). Со student — «Своя страница» ученика: исключение
 * только на эту неделю; если оно уже есть, кнопка «Как у группы» снимает его (group-page).
 */
export function AssignSheet({
  open,
  onClose,
  gymId,
  student,
  current,
  personal = false,
  groupPage = null,
}: {
  open: boolean;
  onClose: () => void;
  gymId: string;
  student?: { user_id: string; name: string };
  current: number | null;
  /** У ученика уже своя страница на эту неделю. */
  personal?: boolean;
  /** Страница A группы на эту неделю (null — у группы нет страницы). */
  groupPage?: number | null;
}) {
  const t = useT();
  const { mushaf } = useMushaf();
  const assign = useAssignPage(gymId);
  const setGroup = useSetGroupPage(gymId);
  const clear = useClearStudentPage(gymId);
  const [text, setText] = useState(current ? String(current) : '');
  const n = Number(text);
  const valid = Number.isInteger(n) && n >= 1 && n <= 604;
  const busy = assign.isPending || setGroup.isPending || clear.isPending;
  const done = {
    onSuccess: () => {
      assignedToast(t, n);
      onClose();
    },
    onError: (e: unknown) => toast(errorText(e, t)),
  };
  const submit = () => {
    if (!valid || busy) return;
    if (student) assign.mutate({ userId: student.user_id, page: n }, done);
    else setGroup.mutate(n, done);
  };
  const asGroup = () => {
    if (!student || groupPage === null) return;
    clear.mutate(student.user_id, {
      onSuccess: () => {
        toast(fmt(t.card.cleared, { a: groupPage, b: wrapPage(groupPage + 1) }));
        onClose();
      },
      onError: (e) => toast(errorText(e, t)),
    });
  };
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="grid gap-3" data-testid={student ? 'assign-sheet' : 'group-sheet'}>
        <div className="text-lg font-black">{student ? `${t.card.changePage} · ${student.name}` : t.card.groupTitle}</div>
        {student && groupPage !== null && (
          <p className="num text-sm text-muted">{fmt(t.card.groupNow, { a: groupPage, b: wrapPage(groupPage + 1) })}</p>
        )}
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-muted">{t.card.pageNumber}</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={604}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            className="num h-14 rounded-2xl border border-line bg-surface2 px-4 text-2xl font-bold text-text"
          />
        </label>
        {valid && (
          <p className="num text-sm text-muted">
            A — {n}
            {mushaf ? ` (${pageTitle(mushaf, n)})` : ''} · B — {wrapPage(n + 1)}
          </p>
        )}
        <p className="text-[13px] text-muted">{student ? fmt(t.card.assignHint, { name: student.name }) : t.card.groupHint}</p>
        <Button disabled={!valid || busy} onClick={submit}>
          {t.card.save}
        </Button>
        {student && personal && groupPage !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={asGroup}
            className="h-12 rounded-2xl border border-line bg-surface2 font-bold disabled:opacity-60"
            data-testid="as-group"
          >
            {t.card.asGroup} · <span className="num">{groupPage}</span>
          </button>
        )}
        <Link
          to={`/students/${student ? student.user_id : GROUP_TARGET}/page/${valid ? n : (current ?? groupPage ?? 1)}`}
          className="flex h-12 items-center justify-center rounded-2xl border border-line bg-surface font-bold text-gold"
        >
          {t.card.openMushaf}
        </Link>
      </div>
    </Sheet>
  );
}
