/** Кольцо прогресса (ring() в reference): value 0…1, цвет — класс темы (stroke-gold, stroke-teal, stroke-ok). */
export function ProgressRing({ value, colorClass, width = 6, className = '' }: { value: number; colorClass: string; width?: number; className?: string }) {
  const r = 46;
  const C = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 100 100" className={`-rotate-90 ${className}`} aria-hidden>
      <circle cx="50" cy="50" r={r} fill="none" strokeWidth={width} className="stroke-line" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - f)}
        className={`ring-anim ${colorClass}`}
      />
    </svg>
  );
}
