import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MushafSheet } from '../../components/mushaf/MushafSheet';
import { MushafStatus } from '../../components/mushaf/MushafStatus';
import { PageChip } from '../../components/mushaf/PageChip';
import { ViewSheet } from '../../components/mushaf/ViewSheet';
import { useWordSheet } from '../../components/mushaf/use-word-sheet';
import { useMe } from '../../lib/me';
import { PlusButton } from '../../components/ui/PlusButton';
import { Chip } from '../../components/ui/Chip';
import { Spinner } from '../../components/ui/Spinner';
import { enqueueRep, useMyWeek, usePastWeek, useReadingWeeks, type StudentWeek } from '../../lib/api/reading';
import { defaultPastPart, lateCount, remain, resolveWeekParam, stepWeek, debts, swipeSpot } from '../../lib/catchup';
import { statusLabel, statusTone, weekRangeLabel, type StatusDict } from '../../lib/group-progress';
import { fmt, useT } from '../../lib/i18n';
import { fmtLeft, pace, paceChip, weekdayTime, type Part } from '../../lib/hifz-week';
import { useMushaf } from '../../lib/mushaf';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { haptic, tick, useWakeLock } from '../../lib/feedback';
import { toast } from '../../lib/toast';
import { useNow } from '../../lib/use-now';
import { PageHeader } from '../../components/ui/PageHeader';

