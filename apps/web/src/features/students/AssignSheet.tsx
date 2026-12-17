import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { useAssignPage } from '../../lib/api/group';
import { useT } from '../../lib/i18n';
import { pageTitle, useMushaf, wrapPage } from '../../lib/mushaf';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';
import { assignedToast } from './assigned-toast';

/**
 * «Изменить страницу» / «Назначить» (AC-11, AC-13): номер 1–604, A = номер, B = номер + 1 (после 604 — 1).
 * Рядом — ссылка выбрать страницу в мусхафе (AC-14).
 */
export function AssignSheet({
  open,
  onClose,
  gymId,
  student,
  current,
}: {
  open: boolean;
  onClose: () => void;
  gymId: string;
  student: { user_id: string; name: string };
  current: number | null;
}) {
  const t = useT();
  const { mushaf } = useMushaf();
  const assign = useAssignPage(gymId);
  const [text, setText] = useState(current ? String(current) : '');
  const n = Number(text);
  const valid = Number.isInteger(n) && n >= 1 && n <= 604;
  const submit = () => {
    if (!valid) return;
    assign.mutate(
      { userId: student.user_id, page: n },
      {
        onSuccess: () => {
          assignedToast(t, n);
          onClose();
        },
        onError: (e) => toast(errorText(e, t)),
      },
    );
  };
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="grid gap-3" data-testid="assign-sheet">
        <div className="text-lg font-black">
          {t.card.changePage} · {student.name}
        </div>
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
        <p className="text-[13px] text-muted">{t.card.assignHint}</p>
        <Button disabled={!valid || assign.isPending} onClick={submit}>
          {t.card.save}
        </Button>
        <Link
          to={`/students/${student.user_id}/page/${valid ? n : (current ?? 1)}`}
          className="flex h-12 items-center justify-center rounded-2xl border border-line bg-surface font-bold text-gold"
        >
          {t.card.openMushaf}
        </Link>
      </div>
    </Sheet>
  );
}
