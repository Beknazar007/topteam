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
  small = false,
}: {
  part: 'A' | 'B';
  count: number;
  reps: number;
  label: string;
  onPress: () => void;
  /** Меняется при достижении цели — запускает свечение. */
  glowKey: number;
  /** Маленькая +1 в режиме чистого листа «Чтения» (нижнее меню и док скрыты). */
  small?: boolean;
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
      className={`relative select-none rounded-full [touch-action:manipulation] ${small ? 'h-[76px] w-[76px]' : '-mb-1 -mt-7 h-[100px] w-[100px]'} ${glow ? 'plus-glow' : ''}`}
      data-testid="plus"
    >
      <ProgressRing value={count / reps} colorClass={partStroke(part, done)} className="absolute inset-0 h-full w-full" />
      <span
        key={pop}
        className={`absolute ${small ? 'inset-[7px]' : 'inset-[9px]'} flex flex-col items-center justify-center rounded-full border shadow-lg transition-transform active:scale-[0.93] ${inner} ${pop ? 'plus-pop' : ''}`}
      >
        <span className={`plus-n num font-bold leading-none tracking-tight ${small ? 'text-[26px]' : 'text-[34px]'}`}>{count}</span>
        {/* «+1» прямо на кнопке (ревью дизайна 2026-12-22): без подписи круг «3/30» не читался как кнопка */}
        <span className="num mt-0.5 whitespace-nowrap text-[11px] text-muted">
          {done ? (
            '✓'
          ) : (
            <>
              <b className="text-gold">+1</b> · {reps}
            </>
          )}
        </span>
      </span>
    </button>
  );
}
