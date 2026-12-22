import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * Одна шапка для всех экранов (решение 2026-12-22: «все страницы в одном стиле»). Слева — круглая «‹»
 * (как в приложениях телефона; свайп вправо делает то же, lib/nav-gestures.ts), затем заголовок 24px
 * (межстрочный 1.15 — по высоте как прежний 22px «Прогресса», бюджет progress-catchup AC-3) и подзаголовок, справа — необязательная кнопка экрана. Раньше были «← Ученики», «Назад к чтению» справа
 * и заголовки 20…28px.
 */
export type Back = { label: string; to?: string; onClick?: () => void; testid?: string };

const backCls =
  'flex h-11 w-11 flex-none items-center justify-center rounded-full border border-line bg-surface text-gold active:scale-95';

const ArrowLeft = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export function BackButton({ label, to, onClick, testid, className = '' }: Back & { className?: string }) {
  if (to)
    return (
      <Link to={to} aria-label={label} title={label} className={`${backCls} ${className}`} data-testid={testid}>
        <ArrowLeft />
      </Link>
    );
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={`${backCls} ${className}`} data-testid={testid}>
      <ArrowLeft />
    </button>
  );
}

export function PageHeader({
  title,
  sub,
  back,
  right,
  titleTestId,
}: {
  title: ReactNode;
  sub?: ReactNode;
  back?: Back;
  right?: ReactNode;
  titleTestId?: string;
}) {
  return (
    <div className="mb-2 flex items-center gap-2.5">
      {back && <BackButton {...back} />}
      <div className="min-w-0 flex-1">
        <h1 className="text-[24px] font-black leading-[1.15] tracking-tight [overflow-wrap:anywhere]" data-testid={titleTestId}>
          {title}
        </h1>
        {sub && <div className="num text-sm text-muted">{sub}</div>}
      </div>
      {right}
    </div>
  );
}
