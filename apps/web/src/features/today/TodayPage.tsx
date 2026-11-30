import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LevelBar } from '../../components/ui/LevelBar';
import { EmptyState } from '../../components/ui/EmptyState';
import { Spinner } from '../../components/ui/Spinner';
import { useMe, weekDone } from '../../lib/me';
import { formatScore, formatTime } from '../../lib/format';
import { errorText, supabase } from '../../lib/supabase';
import {
  bishkekToday,
  FORMAT_LABEL,
  formatDay,
  isLoggable,
  KIND_LABEL,
  useMyPrs,
  useRecentWods,
  useWodResults,
  type Result,
  type Wod,
} from '../../lib/wod';
import { useLog } from '../wod/LogContext';

export function TodayPage() {
  const { data } = useMe();
  const stats = data?.stats ?? null;
  const goal = data?.profile.week_goal ?? 3;
  const done = weekDone(stats);
  const streak = stats?.streak_weeks ?? 0;
  const coach = data?.role === 'coach' || data?.role === 'owner';

  const wods = useRecentWods(data?.gym?.id);
  const results = useWodResults(
    (wods.data ?? []).map((w) => w.id),
    data?.profile.id,
  );
  const today = bishkekToday();
  const list = wods.data ?? [];
  const todays = list.filter((w) => w.wod_date === today);
  const missed = list.filter((w) => w.wod_date < today && isLoggable(w) && !results.data?.mine.has(w.id));
  // Будущие дни: тренер видит все, атлеты — открытые заранее (RLS)
  const upcomingDays = new Map<string, Wod[]>();
  for (const w of [...list].reverse())
    if (w.wod_date > today) upcomingDays.set(w.wod_date, [...(upcomingDays.get(w.wod_date) ?? []), w]);

  return (
    <>
      <LevelBar xp={stats?.xp ?? 0} streak={streak} />
      <div className="card mb-3.5 flex items-center justify-between">
        <div>
          <div className="font-extrabold">Серия {streak} нед.</div>
          <div className="mt-0.5 text-[13px] text-muted">
            {Math.min(done, goal)} из {goal} на этой неделе
            {stats?.freezes ? ` · ❄️ ${stats.freezes}` : ''}
          </div>
        </div>
        <div className="flex gap-1.5">
          {Array.from({ length: goal }, (_, i) => (
            <span
              key={i}
              className={`h-3 w-3 rounded-full border-2 ${i < done ? 'border-accent bg-accent' : 'border-line bg-surface2'}`}
            />
          ))}
        </div>
      </div>

      {coach && (
        <div className="mb-3.5 grid grid-cols-2 gap-2">
          <Link to="/week" className="flex h-12 items-center justify-center rounded-2xl bg-surface2 font-extrabold">
            📅 План недели
          </Link>
          <Link
            to={`/wod/new?date=${today}`}
            className="flex h-12 items-center justify-center rounded-2xl border border-dashed border-accent/60 font-extrabold text-accent"
          >
            ＋ Программа дня
          </Link>
        </div>
      )}

      {wods.isLoading ? (
        <Spinner />
      ) : todays.length ? (
        <div className="card mb-3 overflow-hidden !p-0">
          <div className="flex items-baseline justify-between gap-2 border-b border-line px-4 pb-3 pt-4">
            <div>
              <div className="text-[12px] font-bold uppercase tracking-[0.08em] text-accent">Программа дня</div>
              <div className="text-[20px] font-black leading-tight">{formatDay(today)}</div>
            </div>
            <div className="shrink-0 text-[13px] font-bold text-muted">
              {todays.length} {todays.length === 1 ? 'блок' : todays.length < 5 ? 'блока' : 'блоков'}
            </div>
          </div>
          <div className="divide-y divide-line">
            {todays.map((w, i) => (
              <WodCard
                key={w.id}
                wod={w}
                n={i + 1}
                mine={results.data?.mine.get(w.id)}
                count={results.data?.counts.get(w.id) ?? 0}
                coach={coach}
              />
            ))}
          </div>
        </div>
      ) : (
        <EmptyState emoji="🏋️" title="Тренировка дня ещё не опубликована">
          {coach
            ? 'Добавь блоки (Разминка, Сила, WOD…) — или распиши всю неделю в «План недели».'
            : 'Как только тренер добавит тренировку, она появится здесь.'}
        </EmptyState>
      )}

      {missed.length > 0 && (
        <>
          <div className="h-section">Не записал результат?</div>
          {missed.map((w) => (
            <WodCard key={w.id} wod={w} count={results.data?.counts.get(w.id) ?? 0} coach={coach} compact />
          ))}
        </>
      )}

      {upcomingDays.size > 0 && (
        <>
          <div className="h-section">Дальше на неделе</div>
          {[...upcomingDays.entries()].slice(0, 7).map(([date, blocks]) => (
            <div key={date} className="card mb-2 py-3">
              <div className="mb-1 flex items-center justify-between text-[12px] font-bold uppercase tracking-[0.08em] text-muted">
                <span>{formatDay(date)}</span>
                {coach && <span>{blocks.some((b) => b.show_early) ? '👁 видно атлетам' : '🙈 скрыто до дня'}</span>}
              </div>
              {blocks.map((b) => (
                <div key={b.id} className="flex gap-2 text-sm">
                  <span className="w-[72px] shrink-0 font-bold text-muted">{KIND_LABEL[b.kind]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-bold">{b.title}</span>
                    {b.paired && <span className="ml-1.5 text-[12px] font-bold text-accent">🤝 В парах</span>}
                    {b.description && (
                      <span className="block whitespace-pre-wrap text-[13px] text-muted">{b.description}</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </>
  );
}

function WodCard({
  wod,
  mine,
  count,
  coach,
  compact,
  future,
  n,
}: {
  wod: Wod;
  n?: number;
  mine?: Result;
  count: number;
  coach: boolean;
  compact?: boolean;
  future?: boolean;
}) {
  const { openLog } = useLog();
  const { data } = useMe();
  const prs = useMyPrs(data?.profile.id);
  const qc = useQueryClient();
  const scale = data?.profile.default_scale ?? 'Scaled';
  const prKey = wod.benchmark_id
    ? `b:${wod.benchmark_id}:${scale}`
    : wod.exercise_id && wod.rep_max
      ? `e:${wod.exercise_id}:${wod.rep_max}`
      : null;
  // В парном блоке рекорды не считаются — свой PR там не показываем
  const pr = prKey && !wod.paired ? prs.data?.get(prKey) : undefined;

  const remove = async () => {
    if (!confirm(`Удалить WOD «${wod.title}»?`)) return;
    const { error } = await supabase.rpc('delete_wod', { p_wod: wod.id });
    if (error) alert(errorText(error));
    else void qc.invalidateQueries({ queryKey: ['wods'] });
  };

  // Напарник убирает общий результат у себя (AC-15, AC-16); удалить его может только записавший
  const unlink = async () => {
    if (!mine || !confirm('Убрать этот результат у себя?')) return;
    const { error } = await supabase.rpc('unlink_pair_result', { p_result: mine.id });
    if (error) return alert(errorText(error));
    for (const k of ['wod-results', 'leaderboard', 'me', 'feed', 'athlete', 'mylog', 'pair-candidates'])
      void qc.invalidateQueries({ queryKey: [k] });
  };

  return (
    <div className={n ? 'px-4 py-4' : 'card mb-3 overflow-hidden'}>
      <div className="mb-1 flex items-center justify-between text-[12px] font-bold uppercase tracking-[0.08em] text-muted">
        <span className="flex items-center gap-2">
          {n && (
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-accent text-[12px] font-black text-white">{n}</span>
          )}
          {n ? KIND_LABEL[wod.kind] : `${formatDay(wod.wod_date)} · ${KIND_LABEL[wod.kind]}`}
          {wod.paired && <span className="rounded-lg bg-accent/15 px-2 py-0.5 normal-case tracking-normal text-accent">🤝 В парах</span>}
        </span>
        {isLoggable(wod) && wod.format !== 'other' && (
          <span className="rounded-lg bg-surface2 px-2 py-0.5 text-accent">{FORMAT_LABEL[wod.format]}</span>
        )}
      </div>
      <div className={`${n ? 'text-[20px]' : 'text-[24px]'} font-black uppercase leading-tight tracking-tight`}>{wod.title}</div>
      {!compact && <div className="mt-1.5 whitespace-pre-wrap text-[15px] leading-snug">{wod.description}</div>}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        {wod.time_cap_sec && <span>Тайм-кап {formatTime(wod.time_cap_sec)}</span>}
        {pr !== undefined && (
          <span className="font-bold text-gold">
            Твой PR: {formatScore(wod.score_type, pr)}
            {wod.benchmark_id ? ` (${scale})` : ''}
          </span>
        )}
      </div>
      {!compact && wod.coach_note && (
        <div className="mt-2 rounded-xl bg-surface2 px-3 py-2 text-[13px]">
          <span className="font-bold">Тренер: </span>
          {wod.coach_note}
        </div>
      )}

      {!future &&
        isLoggable(wod) &&
        (mine ? (
          <>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-surface2 px-4 py-3">
              <span className="min-w-0 text-sm font-bold text-muted">
                Твой результат · {mine.scale}
                {mine.partner?.display_name && (
                  <span className="block truncate font-semibold">🤝 в паре с {mine.partner.display_name}</span>
                )}
              </span>
              <span className="num shrink-0 text-lg font-black">
                {mine.is_pr && '🏆 '}
                {formatScore(wod.score_type, Number(mine.score), mine.capped)}
              </span>
            </div>
            {mine.logged_by && (
              <button
                onClick={unlink}
                className="mt-2 h-12 w-full rounded-2xl border border-line font-bold text-muted active:scale-[0.98]"
              >
                Отвязаться
              </button>
            )}
          </>
        ) : (
          <button
            onClick={() => openLog(wod)}
            className="mt-3 h-12 w-full rounded-2xl bg-accent font-extrabold tracking-wide text-white active:scale-[0.98]"
          >
            ЗАПИСАТЬ РЕЗУЛЬТАТ
          </button>
        ))}

      <div className="mt-2.5 flex items-center justify-between text-[13px] text-muted">
        <span>{future ? 'Появится у атлетов в этот день' : isLoggable(wod) ? `Уже записали: ${count}` : ''}</span>
        {coach && count === 0 && (
          <button onClick={remove} className="font-semibold text-muted underline">
            Удалить
          </button>
        )}
      </div>
    </div>
  );
}
