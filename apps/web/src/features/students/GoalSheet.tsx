import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { Stepper } from '../../components/ui/Stepper';
import { Switch } from '../../components/ui/Switch';
import { useStudentReps } from '../../lib/api/group';
import { fmt, useT } from '../../lib/i18n';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';

/**
 * «Цель ученика» (AC-15): степпер 1–200 и переключатель «Как у группы». Действует с текущей недели;
 * прошлые недели считаются по цели, которая тогда действовала (week_pages.reps на сервере).
 */
export function GoalSheet({
  open,
  onClose,
  gymId,
  student,
  personal,
  groupReps,
}: {
  open: boolean;
  onClose: () => void;
  gymId: string;
  student: { user_id: string; name: string };
  personal: number | null;
  groupReps: number;
}) {
  const t = useT();
  const save = useStudentReps(gymId);
  const [asGroup, setAsGroup] = useState(personal === null);
  const [reps, setReps] = useState(personal ?? groupReps);
  const value = asGroup ? null : reps;
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="grid gap-4" data-testid="goal-sheet">
        <div className="text-lg font-black">
          {t.card.goal} · {student.name}
        </div>
        <div className="flex min-h-[52px] items-center gap-3">
          <span className="min-w-0 flex-1">
            <b className="block">{t.card.asGroup}</b>
            <span className="num text-sm text-muted">{fmt(t.card.asGroupHint, { n: groupReps })}</span>
          </span>
          <Switch on={asGroup} onChange={setAsGroup} label={t.card.asGroup} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1 basis-32 font-semibold">{t.group.reps}</span>
          <Stepper value={asGroup ? groupReps : reps} min={1} max={200} onChange={setReps} label={t.card.goal} disabled={asGroup} />
        </div>
        <Button
          disabled={save.isPending}
          onClick={() =>
            save.mutate(
              { userId: student.user_id, reps: value },
              {
                onSuccess: () => {
                  toast(fmt(t.card.goalSaved, { n: value ?? groupReps }));
                  onClose();
                },
                onError: (e) => toast(errorText(e, t)),
              },
            )
          }
        >
          {t.card.save}
        </Button>
      </div>
    </Sheet>
  );
}