const ClockIcon = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 flex-none" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
const WeekIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3.5" y="5" width="17" height="15" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
);
const Chevron = ({ up }: { up: boolean }) => (
  <svg viewBox="0 0 24 24" className={`h-4 w-4 flex-none transition-transform ${up ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 9l6 6 6-6" />
  </svg>
);
const UndoIcon = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </svg>
);

/**
 * Карточка части недели (.sg в reference): «A Стр. 64 12/30 Чт 21:00» и полоса прогресса. В прошлой неделе вместо
 * дня урока — статус части «✗ Не дошёл / ⏱ Позже · Пт 18.12 / ✓ Вовремя» (progress-catchup AC-9).
 */
function PartCard({ w, part, active, onClick, dict }: { w: StudentWeek; part: Part; active: boolean; onClick: () => void; dict: StatusDict }) {
  const t = useT();
  const p = w.parts[part];
  const st = w.past && p.status ? p.status : null;
  const page = part === 'A' ? w.page_a : w.page_b;
  const done = p.count >= w.reps;
  const tone = part === 'A' ? 'gold' : 'teal';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`relative flex min-h-[64px] min-w-0 items-center gap-2.5 overflow-hidden rounded-[18px] border px-3 pb-3.5 pt-2.5 text-left transition-all ${
        active ? (tone === 'gold' ? 'border-gold/50 bg-gold/10' : 'border-teal/50 bg-teal/10') : 'border-line bg-surface opacity-80'
      }`}
    >
      <span
        className={`flex h-7 w-7 flex-none items-center justify-center rounded-[10px] text-[13px] font-extrabold ${
          active ? (tone === 'gold' ? 'bg-gold text-bg' : 'bg-teal text-bg') : 'bg-surface2 text-muted'
        }`}
      >
        {part}
      </span>
      <span className="min-w-0 whitespace-nowrap text-[13px] leading-tight">
        <b className="block text-[15px]">
          {t.reading.page} {page}
        </b>
        <span className={`num font-semibold ${done ? 'text-ok' : ''}`}>
          {p.count}/{w.reps}
        </span>
        {st ? (
          <em className={`mt-0.5 block text-xs font-bold not-italic ${statusTone(st)}`} data-testid="part-status">
            {statusLabel({ status: st, reached_on: p.reached_on ?? null, n: p.count }, w.reps, dict)}
          </em>
        ) : (
          <em className="ml-1.5 text-xs not-italic text-dim">{weekdayTime(p.to, t.time)}</em>
        )}
      </span>
      <span className="absolute inset-x-0 bottom-0 h-1 bg-line/60">
        <i className={`block h-full rounded-r ${done ? 'bg-ok' : tone === 'gold' ? 'bg-gold' : 'bg-teal'}`} style={{ width: `${Math.min(100, (p.count / w.reps) * 100)}%` }} />
      </span>
    </button>
  );
}

/**
 * «Чтение» — главный экран ученика (AC-21…25, 27, 28): карточки частей A/B, темп и «До урока», лист текущей страницы,
 * +1 и отмена. Нажатия сразу видны на экране и уходят на сервер через офлайн-очередь (lib/api/reading.ts).
 * Дочитывание (progress-catchup AC-8…AC-14): в раскрытых карточках — «‹ неделя ›», прошлая неделя открывается
 * ссылкой /?week=…&part=… и не запоминается на устройстве (AC-9): без параметра — всегда текущая.
 */
export function ReadingPage() {
  const t = useT();
  const nav = useNavigate();
  const prefs = usePrefs();
  const now = useNow();
  const week = useMyWeek(now);
  const [sp, setSp] = useSearchParams();
  // Список недель нужен для строки «⏱ Долг», свайпа, ‹ › и проверки ссылки — грузится всегда (один лёгкий RPC, кэш)
  const weeksQ = useReadingWeeks(true);
  const weekList = weeksQ.data?.weeks.map((x) => x.week_start);
  const cur = week.data?.week_start ?? weeksQ.data?.current;
  const sel = resolveWeekParam(sp, weekList, cur);
  const past = usePastWeek(sel.week, now);
  const bad = sel.invalid || Boolean(past.codeError);
  // Ссылка не на неделю ученика (или сервер ответил no_page) — текущая неделя и тост (AC-8)
  useEffect(() => {
    if (!bad) return;
    toast(t.reading.noPastPage);
    setSp({}, { replace: true });
  }, [bad, setSp, t.reading.noPastPage]);
  const goWeek = (wk: string | null, p?: Part) => setSp(wk ? { week: wk, ...(p ? { part: p } : {}) } : {}, { replace: true });
  const dict: StatusDict = { onTime: t.progress.stOnTime, late: t.progress.stLate, missed: t.progress.stMissed, running: t.progress.stRunning, days: t.time.days };
  const { mushaf, error: mError, retry } = useMushaf();
  const me = useMe();
  // AC-32: нажатие на слово — шторка ошибки; свои ошибки красным на листе
  const words = useWordSheet({ mushaf, userId: me.data?.profile.id, staff: false });
  const loc = useLocation();
  // С «Недели» можно открыть конкретную часть (нажатие на карточку, как в reference)
  const [manual, setManual] = useState<Part | null>(() => (loc.state as { part?: Part } | null)?.part ?? null);
  const [view, setView] = useState(false);
  const [glowKey, setGlowKey] = useState(0);
  const [turn, setTurn] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  // Чистый лист (решение 2026-12-22): нижнее меню и док — по нажатию на лист; выбор запоминается на устройстве
  const chrome = prefs.readingChrome;
  useEffect(() => {
    if (chrome) return;
    document.documentElement.dataset.immersive = '1';
    return () => {
      delete document.documentElement.dataset.immersive;
    };
  }, [chrome]);
  const lastTap = useRef(0);
  const cw = week.data;
  const isPast = Boolean(sel.week);
  const w = isPast ? past.data : cw;
  useWakeLock(Boolean(w?.assigned), prefs.awake);

  const autoPart: Part = cw && now >= cw.parts.A.to ? 'B' : 'A';
  const autoKey = cw ? cw.week_start + autoPart : '';
  // Сменилась неделя или часть — ручной выбор карточки сбрасывается (renderedKey в reference)
  const [seenKey, setSeenKey] = useState(autoKey);
  if (seenKey !== autoKey) {
    if (seenKey) setManual(null); // первая загрузка недели — не сброс
    setSeenKey(autoKey);
  }
  // Неделя закончилась (воскресный урок прошёл): пока сервер не ответил, неделя построена на устройстве (rollWeek) —
  // запросить настоящую. Без сети повторит refetchInterval.
  const refetch = week.refetch;
  const local = Boolean(w?._local);
  useEffect(() => {
    if (local) void refetch();
  }, [local, refetch]);

  if (isPast && !w) {
    // Без сети открывается только прошлая неделя, уже загруженная на этом устройстве (AC-14)
    const offline = (past.isError && !past.codeError) || past.fetchStatus === 'paused';
    return offline ? (
      <div className="card mt-2 text-center" data-testid="week-not-loaded">
        <p className="mb-3">{t.reading.weekNotLoaded}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void past.refetch()}>
            {t.common.retry}
          </button>
          <button type="button" className="h-12 rounded-2xl border border-line bg-surface px-5 font-bold" onClick={() => goWeek(null)}>
            {t.reading.toThisWeek}
          </button>
        </div>
      </div>
    ) : (
      <Spinner />
    );
  }

  if (!w) {
    if (week.isError)
      return (
        <div className="card mt-2 text-center">
          <p className="mb-3">{t.reading.loadFail}</p>
          <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void week.refetch()}>
            {t.common.retry}
          </button>
        </div>
      );
    return <Spinner />;
  }

  if (!w.assigned) {
    // AC-22: страница не назначена — кнопки +1 нет, остальные разделы работают
    return (
      <>
        <PageHeader title={t.tabs.reading} />
        <div className="card flex flex-col items-center gap-3 py-10 text-center" data-testid="no-page">
          <div className="font-hafs text-4xl text-gold" aria-hidden>
            ﷽
          </div>
          <b className="text-lg">{t.reading.noPage}</b>
          <p className="max-w-[300px] text-sm text-muted">{t.reading.noPageHint}</p>
        </div>
      </>
    );
  }

  // Прошлая неделя: часть из ссылки, иначе первая недочитанная; темпа и нормы дня там нет (AC-9)
  const part = isPast ? (sel.part ?? defaultPastPart(w.parts, w.reps)) : (manual ?? autoPart);
  const pt = w.parts[part];
  const page = (part === 'A' ? w.page_a : w.page_b)!;
  const p = pace({ count: pt.count, beforeToday: pt.before_today, reps: w.reps, from: pt.from, to: pt.to, now });
  const chip = isPast ? null : paceChip(p, true, t.time);
  const goal = p.started && p.rem > 0 && p.daysLeft > 0;
  const rem = remain(pt.count, w.reps);
  // AC-11: в прошлой неделе «Отмена» — только для прочтений после урока
  const canUndo = isPast ? lateCount(pt.count, pt.on_time) > 0 : pt.count > 0;
  const prevW = weekList ? stepWeek(weekList, cur ?? null, sel.week, -1) : undefined;
  const nextW = isPast ? (weekList ? stepWeek(weekList, cur ?? null, sel.week, 1) : null) : undefined;
  const pickPart = (g: Part) => (isPast ? goWeek(w.week_start, g) : setManual(g));
  // Свайп по листу — соседняя страница ученика (решение 2026-12-22, как в мусхафе: вправо — следующая)
  const swipe = (dir: -1 | 1) => {
    const to = swipeSpot(weeksQ.data, { page_a: cw?.page_a ?? null, page_b: cw?.page_b ?? null }, { week: sel.week, part }, dir);
    if (!to) return;
    setTurn(dir);
    if (to.week) goWeek(to.week, to.part);
    else {
      goWeek(null);
      setManual(to.part);
    }
    window.scrollTo({ top: 0 });
  };
  const allDebts = debts(weeksQ.data).filter((d) => !(isPast && d.week_start === w.week_start && d.part === part));
  const debtRow = allDebts.length ? { d: allDebts[0], more: allDebts.length - 1 } : null;

  const add = () => {
    const ts = Date.now();
    if (ts - lastTap.current < 300) return; // AC-23: два нажатия быстрее 300 мс — одно
    lastTap.current = ts;
    const hit = pt.count + 1 === w.reps;
    enqueueRep(week.uid!, 'add', w.week_start, part);
    haptic(hit);
    tick(hit);
    if (hit) {
      setGlowKey((k) => k + 1);
      toast(t.reading.ready);
    }
  };
  const undo = () => {
    if (!canUndo) return;
    enqueueRep(week.uid!, 'undo', w.week_start, part);
    haptic();
  };

  return (
    <>
      {/* Верх экрана — одна тонкая строка «A · Стр. 64 · 12/30 ▾» + «Неделя» и «Aa» иконками (reading-compact): карточки
          A/B и темп занимали треть экрана над листом. Нажатие на строку раскрывает карточки для смены части, повторное —
          сворачивает; состояние запоминается на устройстве (prefs.partsOpen). */}
      <div className="flex items-center gap-2" data-testid="parts-bar">
        <button
          type="button"
          onClick={() => savePrefs({ partsOpen: !prefs.partsOpen })}
          aria-expanded={prefs.partsOpen}
          aria-controls="parts"
          aria-label={`${fmt(t.reading.part, { p: part })} · ${t.reading.page} ${page} · ${pt.count}/${w.reps}. ${prefs.partsOpen ? t.reading.partsHide : t.reading.partsShow}`}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-surface pl-1.5 pr-3 text-left active:scale-[0.98]"
          data-testid="parts-toggle"
        >
          <span
            className={`flex h-8 w-8 flex-none items-center justify-center rounded-full text-[13px] font-extrabold text-bg ${part === 'A' ? 'bg-gold' : 'bg-teal'}`}
            aria-hidden
          >
            {part}
          </span>
          <span className="num flex min-w-0 flex-1 items-center gap-1.5 whitespace-nowrap text-[14px]">
            <b className="flex-none">
              {t.reading.page} {page}
            </b>
            <span className={`flex-none font-semibold ${pt.count >= w.reps ? 'text-ok' : 'text-muted'}`}>
              {pt.count}/{w.reps}
              {pt.count >= w.reps && ' ✓'}
            </span>
            {chip && pt.count < w.reps && <span title={chip.text} className={`min-w-0 truncate text-[12.5px] font-semibold ${chip.kind === 'bad' ? 'text-err' : chip.kind === 'ok' ? 'text-ok' : chip.kind === 'warn' ? 'text-gold' : 'text-muted'}`}>{chip.text}</span>}
          </span>
          <span className="text-muted">
            <Chevron up={prefs.partsOpen} />
          </span>
        </button>
        <Link to="/week" aria-label={t.common.week} title={t.common.week} className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-line bg-surface text-gold">
          <WeekIcon />
        </Link>
        <button type="button" onClick={() => setView(true)} aria-label={t.view.title} className="h-11 w-11 flex-none rounded-full border border-line bg-surface2 text-[15px] font-bold text-gold">
          Aa
        </button>
      </div>
      {week.pending > 0 && (
        <div className="pt-2" data-testid="pending">
          <Chip kind="warn">{fmt(t.reading.pending, { n: week.pending })}</Chip>
        </div>
      )}
      {/* «⏱ Долг» (решение человека 2026-12-22): первая недочитанная часть прошлых недель — одно нажатие вместо
          листания недель. В прошлой неделе — следующий долг, кроме открытого сейчас. */}
      {debtRow && (
        <button
          type="button"
          onClick={() => goWeek(debtRow.d.week_start, debtRow.d.part)}
          aria-label={fmt(t.reading.debtAria, { page: debtRow.d.page, n: debtRow.d.count, reps: debtRow.d.reps })}
          className="mt-2 flex h-11 w-full items-center gap-2 rounded-full border border-err/40 bg-err/10 px-4 text-left text-[13.5px] font-bold text-err active:scale-[0.98]"
          data-testid="debt-row"
        >
          <span className="num min-w-0 flex-1 truncate">
            {fmt(isPast ? t.reading.debtNext : t.reading.debt, { page: debtRow.d.page, n: debtRow.d.count, reps: debtRow.d.reps })}
          </span>
          {debtRow.more > 0 && <span className="num flex-none text-[12.5px] font-semibold">{fmt(t.reading.debtMore, { n: debtRow.more })}</span>}
          <span aria-hidden className="flex-none">
            ›
          </span>
        </button>
      )}
      {/* AC-9: прошлая неделя — плашка над листом и кнопка назад к текущей */}
      {isPast && (
        <div className="mt-2 flex items-center gap-2 rounded-2xl border border-gold/40 bg-gold/10 py-1.5 pl-3 pr-1.5" data-testid="past-banner">
          <div className="min-w-0 flex-1 text-[13px] leading-tight">
            <b className="num block">{fmt(t.reading.pastWeek, { range: weekRangeLabel(w.week_start).replace(/ /g, '\u00a0') })}</b>
            <span className="text-muted">{t.reading.pastHint}</span>
          </div>
          <button
            type="button"
            onClick={() => goWeek(null)}
            className="h-11 flex-none rounded-full border border-line bg-surface px-3 text-[13px] font-bold text-gold"
            data-testid="to-this-week"
          >
            {t.reading.toThisWeek}
          </button>
        </div>
      )}
      {prefs.partsOpen && (
        <div id="parts" className="pt-2">
          {/* AC-8: «‹ Эта неделя ›» — листание по неделям ученика (недели без страницы сервер не отдаёт) */}
          {/* Как в Коране — справа налево: следующая неделя слева (‹), прошлая справа (›); решение 2026-12-22 */}
          <div className="mb-2 flex h-11 items-center gap-2" data-testid="week-nav">
            <button
              type="button"
              disabled={nextW === undefined}
              onClick={() => nextW !== undefined && goWeek(nextW)}
              aria-label={t.reading.nextWeek}
              className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
              data-testid="week-nav-next"
            >
              ‹
            </button>
            <div className="num min-w-0 flex-1 truncate text-center text-[15px] font-extrabold" data-testid="week-nav-label">
              {isPast ? weekRangeLabel(w.week_start) : t.reading.thisWeek}
            </div>
            <button
              type="button"
              disabled={prevW === undefined}
              onClick={() => prevW !== undefined && goWeek(prevW)}
              aria-label={t.reading.prevWeek}
              className="h-11 w-11 flex-none rounded-full border border-line bg-surface text-xl font-black text-gold disabled:opacity-35"
              data-testid="week-nav-prev"
            >
              ›
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {/* Справа налево, как листается лист: A справа, B слева — свайп по листу ведёт к соседней карточке */}
            {(['B', 'A'] as const).map((g) => (
              <PartCard key={g} w={w} part={g} active={g === part} onClick={() => pickPart(g)} dict={dict} />
            ))}
          </div>
          {!isPast && (
            <div className="flex min-h-[40px] flex-wrap items-center gap-2 pt-2 text-[13.5px] text-muted">
              {chip && <Chip kind={chip.kind}>{chip.text}</Chip>}
              {p.rem > 0 && p.left > 0 && (
                <span className="num inline-flex items-center gap-1.5">
                  <ClockIcon />
                  {t.reading.toLesson}: {fmtLeft(p.left, t.time)}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Место под док с +1 — только когда док показан; на чистом листе лист идёт до маленькой +1 без пустоты
          (решение 2026-12-22, скриншоты человека) */}
      <div
        className={`mt-2 ${chrome ? 'pb-[150px]' : 'pb-0'}`}
        data-testid="reading-sheet"
        onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const s0 = touch.current;
          touch.current = null;
          if (!s0) return;
          const dx = e.changedTouches[0].clientX - s0.x;
          const dy = e.changedTouches[0].clientY - s0.y;
          // Порог и направление — как на экране «Мусхаф»: вертикальная прокрутка листа свайпом не считается
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) swipe(dx > 0 ? 1 : -1);
        }}
      >
        {mushaf ? (
          <>
            <PageChip mushaf={mushaf} page={page} action={t.mushaf.open} onClick={() => nav(`/mushaf?p=${page}`)} />
            {/* Нажатие на лист — показать / скрыть меню и док; шторка слова — удержанием (решение 2026-12-22) */}
            <MushafSheet
              mushaf={mushaf}
              page={page}
              turn={turn}
              marks={words.marks}
              onWordTap={words.onWordTap}
              holdToMark
              onSheetTap={() => savePrefs({ readingChrome: !chrome, sheetHint: true })}
            />
          </>
        ) : (
          <MushafStatus error={mError} retry={retry} />
        )}
      </div>

      {/* Чистый лист: только маленькая +1 у нижнего края; док и меню — по нажатию на лист */}
      {/* 1. Разовая подсказка (ревью дизайна 2026-12-22): без меню новичок не находил разделы и не знал про удержание.
          Пропускает нажатия к листу; исчезает после первого нажатия на лист */}
      {!chrome && !prefs.sheetHint && (
        <div
          className="dock-pos-low pointer-events-none fixed inset-x-4 z-20 mx-auto mb-[90px] max-w-[360px] rounded-2xl border border-line bg-surface/95 px-4 py-2.5 text-center text-[14px] font-semibold shadow-xl backdrop-blur md:left-64"
          data-testid="sheet-hint"
        >
          {t.reading.sheetHint}
        </div>
      )}
      {!chrome && (
        <div className="dock-pos-low pointer-events-none fixed inset-x-0 z-20 flex justify-center md:left-64" data-testid="plus-small">
          <div className="pointer-events-auto">
            <PlusButton part={part} count={pt.count} reps={w.reps} label={t.reading.plus} onPress={add} glowKey={glowKey} small />
          </div>
        </div>
      )}
      {/* Док с +1 (#dock в reference): отмена слева, норма на сегодня справа */}
      {chrome && (
      <div className="dock-pos fixed inset-x-3 z-20 mx-auto grid max-w-[520px] grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[32px] border border-line bg-surface/90 px-4 pb-3 pt-2.5 shadow-2xl backdrop-blur-xl md:left-64">
        <div className="flex">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            aria-label={t.reading.undo}
            className="flex h-[54px] w-[54px] items-center justify-center rounded-full border border-line bg-surface2 text-muted active:scale-95 disabled:opacity-35"
            data-testid="undo"
          >
            <UndoIcon />
          </button>
        </div>
        <PlusButton part={part} count={pt.count} reps={w.reps} label={t.reading.plus} onPress={add} glowKey={glowKey} />
        {isPast ? (
          // AC-9: в прошлой неделе нормы дня нет — только сколько осталось до цели той недели
          <div className="flex flex-col items-end text-right" data-testid="past-remain">
            <b className={`num text-[17px] leading-tight ${rem.done ? 'text-ok' : 'text-gold'}`}>
              {rem.done ? t.reading.doneShort : fmt(t.reading.left, { k: rem.k })}
            </b>
          </div>
        ) : (
          <div className="flex flex-col items-end text-right" data-testid="today">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-dim">{t.time.today}</span>
            <b className="num text-2xl leading-tight tracking-tight">
              {goal ? (
                <>
                  {p.doneToday}
                  <i className="text-[15px] font-semibold not-italic text-muted">/{p.target}</i>
                </>
              ) : (
                p.doneToday
              )}
            </b>
            <span className="mt-0.5 text-[11.5px] font-semibold text-gold">{p.rem ? `${t.reading.remain} ${p.rem}` : `✓ ${t.time.done}`}</span>
          </div>
        )}
      </div>
      )}
      <ViewSheet open={view} onClose={() => setView(false)} />
      {words.node}
    </>
  );
}
