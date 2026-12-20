export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  testId,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  /** Подпись группы для экранного диктора («Порядок списка»). */
  ariaLabel?: string;
  testId?: string;
}) {
  return (
    <div
      className="flex gap-1 rounded-2xl border border-line bg-surface2 p-1"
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
          className={`min-h-12 min-w-0 flex-1 break-words rounded-xl px-1 py-1 text-sm font-extrabold leading-tight transition-colors ${
            value === o.value ? 'bg-surface text-text shadow-sm' : 'text-muted'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
