import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ProgressRing } from '../../components/ui/ProgressRing';
import { Chip } from '../../components/ui/Chip';
import type { PastWeek, StudentStats, StudentWeek } from '../../lib/api/reading';
import type { WeekRow } from '../../lib/api/group';
import { catchUpHref } from '../../lib/catchup';
import { statusLabel, statusTone, type PartStatus, type StatusDict } from '../../lib/group-progress';
import { fmt, useT } from '../../lib/i18n';
import { dateKey, ddmm, dowOf, fmtLeft, pace, paceChip, partStroke, weekdayTime, type Part } from '../../lib/hifz-week';
import { pageTitle, useMushaf } from '../../lib/mushaf';

const ReadIco = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5A1.5 1.5 0 0 0 4 20.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v15h5.5c.8 0 1.5.7 1.5 1.5z" />
  </svg>
);
const OkIco = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

const H2 = ({ children }: { children: ReactNode }) => <h2 className="h-section">{children}</h2>;

/**
 * Содержимое экрана «Неделя» (AC-29, vWeek в reference): «До урока» с кольцом A+B / 2×цель и лентой 8 дней,
 * карточки частей с чипом сдачи, «Активность», «Итоги», «Прошлые недели». readOnly — для карточки ученика у устаза (этап 2).
 */
