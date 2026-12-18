import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { useT } from '../../lib/i18n';
import { minFrom, validateRange, type Period } from '../../lib/period';

/** Шторка «Свои даты» (AC-7): «С», «По», «Показать». При ошибке период не меняется — шторка остаётся открытой. */
export function PeriodSheet({ open, initial, today, onClose, onApply }: {
  open: boolean;
  initial: Period;
  today: string;
  onClose: () => void;
  onApply: (p: Period) => void;
}) {
  const t = useT();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [shown, setShown] = useState(false);
  const err = validateRange(from, to, today);
  const errText = err === 'invalid_range_order' ? t.sprog.errOrder : err === 'not_yet' ? t.sprog.errFuture : err === 'range_too_long' ? t.sprog.errLong : '';
  const submit = () => {
    setShown(true);
    if (!err) onApply({ preset: 'custom', from, to });
  };
  const input = 'num h-14 w-full min-w-0 rounded-2xl border border-line bg-surface2 px-3 text-lg font-bold text-text';
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="grid gap-3" data-testid="period-sheet">
        <div className="text-lg font-black">{t.sprog.customTitle}</div>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid min-w-0 gap-1.5">
            <span className="text-sm font-semibold text-muted">{t.sprog.from}</span>
            <input type="date" className={input} value={from} min={minFrom(today)} max={today} onChange={(e) => setFrom(e.target.value)} data-testid="period-from" />
          </label>
          <label className="grid min-w-0 gap-1.5">
            <span className="text-sm font-semibold text-muted">{t.sprog.to}</span>
            <input type="date" className={input} value={to} min={minFrom(today)} max={today} onChange={(e) => setTo(e.target.value)} data-testid="period-to" />
          </label>
        </div>
        {shown && errText && (
          <p className="text-sm font-bold text-err" role="alert" data-testid="period-error">
            {errText}
          </p>
        )}
        <Button onClick={submit}>{t.sprog.show}</Button>
      </div>
    </Sheet>
  );
}
