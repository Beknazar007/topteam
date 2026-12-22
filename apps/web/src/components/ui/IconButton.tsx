import type { ReactNode } from 'react';

/**
 * Кнопка-иконка 44px (решение 2026-12-22: действия экрана — иконки в шапке, а не большие кнопки).
 * Название — в aria-label и title (всплывает при удержании, читается экранной озвучкой). caption — короткая
 * подпись под иконкой, где значок сам по себе может быть непонятен (QR, порядок списка, цель с числом).
 */
export function IconButton({
  label,
  onClick,
  children,
  caption,
  tone = 'default',
  disabled,
  pressed,
  testid,
  className = '',
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  caption?: ReactNode;
  tone?: 'default' | 'accent' | 'danger';
  disabled?: boolean;
  pressed?: boolean;
  testid?: string;
  className?: string;
}) {
  const color =
    tone === 'accent' ? 'border-accent bg-accent text-onaccent' : tone === 'danger' ? 'border-line bg-surface text-err' : 'border-line bg-surface text-gold';
  const circle = `flex h-11 w-11 flex-none items-center justify-center rounded-full border ${color}`;
  if (caption === undefined)
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={`${circle} active:scale-95 disabled:opacity-40 ${className}`}
        data-testid={testid}
      >
        {children}
      </button>
    );
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-w-[56px] flex-col items-center gap-1 active:scale-95 disabled:opacity-40 ${className}`}
      data-testid={testid}
    >
      <span className={circle}>{children}</span>
      <span className="num max-w-[80px] truncate text-[11.5px] font-bold leading-none text-muted">{caption}</span>
    </button>
  );
}
