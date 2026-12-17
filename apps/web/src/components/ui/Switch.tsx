/** Переключатель (.sw в reference): крупный, с подписью для экранных читалок. */
export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[33px] w-[55px] flex-none rounded-full transition-colors ${on ? 'bg-ok' : 'bg-line'}`}
    >
      <span className={`absolute left-[2px] top-[2px] h-[29px] w-[29px] rounded-full bg-surface shadow transition-transform ${on ? 'translate-x-[22px]' : ''}`} />
    </button>
  );
}
