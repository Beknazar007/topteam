import { Link } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import type { ProgressTasks as Tasks } from '../../lib/api/student-progress';
import { plural } from '../../lib/goals';
import { dateKey, ddmm } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';

/**
 * «Задания за период» (AC-11): части A/B с цифрами, отметкой устаза и комментарием и фрагменты со сроком в периоде.
 * Видят только сам ученик, устаз и владелец — сервер отдаёт tasks только им (AC-14).
 */
export function ProgressTasks({ tasks }: { tasks: Tasks }) {
  const t = useT();
  const empty = tasks.parts.length === 0 && tasks.goals.length === 0;
  return (
    <section className="mb-3" data-testid="sprog-tasks">
      <h2 className="h-section mb-2">{t.sprog.tasks}</h2>
      {empty ? (
        <div className="card py-6 text-center font-bold text-muted">{t.sprog.noTasks}</div>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {tasks.parts.map((p) => (
            <li key={`${p.week}${p.part}`} className="card p-3" data-testid="sprog-part">
              <div className="num font-bold">{fmt(t.sprog.partLine, { date: ddmm(dateKey(p.lesson_at)), p: p.part, page: p.page })}</div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className={`num font-extrabold ${p.count >= p.reps ? 'text-ok' : 'text-gold'}`}>
                  {p.count}/{p.reps}
                </span>
                {/* progress-catchup AC-18: три статуса; старый ответ без status — по on_time */}
                {p.status === 'late' ? (
                  <Chip kind="warn">{fmt(t.sprog.lateOn, { date: p.reached_on ? ddmm(p.reached_on) : '' }).replace(/ · $/, '')}</Chip>
                ) : p.status === 'missed' ? (
                  <Chip kind="bad">{t.sprog.missed}</Chip>
                ) : (
                  <Chip kind={p.on_time ? 'ok' : 'warn'}>{p.on_time ? t.sprog.onTime : t.sprog.late}</Chip>
                )}
                {p.passed !== null && <Chip kind={p.passed ? 'ok' : 'bad'}>{p.passed ? t.sprog.passedChip : t.sprog.failedChip}</Chip>}
              </div>
              {p.comment && <p className="mt-1 truncate text-[13px] text-muted">{p.comment}</p>}
            </li>
          ))}
          {tasks.goals.map((g) => (
            <li key={g.id}>
              <Link to={`/hifz/${g.id}`} className="card block p-3" data-testid="sprog-goal">
                <div className="num font-bold">
                  {fmt(t.sprog.goalLine, { name: g.surah_name, a: g.ayah_from, b: g.ayah_to, date: ddmm(g.due_date) })}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <Chip kind={g.status === 'passed' ? 'ok' : g.status === 'failed' ? 'bad' : 'neutral'}>{t.hifz[`st_${g.status}`]}</Chip>
                  <span className="num text-[14px] text-muted">
                    {g.count} {plural(g.count, t.hifz.reps)}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
