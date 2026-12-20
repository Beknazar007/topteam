import { statusLabel, statusTone, type StatusDict, type WeekStudent } from '../../lib/group-progress';
import { useT } from '../../lib/i18n';

/**
 * Строка ученика вида «Недели» (student-progress AC-46): имя и метка «Вы», под ними две ячейки — часть A и часть B,
 * в каждой «n/цель» и статус. Статус переносится на вторую строку ячейки, а не обрезается: «⏱ Позже · Пт 18.12»
 * и ky-подписи длиннее половины 390px. Строка — кнопка у всех ролей: прогресс ученика за период (AC-2, AC-53).
 */
export function WeekRow({ s, onOpen }: { s: WeekStudent; onOpen: () => void }) {
  const t = useT();
  const dict: StatusDict = {
    onTime: t.progress.stOnTime,
    late: t.progress.stLate,
    missed: t.progress.stMissed,
    running: t.progress.stRunning,
    days: t.time.days,
  };
  return (
    <li data-testid="week-row" data-me={s.me ? '1' : undefined}>
      <button
        type="button"
        onClick={onOpen}
        className={`card block min-h-[64px] w-full p-3 text-left ${s.me ? 'bg-accent/10 border-accent/50' : ''}`}
      >
        <div className="flex items-center gap-2">
          <b className="min-w-0 truncate">{s.name}</b>
          {s.me && (
            <span className="flex-none rounded-full bg-accent px-2 py-0.5 text-[12px] font-extrabold text-onaccent" data-testid="me-badge">
              {t.progress.you}
            </span>
          )}
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {(['A', 'B'] as const).map((pt) => {
            const c = s.parts[pt];
            const running = c.status === 'running';
            return (
              <div key={pt} className="min-w-0 rounded-xl bg-surface2 px-2 py-1.5" data-testid={`week-cell-${pt}`} data-status={c.status}>
                {/* «Идёт · n/цель» уже содержит число — отдельной строки «n/цель» у неё нет */}
                <div className="num text-[13px] font-bold text-muted">
                  {pt}
                  {running ? '' : ` ${c.n}/${s.reps}`}
                </div>
                <div className={`break-words text-[14px] font-extrabold leading-tight ${statusTone(c.status)}`} data-testid="week-status">
                  {statusLabel(c, s.reps, dict)}
                </div>
              </div>
            );
          })}
        </div>
      </button>
    </li>
  );
}
