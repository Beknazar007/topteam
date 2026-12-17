import { useEffect, useRef, useState } from 'react';
import { ProgressRing } from './ProgressRing';
import { partStroke } from '../../lib/hifz-week';

/**
 * Круглая кнопка +1 с кольцом прогресса (#plus в reference), диаметр 100px (AC-21: не меньше 96).
 * Анимации: «pop» числа при нажатии и зелёное свечение при достижении цели.
 */
export function PlusButton({
  part,
  count,
  reps,
  label,
  onPress,
  glowKey,
}: {
  part: 'A' | 'B';
  count: number;
  reps: number;
  label: string;
  onPress: () => void;
  /** Меняется при достижении цели — запускает свечение. */
  glowKey: number;
}) {
  const done = count >= reps;
  const [pop, setPop] = useState(0);
  const [glow, setGlow] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setGlow(true);
    const t = setTimeout(() => setGlow(false), 1700);
    return () => clearTimeout(t);
  }, [glowKey]);
  const inner = done ? 'border-ok/50 bg-ok/15' : part === 'A' ? 'border-gold/40 bg-surface2' : 'border-teal/40 bg-surface2';
  return (
    <button
      type="button"
      aria-label={`${label} ${count} / ${reps}`}
      onClick={() => {
        setPop((x) => x + 1);
        onPress();
      }}
      className={`relative -mb-1 -mt-7 h-[100px] w-[100px] select-none rounded-full [touch-action:manipulation] ${glow ? 'plus-glow' : ''}`}
      data-testid="plus"
    >
      <ProgressRing value={count / reps} colorClass={partStroke(part, done)} className="absolute inset-0 h-full w-full" />
      <span
        key={pop}
        className={`absolute inset-[9px] flex flex-col items-center justify-center rounded-full border shadow-lg transition-transform active:scale-[0.93] ${inner} ${pop ? 'plus-pop' : ''}`}
      >
        <span className="plus-n num text-[34px] font-bold leading-none tracking-tight">{count}</span>
        <span className="mt-0.5 text-[11px] text-muted">{done ? '✓' : `/ ${reps}`}</span>
      </span>
    </button>
  );
}
