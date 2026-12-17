// Плеер сторис «Как пользоваться» — перенос openGuide / playStories из reference/hifz/app.js (AC-36):
// оглавление глав, «Смотреть всё подряд», полоски прогресса, автопереход, нажатие справа/слева — дальше/назад,
// удержание — пауза, свайп вбок — соседняя глава, свайп вниз и Escape — закрыть. Цвета — из темы (AC-63: сторис
// тоже в «Ночи»). Вместо живого макета экрана из reference — крупный значок раздела (см. отчёт этапа 6).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ErrorsIcon, GroupIcon, HifzIcon, MushafIcon, ReadIcon, StudentsIcon } from '../../components/ui/icons';
import { useLang } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { closeGuide } from './guide-store';
import { guideFor, type Chapter, type Fig, type Guide, type Slide } from './story-texts';

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-6 w-6">
    {children}
  </svg>
);
const X = svg(<path d="M6 6l12 12M18 6L6 18" />);
const ChevR = svg(<path d="M9 6l6 6-6 6" />);
const ChevL = svg(<path d="M15 6l-6 6 6 6" />);
const FIG: Record<Fig, ReactNode> = {
  hi: svg(<path d="M8 5.5v13l11-6.5z" />),
  week: svg(<><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M9 3v4M15 3v4" /></>),
  read: <ReadIcon />,
  word: <ErrorsIcon />,
  errors: svg(<><path d="M5 7h14M5 12h14M5 17h9" /><path d="M17 16l2 2 3-4" /></>),
  hifz: <HifzIcon />,
  mushaf: <MushafIcon />,
  aa: svg(<><path d="M3 18l5-12 5 12M5 14h6" /><path d="M15 18l3-7 3 7M16 16h4" /></>),
  bot: svg(<path d="M21 4L3 11l6 2 2 6 3-4 5 4z" />),
  import: svg(<><path d="M12 4v11M7 10l5 5 5-5" /><path d="M5 20h14" /></>),
  home: svg(<><rect x="4" y="4" width="16" height="16" rx="4.5" /><path d="M12 8.5v7M8.5 12h7" /></>),
  faq: svg(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 17h.01" /></>),
  students: <StudentsIcon />,
  card: svg(<><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="9" cy="11" r="2.2" /><path d="M6 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M15 10h3M15 13h3" /></>),
  group: <GroupIcon />,
};

/** «Нажми «Отметить ошибку»» — название кнопки в кавычках выделяется, как b() в reference. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(«[^»]+»)/g);
  return <>{parts.map((p, i) => (p.startsWith('«') ? <b key={i} className="font-extrabold text-text">{p}</b> : p))}</>;
}

/** Длительность слайда — как в reference: 5–12 с в зависимости от длины текста. */
const duration = (sl: Slide) => Math.max(5000, Math.min(12000, 3200 + 62 * (sl.t.length + (sl.s ?? '').length)));

function Player({ guide, start, all, onDone }: { guide: Guide; start: number; all: boolean; onDone: () => void }) {
  const chs: Chapter[] = useMemo(
    () => (all ? guide.ch.map((c, i) => (i === guide.ch.length - 1 ? { ...c, s: [...c.s, guide.end] } : c)) : guide.ch),
    [all, guide],
  );
  const [ci, setCi] = useState(start);
  const [si, setSi] = useState(0);
  const [progress, setProgress] = useState(0);
  const [held, setHeld] = useState(false);
  const ch = chs[ci];
  const sl = ch.s[si];
  const isLast = all && ci === chs.length - 1 && si === ch.s.length - 1;
  const prefs = usePrefs();

  // Глава просмотрена, когда показан её последний слайд (gseen в reference)
  useEffect(() => {
    if (si === ch.s.length - 1 && !prefs.guideSeen.includes(ci)) savePrefs({ guideSeen: [...prefs.guideSeen, ci] });
  }, [ci, si, ch.s.length, prefs.guideSeen]);

  const go = useCallback(
    (d: 1 | -1) => {
      setProgress(0);
      if (d > 0) {
        if (si + 1 < ch.s.length) setSi(si + 1);
        else if (!all) onDone();
        else if (ci + 1 < chs.length) {
          setCi(ci + 1);
          setSi(0);
        }
      } else if (si > 0) setSi(si - 1);
      else if (all && ci > 0) {
        setCi(ci - 1);
        setSi(chs[ci - 1].s.length - 1);
      }
    },
    [all, ch.s.length, chs, ci, onDone, si],
  );
  const chapter = (d: 1 | -1) => {
    const x = ci + d;
    if (x < 0 || x >= chs.length) return;
    setProgress(0);
    setCi(x);
    setSi(0);
  };

  // Автопереход: время копится, только пока не на паузе и вкладка видна
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (held || isLast) return;
    const dur = duration(sl);
    let last = performance.now();
    let el = 0;
    let raf = 0;
    const tick = (t: number) => {
      if (!document.hidden) el += Math.min(100, t - last);
      last = t;
      setProgress(Math.min(1, el / dur));
      if (el >= dur) goRef.current(1);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ci, si, held, isLast, sl]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') goRef.current(1);
      else if (e.key === 'ArrowLeft') goRef.current(-1);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  const p0 = useRef<{ x: number; y: number; t: number } | null>(null);
  const onUp = (e: React.PointerEvent) => {
    const s = p0.current;
    p0.current = null;
    setHeld(false);
    if (!s || e.type === 'pointercancel') return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y, dt = performance.now() - s.t;
    if (dy > 80 && dy > Math.abs(dx)) return onDone();
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) return chapter(dx < 0 ? 1 : -1);
    const w = (e.currentTarget as HTMLElement).clientWidth;
    if (dt < 350 && Math.abs(dx) < 14 && Math.abs(dy) < 14) go(e.clientX < w * 0.3 ? -1 : 1);
  };

  const card = sl.k === 'q' || sl.k === 'end';
  return (
    <div
      className="pt-safe-5 pb-safe fixed inset-0 z-50 flex select-none flex-col bg-bg px-4 text-text"
      data-testid="story"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        p0.current = { x: e.clientX, y: e.clientY, t: performance.now() };
        setHeld(true);
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
        <div className="flex gap-1" aria-hidden>
          {ch.s.map((_, i) => (
            <i key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-line">
              <b className="block h-full bg-gold" style={{ width: `${(i < si ? 1 : i === si ? progress : 0) * 100}%` }} />
            </i>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <i className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-black not-italic text-onaccent">{ci + 1}</i>
          <div className="min-w-0 flex-1">
            <b className="block truncate font-extrabold">{ch.t}</b>
            <small className="text-xs text-muted">
              {ci + 1} / {chs.length}
            </small>
          </div>
          <button type="button" onClick={onDone} aria-label={guide.ui.close} className="flex h-11 w-11 items-center justify-center rounded-full bg-surface2 text-muted">
            {X}
          </button>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center py-6">
          {sl.k === 'hi' ? (
            <div className="w-full rounded-card border border-line bg-surface p-5 text-center">
              <h2 className="text-xl font-black">{guide.ui.title}</h2>
              <div className="mt-4 grid grid-cols-2 gap-3 text-sm font-bold text-muted">
                <div className="flex flex-col items-center gap-1 rounded-2xl bg-surface2 py-4">
                  {ChevL}
                  <span>{guide.ui.back}</span>
                </div>
                <div className="flex flex-col items-center gap-1 rounded-2xl bg-surface2 py-4">
                  {ChevR}
                  <span>{guide.ui.next}</span>
                </div>
              </div>
              <small className="mt-3 block text-xs text-muted">{guide.ui.hold}</small>
            </div>
          ) : card ? (
            <div className="w-full rounded-card border border-line bg-surface p-6 text-center">
              <i className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full text-2xl font-black not-italic ${sl.k === 'q' ? 'bg-teal/15 text-teal' : 'bg-ok/15 text-ok'}`}>
                {sl.k === 'q' ? '?' : '✓'}
              </i>
              <h2 className="mt-4 text-xl font-black leading-snug">{sl.t}</h2>
            </div>
          ) : (
            <div
              className={`flex h-40 w-40 items-center justify-center rounded-full border border-line bg-surface [&>svg]:h-20 [&>svg]:w-20 ${ci % 2 ? 'text-teal' : 'text-gold'}`}
              data-fig={ch.f}
            >
              {FIG[ch.f]}
            </div>
          )}
        </div>

        <div className="pb-4" aria-live="polite">
          {sl.k === 'tip' && <small className="mb-1 block text-xs font-bold uppercase tracking-[0.08em] text-gold">{guide.ui.tip}</small>}
          <p className="text-lg font-semibold leading-snug text-text">
            <Rich text={card ? (sl.s ?? '') : sl.t} />
          </p>
          {!card && sl.s && (
            <p className="mt-2 text-[15px] leading-snug text-muted">
              <Rich text={sl.s} />
            </p>
          )}
          {sl.k === 'end' && (
            <button type="button" onClick={onDone} className="mt-5 flex h-[54px] w-full items-center justify-center rounded-2xl bg-accent font-extrabold text-onaccent">
              {guide.ui.ok}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Оглавление «Как пользоваться» (openGuide в reference) и плеер поверх него. */
export default function Stories() {
  const lang = useLang();
  const me = useMe();
  const prefs = usePrefs();
  const guide = useMemo(() => guideFor(lang, me.data?.role, me.data?.group?.reps_default ?? 30), [lang, me.data?.role, me.data?.group?.reps_default]);
  const [play, setPlay] = useState<{ start: number; all: boolean } | null>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (play) setPlay(null);
      else closeGuide();
    };
    document.addEventListener('keydown', key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = prev;
    };
  }, [play]);

  return (
    <div className="pt-safe-5 pb-safe fixed inset-0 z-40 flex flex-col bg-bg text-text" role="dialog" aria-modal="true" aria-label={guide.ui.title} data-testid="guide">
      <div className="mx-auto flex w-full max-w-md items-start gap-3 px-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-black leading-tight tracking-tight">{guide.ui.title}</h1>
          <div className="mt-1 text-sm text-muted">{guide.ui.pick}</div>
        </div>
        <button type="button" onClick={closeGuide} aria-label={guide.ui.close} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface2 text-muted">
          {X}
        </button>
      </div>
      <div className="mx-auto mt-4 w-full max-w-md flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        {guide.ch.map((c, i) => {
          const seen = prefs.guideSeen.includes(i);
          return (
            <button
              key={i}
              type="button"
              onClick={() => setPlay({ start: i, all: false })}
              className="mb-2 flex min-h-[60px] w-full items-center gap-3 rounded-card border border-line bg-surface px-4 py-2 text-left"
            >
              <i className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black not-italic ${seen ? 'bg-surface2 text-muted' : 'bg-accent text-onaccent'}`}>{i + 1}</i>
              <span className="min-w-0 flex-1">
                <b className="block font-bold">{c.t}</b>
                <small className="text-xs text-muted">{guide.ui.slides(c.s.length)}</small>
              </span>
              <span className="text-dim">{ChevR}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setPlay({ start: 0, all: true })}
          className="mt-3 flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-accent font-extrabold text-onaccent"
        >
          {FIG.hi}
          {guide.ui.all}
        </button>
      </div>
      {play && <Player guide={guide} start={play.start} all={play.all} onDone={() => setPlay(null)} />}
    </div>
  );
}
