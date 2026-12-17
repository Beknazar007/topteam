import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MushafSheet } from '../../components/mushaf/MushafSheet';
import { GotoSheet } from '../../components/mushaf/GotoSheet';
import { ViewSheet } from '../../components/mushaf/ViewSheet';
import { useWordSheet } from '../../components/mushaf/use-word-sheet';
import { isStaff, useMe } from '../../lib/me';
import { MushafStatus } from '../../components/mushaf/MushafStatus';
import { PageChip } from '../../components/mushaf/PageChip';
import { useT } from '../../lib/i18n';
import { clampPage, juzOf, pageTitle, useMushaf, wrapPage } from '../../lib/mushaf';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { useWakeLock } from '../../lib/feedback';

const Arrow = ({ dir }: { dir: 'l' | 'r' }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={dir === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

/**
 * «Мусхаф» (AC-34): «Стр. p / 604», сура и джуз, стрелки и свайп ±1, переход к странице/джузу/суре,
 * последняя страница запоминается на устройстве. ?p=&hl= — открыть страницу с подсвеченным словом (из «Ошибок», AC-33).
 * Стрелки как в reference: книга читается справа налево, поэтому левая стрелка — следующая страница.
 */
export function MushafPage() {
  const t = useT();
  const prefs = usePrefs();
  const { mushaf, error, retry } = useMushaf();
  const [params, setParams] = useSearchParams();
  const qp = params.get('p');
  const hl = params.get('hl') ?? undefined;
  const page = qp ? clampPage(qp) : prefs.mushafPage;
  const [turn, setTurn] = useState(0);
  const [goto, setGoto] = useState(false);
  const [view, setView] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  useWakeLock(true, prefs.awake);
  const me = useMe();
  // Ученик: свои ошибки на листе и шторка слова (AC-32, AC-34). У staff в общем мусхафе ученика нет — ошибки ставятся
  // на листе ученика из карточки (/students/:id/page/:p).
  const student = me.data && !isStaff(me.data.role) ? me.data.profile.id : undefined;
  const words = useWordSheet({ mushaf, userId: student, staff: false });

  const setP = (n: number) => {
    const p = wrapPage(n);
    setTurn(n === page + 1 ? 1 : n === page - 1 ? -1 : 0);
    savePrefs({ mushafPage: p });
    if (qp || hl) setParams({}, { replace: true });
    window.scrollTo({ top: 0 });
  };

  const btn = 'flex h-12 w-12 flex-none items-center justify-center rounded-2xl border border-line bg-surface text-text active:scale-95';
  return (
    <>
      <div className="sticky top-[var(--sticky-top)] z-[5] -mx-4 flex items-center gap-2 bg-bg/95 px-4 pb-2 pt-1 backdrop-blur md:static md:mx-0 md:px-0">
        <button type="button" className={btn} aria-label={t.mushaf.next} onClick={() => setP(page + 1)}>
          <Arrow dir="l" />
        </button>
        <button
          type="button"
          aria-label={t.mushaf.pick}
          onClick={() => mushaf && setGoto(true)}
          className="flex h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-2xl border border-line bg-surface leading-tight"
        >
          <b className="num text-[15px]">
            {t.reading.page} {page} / 604
          </b>
          <span className="w-full truncate px-2 text-center text-[11.5px] text-muted">
            {mushaf ? `${pageTitle(mushaf, page)} · ` : ''}
            {t.mushaf.juz} {juzOf(page)}
          </span>
        </button>
        <button type="button" className={btn} aria-label={t.mushaf.prev} onClick={() => setP(page - 1)}>
          <Arrow dir="r" />
        </button>
        <button type="button" className={`${btn} font-bold text-gold`} aria-label={t.view.title} onClick={() => setView(true)}>
          Aa
        </button>
      </div>

      <div
        className="pb-6"
        onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const s = touch.current;
          touch.current = null;
          if (!s) return;
          const dx = e.changedTouches[0].clientX - s.x;
          const dy = e.changedTouches[0].clientY - s.y;
          // Свайп вправо — следующая страница (книга справа налево), как в reference
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) setP(page + (dx > 0 ? 1 : -1));
        }}
      >
        {mushaf ? (
          <>
            {/* Над листом уже есть панель «Стр. p / 604»: чип — только в полосе кнопок полноэкранного Telegram */}
            <PageChip mushaf={mushaf} page={page} inline={false} onClick={() => setGoto(true)} />
            <MushafSheet mushaf={mushaf} page={page} hl={hl} turn={turn} marks={words.marks} onWordTap={words.onWordTap} />
          </>
        ) : (
          <MushafStatus error={error} retry={retry} />
        )}
      </div>

      {mushaf && <GotoSheet open={goto} onClose={() => setGoto(false)} mushaf={mushaf} page={page} onGo={setP} />}
      <ViewSheet open={view} onClose={() => setView(false)} />
      {words.node}
    </>
  );
}
