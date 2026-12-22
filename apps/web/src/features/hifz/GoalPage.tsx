import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MushafSheet } from '../../components/mushaf/MushafSheet';
import { MushafStatus } from '../../components/mushaf/MushafStatus';
import { PageChip } from '../../components/mushaf/PageChip';
import { useWordSheet } from '../../components/mushaf/use-word-sheet';
import { PlusButton } from '../../components/ui/PlusButton';
import { Spinner } from '../../components/ui/Spinner';
import { Chip } from '../../components/ui/Chip';
import { enqueueGoalRep, useGoalNote, useGoalReady, useGoalVerdict, useGoalWithQueue } from '../../lib/api/goals';
import { fmt, useT } from '../../lib/i18n';
import { dateKey } from '../../lib/hifz-week';
import { inGoal } from '../../lib/goals';
import { isStaff, useMe } from '../../lib/me';
import { pagesOfRange, useMushaf } from '../../lib/mushaf';
import { errorText } from '../../lib/supabase';
import { haptic, tick } from '../../lib/feedback';
import { toast } from '../../lib/toast';
import { GoalStatusChip } from './GoalRow';
import { GoalEditSheet } from './GoalEditSheet';
import { dueText } from './goal-text';
import { BackButton } from '../../components/ui/PageHeader';
import { IconButton } from '../../components/ui/IconButton';
import { EditIcon } from '../../components/ui/icons';
import { savePrefs, usePrefs } from '../../lib/prefs';

const Arrow = ({ dir }: { dir: 'l' | 'r' }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={dir === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);
const UndoIcon = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </svg>
);

/**
 * Экран фрагмента (/hifz/:id, AC-53, AC-55, AC-59): шапка «<сура> · аяты с–по», срок, статус; листы с этими аятами —
 * как обычный мусхаф, без выделения фрагмента (изменено 2026-12-17), диапазон — строкой под листом; стрелки «Стр. p (1/2)».
 * Ученик: +1 и отмена (офлайн-очередь), кольцо — если задано «Повторений», «Замечание устаза», «Готов к сдаче» / «Ещё не готов»,
 * «Изменить» для своего несданного. Устаз: «Сдал» / «Не сдал», «Замечание к заучиванию», замечания на словах фрагмента.
 */
