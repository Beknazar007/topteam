import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Segmented } from '../../components/ui/Segmented';
import { Sheet } from '../../components/ui/Sheet';
import { useSetPlanWeek } from '../../lib/api/plan';
import { ddmm } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';
import { planErrorText, type PlanWeek } from '../../lib/plan';

/**
 * Шторка «Неделя <Вс dd.mm>» (AC-26) — только будущая неделя: другая страница A (дальше +2 от неё) или «Повтор».
 * «Как по плану» снимает поправку. Текущую неделю меняет «Изменить для всех», прошедшие — нельзя.
 */
export function PlanWeekSheet({ gid, week, onClose }: { gid: string; week: PlanWeek; onClose: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<'page' | 'repeat'>(week.override === 'repeat' ? 'repeat' : 'page');
  const [text, setText] = useState(String(week.page_a));
  const [err, setErr] = useState<string | null>(null);
  const m = useSetPlanWeek(gid);
  const n = Number(text);
  const valid = mode === 'repeat' || (/^\d+$/.test(text) && n >= 1 && n <= 604);
  const save = (md: 'page' | 'repeat' | 'auto') =>
    m.mutate({ week: week.week_start, mode: md, page: md === 'page' ? n : null }, { onSuccess: onClose, onError: (e) => setErr(planErrorText(e, t)) });
  return (
    <Sheet open onClose={onClose}>
      <div className="grid gap-3" data-testid="plan-week-sheet">
        <div className="text-lg font-black">{fmt(t.plan.weekTitle, { date: `${t.time.days[0]} ${ddmm(week.week_start)}` })}</div>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'page', label: t.plan.pageA },
            { value: 'repeat', label: t.plan.repeat },
          ]}
        />
        {mode === 'page' ? (
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={604}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="num h-14 rounded-2xl border border-line bg-surface2 px-4 text-2xl font-bold text-text"
            aria-label={t.plan.pageA}
            data-testid="plan-week-page"
          />
        ) : (
          <p className="text-[14px] text-muted">{t.plan.repeatOpt}</p>
        )}
        {err && (
          <p role="alert" className="text-sm font-bold text-err">
            {err}
          </p>
        )}
        <Button disabled={!valid || m.isPending} onClick={() => save(mode)} data-testid="plan-week-save">
          {t.plan.save}
        </Button>
        <button
          type="button"
          disabled={m.isPending}
          onClick={() => save('auto')}
          className="h-12 rounded-2xl border border-line bg-surface2 font-bold disabled:opacity-60"
          data-testid="plan-week-auto"
        >
          {t.plan.auto}
        </button>
      </div>
    </Sheet>
  );
}
