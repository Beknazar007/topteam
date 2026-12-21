export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  testId,
  compact = false,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  /** Подпись группы для экранного диктора («Порядок списка»). */
  ariaLabel?: string;
  testId?: string;
  /** Ряд ровно 44px без внутреннего отступа (шапка «Прогресса группы», progress-catchup AC-1); кнопки — 44px. */
  compact?: boolean;
}) {
  return (
    <div
      className={compact ? 'flex gap-1 rounded-2xl bg-surface2 ring-1 ring-inset ring-line' : 'flex gap-1 rounded-2xl border border-line bg-surface2 p-1'}
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
      data-testid={testId}
    >
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`${compact ? 'h-11 rounded-2xl' : 'min-h-12 rounded-xl py-1'} min-w-0 flex-1 break-words px-1 text-sm font-extrabold leading-tight transition-colors ${
            value === o.value ? 'bg-surface text-text shadow-sm' : 'text-muted'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