export function GoalPage() {
  const { id = '' } = useParams();
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const staff = isStaff(me.data?.role);
  const isToday = useCallback((at: number) => dateKey(at) === dateKey(Date.now()), []);
  const q = useGoalWithQueue(id, isToday);
  const g = q.data;
  const { mushaf, error: mErr, retry } = useMushaf();
  const pages = useMemo(() => (g && mushaf ? pagesOfRange(mushaf, g.surah, g.ayah_from, g.ayah_to) : []), [g, mushaf]);
  const [idx, setIdx] = useState(0);
  const [edit, setEdit] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [glowKey, setGlowKey] = useState(0);
  const [turn, setTurn] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const prefs = usePrefs();
  const lastTap = useRef(0);
  const ready = useGoalReady();
  const verdict = useGoalVerdict();
  const saveNote = useGoalNote();
  // Как на «Чтении» (решение 2026-12-22, видео человека): ученик считает повторения своего фрагмента — чистый лист,
  // меню и док по нажатию на лист (тот же выбор prefs.readingChrome), маленькая +1, ошибка — удержанием слова
  const counting = Boolean(q.data && q.data.user_id === me.data?.profile.id && q.data.status !== 'passed' && !staff);
  const clean = counting && !prefs.readingChrome;
  useEffect(() => {
    if (!clean) return;
    document.documentElement.dataset.immersive = '1';
    return () => {
      delete document.documentElement.dataset.immersive;
    };
  }, [clean]);
  const goalFor = useCallback((key: string) => (g && inGoal(key, g) ? g.id : undefined), [g]);
  const words = useWordSheet({ mushaf, userId: g?.user_id, staff, goalFor });
  const fail = (e: unknown) => toast(errorText(e, t));

  if (!g) {
    if (q.isError)
      return (
        <>
          <BackButton to={staff ? '/students' : '/hifz'} label={staff ? t.card.back : t.hifz.back} className="mb-3" />
          <div className="card py-8 text-center font-bold" data-testid="goal-not-found">
            {t.hifz.notFound}
          </div>
        </>
      );
    return <Spinner />;
  }

  const mine = g.user_id === me.data?.profile.id;
  const closed = g.status === 'passed';
  const page = pages[Math.min(idx, Math.max(0, pages.length - 1))];
  const group = me.data?.group;
  const canEdit = !closed && (staff || (mine && !g.by_ustaz));
  const noteVal = note ?? g.ustaz_note ?? '';

  const add = () => {
    const ts = Date.now();
    if (ts - lastTap.current < 300) return; // AC-23: два нажатия быстрее 300 мс — одно
    lastTap.current = ts;
    const hit = g.reps_target !== null && g.count + 1 === g.reps_target;
    enqueueGoalRep(q.uid!, 'add', g.id);
    haptic(hit);
    tick(hit);
    if (hit) setGlowKey((k) => k + 1);
  };
  const undo = () => {
    if (g.count === 0) return;
    enqueueGoalRep(q.uid!, 'undo', g.id);
    haptic();
  };

  const navBtn = 'flex h-12 w-12 flex-none items-center justify-center rounded-2xl border border-line bg-surface text-text active:scale-95 disabled:opacity-35';
  const big = 'min-h-12 flex-1 basis-36 rounded-2xl px-3 text-base font-extrabold disabled:opacity-50';

  return (
    <>
      <div className="card mb-3" data-testid="goal-head">
        {/* «Назад» — круглой кнопкой в строке заголовка, а не отдельной строкой над карточкой: лист фрагмента ближе к верху (reading-compact) */}
        <div className="flex items-start gap-2">
          <BackButton
            to={staff ? `/students/${g.user_id}` : '/hifz'}
            label={staff ? t.card.back : t.hifz.back}
            className="-ml-1 -mt-1"
            testid="goal-back"
          />
          <h1 className="num min-w-0 flex-1 pt-1 text-[22px] font-black leading-tight tracking-tight">
            {g.surah_name} · <span className="whitespace-nowrap">{fmt(t.hifz.ayahs, { a: g.ayah_from, b: g.ayah_to })}</span>
          </h1>
          <GoalStatusChip status={g.status} />
          {/* «Изменить» — иконкой ✎ в строке заголовка (решение 2026-12-22) */}
          {canEdit && group && (
            <IconButton label={t.hifz.edit} onClick={() => setEdit(true)} testid="goal-edit-btn" className="-mr-1 -mt-1">
              <EditIcon />
            </IconButton>
          )}
        </div>
        <div className="num mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span>{dueText(t, g.due_date)}</span>
          {g.by_ustaz && <span className="font-semibold text-gold">{t.hifz.byUstaz}</span>}
          {q.pending > 0 && <Chip kind="warn">{fmt(t.reading.pending, { n: q.pending })}</Chip>}
        </div>
        {!staff && g.ustaz_note && (
          <div className="mt-3 rounded-2xl border border-gold/30 bg-gold/10 px-3 py-2.5" data-testid="goal-note">
            <b className="block text-xs uppercase tracking-wider text-gold">{t.hifz.ustazNote}</b>
            <p className="mt-0.5 whitespace-pre-wrap text-[15px] [overflow-wrap:anywhere]">{g.ustaz_note}</p>
          </div>
        )}
        {!staff && mine && !closed && (
          <div className="mt-3 flex flex-wrap gap-2">
            {!staff && mine && !closed && (
              <button
                type="button"
                disabled={ready.isPending}
                onClick={() => ready.mutate({ id: g.id, ready: g.status !== 'ready' }, { onSuccess: () => haptic(), onError: fail })}
                className={`${big} ${g.status === 'ready' ? 'border border-line bg-surface2 text-text' : 'bg-accent text-onaccent'}`}
                data-testid="goal-ready"
              >
                {g.status === 'ready' ? t.hifz.notReady : t.hifz.ready}
              </button>
            )}

          </div>
        )}
      </div>

      {staff && (
        <div className="card mb-3 grid gap-3" data-testid="goal-staff">
          <b>{t.hifz.verdict}</b>
          <div className="flex gap-2">
            {([true, false] as const).map((p) => {
              const on = g.status === (p ? 'passed' : 'failed');
              return (
                <button
                  key={String(p)}
                  type="button"
                  aria-pressed={on}
                  disabled={verdict.isPending}
                  onClick={() => verdict.mutate({ id: g.id, passed: p }, { onSuccess: () => haptic(p), onError: fail })}
                  className={`${big} border ${
                    p ? (on ? 'border-ok bg-ok text-bg' : 'border-ok/40 bg-ok/10 text-ok') : on ? 'border-err bg-err text-bg' : 'border-err/40 bg-err/10 text-err'
                  }`}
                  data-testid={p ? 'verdict-passed' : 'verdict-failed'}
                >
                  {p ? t.hifz.verdictPassed : t.hifz.verdictFailed}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-dim">{t.hifz.verdictHint}</p>
          <label>
            <span className="mb-1 block text-sm font-semibold text-muted">{t.hifz.noteLabel}</span>
            <textarea
              rows={3}
              maxLength={1000}
              value={noteVal}
              onChange={(e) => setNote(e.target.value)}
              className="w-full resize-none rounded-2xl border border-line bg-surface2 px-4 py-3 text-base text-text"
              data-testid="goal-note-input"
            />
          </label>
          <button
            type="button"
            disabled={saveNote.isPending || note === null || note.trim() === (g.ustaz_note ?? '')}
            onClick={() =>
              saveNote.mutate(
                { id: g.id, note: noteVal },
                {
                  onSuccess: () => {
                    setNote(null);
                    toast(t.hifz.saved);
                  },
                  onError: fail,
                },
              )
            }
            className="min-h-12 rounded-2xl border border-line bg-surface2 px-3 font-extrabold text-gold disabled:opacity-50"
            data-testid="goal-note-save"
          >
            {t.hifz.noteSave}
          </button>
          <p className="text-xs text-dim">{t.hifz.wordsHint}</p>
        </div>
      )}

      {/* На чистом листе страницы листаются свайпом, номер — под листом */}
      {pages.length > 1 && !clean && (
        <div className="mb-2 flex items-center gap-2" data-testid="goal-pages">
          {/* Книга читается справа налево: левая стрелка — следующий лист */}
          <button type="button" className={navBtn} aria-label={t.mushaf.next} disabled={idx >= pages.length - 1} onClick={() => setIdx((i) => i + 1)}>
            <Arrow dir="l" />
          </button>
          <b className="num flex-1 text-center text-[15px]">{fmt(t.hifz.pageOf, { p: page, i: idx + 1, n: pages.length })}</b>
          <button type="button" className={navBtn} aria-label={t.mushaf.prev} disabled={idx === 0} onClick={() => setIdx((i) => i - 1)}>
            <Arrow dir="r" />
          </button>
        </div>
      )}

      <div
        className={clean ? 'pb-0' : !staff && mine ? 'pb-[150px]' : 'pb-6'}
        data-testid="goal-sheet"
        onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const s0 = touch.current;
          touch.current = null;
          if (!s0 || pages.length < 2) return;
          const dx = e.changedTouches[0].clientX - s0.x;
          const dy = e.changedTouches[0].clientY - s0.y;
          // Как на «Чтении» и «Мусхафе»: свайп вправо — следующая страница фрагмента (книга справа налево)
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) {
            const d = dx > 0 ? 1 : -1;
            const next = Math.min(pages.length - 1, Math.max(0, idx + d));
            if (next === idx) return;
            setIdx(next);
            setTurn(d);
          }
        }}
      >
        {mushaf && page ? (
          <>
            <PageChip mushaf={mushaf} page={page} action={t.mushaf.open} onClick={() => nav(`/mushaf?p=${page}`)} />
            <MushafSheet
              mushaf={mushaf}
              page={page}
              turn={turn}
              marks={words.marks}
              onWordTap={words.onWordTap}
              holdToMark={counting}
              onSheetTap={counting ? () => savePrefs({ readingChrome: !prefs.readingChrome, sheetHint: true }) : undefined}
            />
            {/* Диапазон фрагмента — одной строкой вне листа: на листе аяты не выделяются (AC-53) */}
            <p className="num mt-2 text-center text-[13px] font-semibold text-muted" data-testid="goal-range">
              {g.surah_name} · {fmt(t.hifz.ayahs, { a: g.ayah_from, b: g.ayah_to })}
              {pages.length > 1 && ` · ${idx + 1}/${pages.length}`}
            </p>
          </>
        ) : (
          <MushafStatus error={mErr} retry={retry} />
        )}
      </div>

      {/* Чистый лист: только маленькая +1, как на «Чтении» */}
      {clean && (
        <div className="dock-pos-low pointer-events-none fixed inset-x-0 z-20 flex justify-center md:left-64" data-testid="plus-small">
          <div className="pointer-events-auto">
            {g.reps_target ? (
              <PlusButton part="A" count={g.count} reps={g.reps_target} label={t.hifz.plus} onPress={add} glowKey={glowKey} small />
            ) : (
              <button
                type="button"
                aria-label={`${t.hifz.plus} ${g.count}`}
                onClick={add}
                className="flex h-[76px] w-[76px] select-none flex-col items-center justify-center rounded-full border-[3px] border-gold/40 bg-surface2 shadow-lg [touch-action:manipulation] active:scale-[0.93]"
                data-testid="plus"
              >
                <span className="num text-[26px] font-bold leading-none tracking-tight">{g.count}</span>
                <span className="mt-0.5 text-[11px] font-bold text-gold">+1</span>
              </button>
            )}
          </div>
        </div>
      )}
      {!staff && mine && !clean && (
        <div className="dock-pos fixed inset-x-3 z-20 mx-auto grid max-w-[520px] grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[32px] border border-line bg-surface/90 px-4 pb-3 pt-2.5 shadow-2xl backdrop-blur-xl md:left-64">
          {closed ? (
            <p className="col-span-3 py-3 text-center font-bold text-ok" data-testid="goal-closed">
              {t.hifz.closed}
            </p>
          ) : (
            <>
              <div className="flex">
                <button
                  type="button"
                  onClick={undo}
                  disabled={g.count === 0}
                  aria-label={t.hifz.undo}
                  className="flex h-[54px] w-[54px] items-center justify-center rounded-full border border-line bg-surface2 text-muted active:scale-95 disabled:opacity-35"
                  data-testid="goal-undo"
                >
                  <UndoIcon />
                </button>
              </div>
              {g.reps_target ? (
                <PlusButton part="A" count={g.count} reps={g.reps_target} label={t.hifz.plus} onPress={add} glowKey={glowKey} />
              ) : (
                // Без цели повторений — кнопка без кольца (AC-53)
                <button
                  type="button"
                  aria-label={`${t.hifz.plus} ${g.count}`}
                  onClick={add}
                  className="relative -mb-1 -mt-7 flex h-[100px] w-[100px] select-none flex-col items-center justify-center rounded-full border-[3px] border-gold/40 bg-surface2 shadow-lg [touch-action:manipulation] active:scale-[0.93]"
                  data-testid="plus"
                >
                  <span className="num text-[34px] font-bold leading-none tracking-tight">{g.count}</span>
                  <span className="mt-0.5 text-[11px] text-muted">+1</span>
                </button>
              )}
              <div className="flex flex-col items-end text-right" data-testid="goal-today">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-dim">{t.time.today}</span>
                <b className="num text-2xl leading-tight tracking-tight">{g.today}</b>
              </div>
            </>
          )}
        </div>
      )}
      {edit && group && (
        <GoalEditSheet
          onClose={() => setEdit(false)}
          userId={mine ? null : g.user_id}
          goal={g}
          lessons={{ sun: group.lesson_sun, thu: group.lesson_thu }}
          onDeleted={() => nav(staff ? `/students/${g.user_id}` : '/hifz', { replace: true })}
        />
      )}
      {words.node}
    </>
  );
}
