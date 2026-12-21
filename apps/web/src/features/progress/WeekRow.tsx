import { weekCellAria, weekCellText, statusTone, type CellAriaDict, type WeekStudent } from '../../lib/group-progress';
import { useT } from '../../lib/i18n';

/**
 * Строка ученика вида «Недели» в одну линию (progress-catchup AC-5, меняет student-progress AC-46): слева имя и «Вы»,
 * справа две ячейки A и B одинаковой ширины во всех строках — колонки стоят ровно. В ячейке значок статуса и «n/цель»,
 * у «Позже» второй мелкой строкой — день «Пт 18.12»; полное значение — в aria-label. Высота 48–56px: на экран 390×844
 * помещается не меньше 7 строк (AC-3). Строка — кнопка у всех ролей: прогресс ученика за период (AC-2, AC-53).
 */
export function WeekRow({ s, onOpen }: { s: WeekStudent; onOpen: () => void }) {
  const t = useT();
  const aria: CellAriaDict = {
    cellAria: t.progress.cellAria,
    ariaOnTime: t.progress.ariaOnTime,
    ariaLate: t.progress.ariaLate,
    ariaMissed: t.progress.ariaMissed,
    ariaRunning: t.progress.ariaRunning,
    days: t.time.days,
  };
  return (
    <li data-testid="week-row" data-me={s.me ? '1' : undefined}>
      <button
        type="button"
        onClick={onOpen}
        className={`flex min-h-[48px] w-full items-center gap-2 rounded-2xl border px-3 py-1 text-left ${
          s.me ? 'border-accent/50 bg-accent/10' : 'border-line bg-surface'
        }`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <b className="min-w-0 truncate text-[15px]">{s.name}</b>
          {s.me && (
            <span className="flex-none rounded-full bg-accent px-2 py-0.5 text-[12px] font-extrabold text-onaccent" data-testid="me-badge">
              {t.progress.you}
            </span>
          )}
        </span>
        {(['A', 'B'] as const).map((pt) => {
          const c = s.parts[pt];
          const x = weekCellText(c, s.reps, t.time.days);
          return (
            <span
              key={pt}
              role="img"
              aria-label={weekCellAria(pt, c, s.reps, aria)}
              className="flex w-[86px] flex-none flex-col items-center justify-center rounded-xl bg-surface2 px-1 py-1 leading-tight"
              data-testid={`week-cell-${pt}`}
              data-status={c.status}
            >
              <span className={`num whitespace-nowrap text-[13px] font-extrabold ${statusTone(c.status)}`} data-testid="week-status">
                <span className="text-muted">{pt}</span> {x.icon} {x.value}
              </span>
              {x.date && (
                <span className="num whitespace-nowrap text-[11px] font-semibold text-muted" data-testid="week-date">
                  {x.date}
                </span>
              )}
            </span>
          );
        })}
      </button>
    </li>
  );
}
