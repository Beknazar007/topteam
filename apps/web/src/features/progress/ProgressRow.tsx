import { barPct, dayOf, lessonStatus, statusLabel, statusTone, type ProgressStudent, type ProgressView } from '../../lib/group-progress';
import { useT } from '../../lib/i18n';

/**
 * Строка ученика (GP-4, GP-5, GP-12): имя, «за часть» n/цель с полосой и справа «за день» x/норма — обе цифры сразу.
 * В режиме «Итог части» — итог/цель и статус «✓ Вовремя» / «⏱ Позже · Пт 18.12» / «✗ Не дошёл» (student-progress AC-47),
 * без колонки дня; колонка шире, статус переносится на вторую строку, а не обрезается.
 * Строка — кнопка у всех ролей: открывает прогресс ученика за период (student-progress AC-2). Карточку ученика
 * /students/:id устаз открывает уже оттуда; ученику она по-прежнему недоступна.
 */
export function ProgressRow({ s, view, dayText, onOpen }: { s: ProgressStudent; view: ProgressView; dayText: string; onOpen?: () => void }) {
  const t = useT();
  const lesson = view === 'lesson';
  const d = lesson ? undefined : dayOf(s, view);
  const n = lesson ? (s.lesson?.read ?? 0) : (d?.total ?? 0);
  const reached = n >= s.reps;

  const body = (
    <>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <b className="min-w-0 truncate">{s.name}</b>
          {s.me && (
            <span className="flex-none rounded-full bg-accent px-2 py-0.5 text-[12px] font-extrabold text-onaccent" data-testid="me-badge">
              {t.progress.you}
            </span>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <span className={`num flex-none text-[14px] font-bold ${reached ? 'text-ok' : 'text-gold'}`} data-testid="part-count">
            {n}/{s.reps}
            {reached && !lesson ? ' ✓' : ''}
          </span>
          <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line/60">
            <i className={`block h-full rounded-full ${reached ? 'bg-ok' : 'bg-gold'}`} style={{ width: `${barPct(n, s.reps)}%` }} />
          </span>
        </div>
      </div>
      <div className={`flex ${lesson ? 'w-[112px]' : 'w-[92px]'} flex-none flex-col items-end text-right`} data-testid="day-cell">
        {lesson ? (
          s.lesson && (
            <span
              className={`break-words text-[14px] font-extrabold leading-tight ${statusTone(lessonStatus(s.lesson))}`}
              data-testid="lesson-mark"
              data-status={lessonStatus(s.lesson)}
            >
              {statusLabel(
                { status: lessonStatus(s.lesson), reached_on: s.lesson.reached_on ?? null, n: s.lesson.read },
                s.reps,
                { onTime: t.progress.stOnTime, late: t.progress.stLate, missed: t.progress.stMissed, running: t.progress.stRunning, days: t.time.days },
              )}
            </span>
          )
        ) : d ? (
          <>
            <span className="max-w-full truncate text-[12px] text-muted">{dayText}</span>
            <span className={`num text-[15px] font-extrabold ${d.done ? 'text-ok' : 'text-text'}`} data-testid="day-count">
              {d.read}/{d.norm}
              {d.goal ? '' : d.done ? ' ✓' : ''}
            </span>
            {d.goal && <span className="text-[12px] font-bold text-ok">{t.progress.goalDone}</span>}
          </>
        ) : null}
      </div>
    </>
  );

  const cls = `card flex min-h-[64px] w-full items-center gap-3 p-3 text-left ${s.me ? 'bg-accent/10 border-accent/50' : ''}`;
  return (
    <li data-testid="progress-row" data-me={s.me ? '1' : undefined}>
      {onOpen ? (
        <button type="button" onClick={onOpen} className={cls}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