export function WeekView({
  week: w,
  stats,
  now,
  readOnly = false,
  onOpenPart,
  weekRows,
}: {
  week: StudentWeek;
  stats?: StudentStats;
  now: number;
  readOnly?: boolean;
  onOpenPart?: (p: Part) => void;
  /** Строки week_pages с отметками и комментариями устаза (прошлые недели). */
  weekRows?: WeekRow[];
}) {
  const t = useT();
  const nav = useNavigate();
  const { mushaf } = useMushaf();
  const today = dateKey(now);
  const dict: StatusDict = { onTime: t.progress.stOnTime, late: t.progress.stLate, missed: t.progress.stMissed, running: t.progress.stRunning, days: t.time.days };

  /**
   * «Прошлые недели» (progress-catchup AC-17): статус каждой части вместо одного чипа на неделю; у ученика у части
   * «✗ Не дошёл» — «Дочитать A». Импортированная неделя и старый кеш без статусов — прежний чип «вовремя / не успел».
   */
  const pastStatus = (x: PastWeek) => {
    if (x.imported || !x.a_status || !x.b_status) {
      return <Chip kind={x.on_time ? 'ok' : 'warn'}>{x.on_time ? `✓ ${t.week.weeksOn}` : t.week.late}</Chip>;
    }
    const cells: [Part, PartStatus, string | null | undefined, number][] = [
      ['A', x.a_status, x.a_reached_on, x.a],
      ['B', x.b_status, x.b_reached_on, x.b],
    ];
    return (
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5" data-testid="past-parts">
        {cells.map(([g, st, on, n]) => (
          <span key={g} className="inline-flex flex-wrap items-center gap-2">
            <span className={`num text-[13.5px] font-bold ${statusTone(st)}`} data-testid={`past-status-${g}`} data-status={st}>
              {g} {statusLabel({ status: st, reached_on: on ?? null, n }, x.reps, dict)}
              {st === 'missed' && ` · ${n}/${x.reps}`}
            </span>
            {st === 'missed' && !readOnly && (
              <button
                type="button"
                onClick={() => nav(catchUpHref(x.week_start, g))}
                className="h-11 rounded-full border border-gold/50 bg-gold/10 px-3.5 text-[13.5px] font-bold text-gold"
                data-testid={`catch-up-${g}`}
              >
                {fmt(t.week.catchUpPart, { p: g })}
              </button>
            )}
          </span>
        ))}
      </div>
    );
  };
  const autoPart: Part = now >= w.parts.A.to ? 'B' : 'A';
  const pa = (g: Part) => pace({ count: w.parts[g].count, beforeToday: w.parts[g].before_today, reps: w.reps, from: w.parts[g].from, to: w.parts[g].to, now });
  const pcs = pa(autoPart);
  const tot = w.parts.A.count + w.parts.B.count;
  const max = Math.max(10, ...w.days.map((d) => d.a + d.b));

  const verdictRow = (wk: string) => {
    const r = weekRows?.find((x) => x.week_start === wk);
    if (!r || (r.a_passed === null && r.b_passed === null && !r.a_comment && !r.b_comment)) return null;
    return (
      <div className="w-full" data-testid="past-verdict">
        <div className="flex flex-wrap gap-1.5">
          {(['A', 'B'] as const).map((g) => {
            const v = g === 'A' ? r.a_passed : r.b_passed;
            return v === null ? null : (
              <Chip key={g} kind={v ? 'ok' : 'bad'}>
                {g} · {v ? `${t.week.passedShort} ✓` : t.week.notPassedShort}
              </Chip>
            );
          })}
        </div>
        {(['A', 'B'] as const).map((g) => {
          const c = g === 'A' ? r.a_comment : r.b_comment;
          return c ? (
            <p key={g} className="mt-1 text-sm text-gold [overflow-wrap:anywhere]">
              {g}: {c}
            </p>
          ) : null;
        })}
      </div>
    );
  };

  const card = (g: Part) => {
    const page = (g === 'A' ? w.page_a : w.page_b)!;
    const c = w.parts[g].count;
    const done = c >= w.reps;
    const pc = pa(g);
    const chip = paceChip(pc, false, t.time);
    const passed = g === 'A' ? w.verdicts.a_passed : w.verdicts.b_passed;
    const comment = g === 'A' ? w.verdicts.a_comment : w.verdicts.b_comment;
    const Tag = readOnly || !onOpenPart ? 'div' : 'button';
    return (
      <Tag
        key={g}
        {...(Tag === 'button' ? { type: 'button' as const, onClick: () => onOpenPart?.(g) } : {})}
        className={`card mb-3 block w-full text-left ${g === 'A' ? 'bg-gradient-to-br from-gold/10 to-surface to-60%' : 'bg-gradient-to-br from-teal/10 to-surface to-60%'}`}
      >
        <div className="flex items-center gap-3.5">
          <div className="relative h-[76px] w-[76px] flex-none">
            <ProgressRing value={c / w.reps} colorClass={partStroke(g, done)} width={8} className="h-full w-full" />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <b className="num text-xl">{c}</b>
              <span className="text-[10px] text-muted">/ {w.reps}</span>
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className={`text-[11.5px] font-extrabold tracking-wider ${g === 'A' ? 'text-gold' : 'text-teal'}`}>{(g === 'A' ? t.week.partA : t.week.partB).toUpperCase()}</div>
            <div className="text-[19px] font-bold">
              {t.reading.page} {page}
            </div>
            {mushaf && <div className="truncate text-sm text-muted">{pageTitle(mushaf, page)}</div>}
          </div>
        </div>
        {/* Чипы — отдельной строкой: на 390px длинный «Сегодня x/норма · последний день» не сжимает карточку */}
        {(chip || passed !== null) && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {chip && <Chip kind={chip.kind}>{chip.text}</Chip>}
            {passed !== null && <Chip kind={passed ? 'ok' : 'bad'}>{passed ? t.week.passed : t.week.notPassed}</Chip>}
          </div>
        )}
        {comment && <p className="mt-2 text-sm text-gold [overflow-wrap:anywhere]">{comment}</p>}
        <div className="mt-3.5 flex justify-between border-t border-line pt-3 text-[13px] text-muted">
          <span>
            {t.reading.lesson} {weekdayTime(w.parts[g].to, t.time)}
          </span>
          <span className="num font-semibold text-text">{pc.rem ? fmtLeft(pc.left, t.time) : '✓'}</span>
        </div>
      </Tag>
    );
  };

  return (
    <>
      <div className="card bg-gradient-to-bl from-gold/10 to-surface to-50%">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-muted">{t.reading.toLesson}</div>
            <div className="num mt-0.5 text-[32px] font-bold leading-tight tracking-tight text-gold">{pcs.rem || pcs.left > 0 ? fmtLeft(pcs.left, t.time) : '✓'}</div>
            <div className="mt-0.5 text-sm text-muted">
              {t.reading.lesson} {weekdayTime(w.parts[autoPart].to, t.time)} · <span className="text-gold">{autoPart === 'A' ? t.week.partA : t.week.partB}</span>
            </div>
          </div>
          <div className="relative h-[92px] w-[92px] flex-none">
            <ProgressRing value={tot / (2 * w.reps)} colorClass="stroke-gold" width={8} className="h-full w-full" />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <b className="num text-[22px]">{tot}</b>
              <span className="text-[10px] text-muted">/ {2 * w.reps}</span>
            </div>
          </div>
        </div>
        {/* Лента 8 дней: галочка — день с прочтением, книжка — день урока (Чт и Вс) */}
        <div className="mt-4 grid grid-cols-8 border-t border-line pt-3.5" data-testid="timeline">
          {w.days.map((d, i) => {
            const isT = d.date === today;
            const past = d.date < today;
            const les = i === 4 || i === 7;
            const has = d.any > 0;
            const ring = les ? (has ? 'border-teal bg-teal text-bg' : 'border-teal text-teal') : has ? 'border-gold bg-gold text-bg' : isT ? 'border-gold' : past ? 'border-dashed border-line opacity-60' : 'border-line';
            return (
              <div key={d.date} className="flex flex-col items-center gap-1.5">
                <i className={`flex h-[26px] w-[26px] items-center justify-center rounded-full border-[1.5px] ${ring} ${isT ? 'ring-[3px] ring-gold/20' : ''}`}>
                  {les ? <ReadIco /> : has ? <OkIco /> : null}
                </i>
                <small className={`text-[10.5px] ${isT ? 'font-bold text-gold' : 'text-dim'}`}>{t.time.days[dowOf(d.date)]}</small>
              </div>
            );
          })}
        </div>
      </div>
      <div className="h-3" />
      {card('A')}
      {card('B')}

      <H2>{t.week.activity}</H2>
      <div className="card">
        <div className="flex h-[110px] items-end gap-1.5 pt-1.5">
          {w.days.map((d) => {
            const n = d.a + d.b;
            return (
              <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <em className="num text-[11px] not-italic text-muted">{n || ''}</em>
                <div className="flex w-full max-w-[26px] flex-col-reverse overflow-hidden rounded-lg bg-surface2" style={{ height: `${Math.max(4, (n / max) * 100)}%` }}>
                  <i className="block bg-gold" style={{ height: `${n ? (d.a / n) * 100 : 0}%` }} />
                  <i className="block bg-teal" style={{ height: `${n ? (d.b / n) * 100 : 0}%` }} />
                </div>
                <small className={`text-[11px] ${d.date === today ? 'font-bold text-gold' : 'text-dim'}`}>{t.time.days[dowOf(d.date)]}</small>
              </div>
            );
          })}
        </div>
      </div>

      {stats && (
        <>
          <H2>{t.week.summary}</H2>
          <div className="grid grid-cols-3 gap-2.5" data-testid="summary">
            {[
              { v: stats.streak, l: t.week.streak, c: 'text-gold' },
              { v: stats.total, l: t.week.total, c: '' },
              { v: stats.weeks_on_time, l: t.week.onTimeW, c: 'text-ok' },
              // AC-61: заучивание — уникальные аяты и полностью выученные суры из сданных фрагментов
              { v: stats.learned_ayahs ?? 0, l: t.hifz.learnedAyahs, c: 'text-gold' },
              { v: stats.learned_surahs ?? 0, l: t.hifz.learnedSurahs, c: 'text-teal' },
            ].map((s) => (
              <div key={s.l} className="rounded-[20px] border border-line bg-surface px-2 py-3.5 text-center">
                <b className={`num block text-[28px] leading-tight tracking-tight ${s.c}`}>{s.v}</b>
                <span className="mt-0.5 block text-xs leading-tight text-muted">{s.l}</span>
              </div>
            ))}
          </div>
          {(stats.passed_goals?.length ?? 0) > 0 && (
            <>
              <H2>{t.hifz.passedList}</H2>
              <div className="card px-4 py-1" data-testid="passed-goals">
                {stats.passed_goals!.map((x) => (
                  <div key={x.id} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
                    <b className="num min-w-0 flex-1 truncate">
                      {x.surah_name} {x.ayah_from}–{x.ayah_to}
                    </b>
                    <span className="num flex-none text-[13px] text-ok">✓ {ddmm(dateKey(Date.parse(x.verdict_at)))}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {stats.past_weeks.length > 0 && (
            <>
              <H2>{t.week.history}</H2>
              <div className="card px-4 py-1">
                {stats.past_weeks.map((x) => (
                  <div key={x.week_start} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line py-3 last:border-0">
                    <div className="min-w-0 flex-1">
                      <div className="num">
                        <b>{x.page_a}</b> · <b>{x.page_b}</b>
                      </div>
                      <div className="num text-[12.5px] text-muted">
                        {ddmm(x.week_start)} · A {x.a}/{x.reps} · B {x.b}/{x.reps}
                      </div>
                    </div>
                    {pastStatus(x)}
                    {/* Сдача прошлой недели (AC-16): часть B сдаётся уже в следующую неделю, поэтому отметки — и здесь */}
                    {verdictRow(x.week_start)}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

