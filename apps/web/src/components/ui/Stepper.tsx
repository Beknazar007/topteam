import { useEffect, useState } from 'react';
import { useT } from '../../lib/i18n';

/**
 * Степпер числа (.stp в reference): крупные «−» / «+» по 48px и поле ввода посередине.
 * Ввод с клавиатуры применяется при потере фокуса и зажимается в [min, max].
 */
export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  disabled = false,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const t = useT();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));
  const commit = () => {
    const n = Number(text);
    const v = Number.isFinite(n) && text.trim() !== '' ? clamp(n) : value;
    setText(String(v));
    if (v !== value) onChange(v);
  };
  const btn =
    'flex h-12 w-12 flex-none items-center justify-center rounded-2xl border border-line bg-surface2 text-2xl font-bold text-text active:scale-95 disabled:opacity-40';
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={btn} aria-label={`${label}: ${t.stepper.minus}`} disabled={disabled || value <= min} onClick={() => onChange(clamp(value - 1))}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        aria-label={label}
        disabled={disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className="num h-12 w-20 min-w-0 rounded-2xl border border-line bg-surface text-center text-lg font-bold text-text disabled:opacity-40"
      />
      <button type="button" className={btn} aria-label={`${label}: ${t.stepper.plus}`} disabled={disabled || value >= max} onClick={() => onChange(clamp(value + 1))}>
        +
      </button>
    </div>
  );
}
