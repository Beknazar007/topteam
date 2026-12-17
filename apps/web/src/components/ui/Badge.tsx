/** Значок с числом на вкладке (.bdg в reference): открытые ошибки ученика. */
export function Badge({ n, className = '' }: { n: number; className?: string }) {
  return (
    <i
      className={`num flex h-4 min-w-4 items-center justify-center rounded-full bg-err px-1 text-[10px] font-bold not-italic leading-none text-bg ${className}`}
      data-testid="nav-badge"
    >
      {n > 99 ? '99+' : n}
    </i>
  );
}
