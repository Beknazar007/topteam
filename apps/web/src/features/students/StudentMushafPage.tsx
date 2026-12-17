import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { MushafSheet } from '../../components/mushaf/MushafSheet';
import { GotoSheet } from '../../components/mushaf/GotoSheet';
import { useWordSheet } from '../../components/mushaf/use-word-sheet';
import { MushafStatus } from '../../components/mushaf/MushafStatus';
import { PageChip } from '../../components/mushaf/PageChip';
import { useAssignPage, useGroupPage, useGroupStudents, useSetGroupPage } from '../../lib/api/group';
import { fmt, useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { clampPage, juzOf, pageTitle, useMushaf, wrapPage } from '../../lib/mushaf';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';
import { assignedToast } from './assigned-toast';
import { GROUP_TARGET } from './group-target';

const Arrow = ({ dir }: { dir: 'l' | 'r' }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={dir === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

/**
 * Мусхаф из карточки ученика (/students/:id/page/:p, AC-14): листание как в «Мусхафе» и кнопка
 * «Сделать частью A этой недели для <имя>» — то же, что «Своя страница» (AC-13). Ошибки ученика на листе и замечания на словах — AC-17, AC-18.
 * /students/group/page/:p — тот же мусхаф из «Изменить для всех»: кнопка ставит страницу группы (group-page), без ошибок ученика.
 */
export function StudentMushafPage() {
  const { id = '', p = '1' } = useParams();
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const gid = me.data?.group?.id ?? '';
  const list = useGroupStudents(gid || undefined);
  const group = id === GROUP_TARGET;
  const row = group ? undefined : list.data?.find((r) => r.user_id === id);
  const gp = useGroupPage(group && gid ? gid : undefined);
  const assign = useAssignPage(gid);
  const setGroup = useSetGroupPage(gid);
  const { mushaf, error, retry } = useMushaf();
  const page = clampPage(p);
  // ?hl= — слово из строки ошибки в карточке ученика (AC-17)
  const [params] = useSearchParams();
  const hl = params.get('hl') ?? undefined;
  // Ошибки ученика на листе; нажатие на слово — «Замечание устаза» (AC-17, AC-18). Без ученика в группе — только просмотр.
  const words = useWordSheet({ mushaf, userId: row ? id : undefined, staff: true });
  const [turn, setTurn] = useState(0);
  const [goto, setGoto] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const setP = (n: number) => {
    setTurn(n === page + 1 ? 1 : n === page - 1 ? -1 : 0);
    nav(`/students/${id}/page/${wrapPage(n)}`, { replace: true });
    window.scrollTo({ top: 0 });
  };
  const btn = 'flex h-12 w-12 flex-none items-center justify-center rounded-2xl border border-line bg-surface text-text active:scale-95';
  const current = group ? gp.data?.page_a === page : row?.page_a === page;
  const back = group ? '/students' : `/students/${id}`;
  const pending = assign.isPending || setGroup.isPending;
  const make = () => {
    const opts = { onSuccess: () => assignedToast(t, page), onError: (e: unknown) => toast(errorText(e, t)) };
    if (group) setGroup.mutate(page, opts);
    else assign.mutate({ userId: id, page }, opts);
  };

  return (
    <>
      <Link to={back} className="mb-2 inline-flex h-11 max-w-full items-center gap-1 truncate rounded-full border border-line bg-surface px-4 text-sm font-bold text-gold">
        ← {group ? t.card.back : (row?.name ?? t.card.back)}
      </Link>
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
      </div>

      <div
        className="pb-[130px]"
        onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const s = touch.current;
          touch.current = null;
          if (!s) return;
          const dx = e.changedTouches[0].clientX - s.x;
          const dy = e.changedTouches[0].clientY - s.y;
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

      {(row || (group && gid)) && (
        <div className="dock-pos fixed inset-x-3 z-20 mx-auto max-w-[520px] md:left-64">
          <button
            type="button"
            disabled={pending || current}
            onClick={make}
            className={`min-h-[56px] w-full rounded-[22px] px-4 py-2 text-[15px] font-extrabold leading-tight shadow-2xl ${
              current ? 'border border-ok/40 bg-surface text-ok' : 'bg-accent text-onaccent disabled:opacity-60'
            }`}
            data-testid="make-a"
          >
            {current
              ? `✓ ${fmt(t.card.assigned, { a: page, b: wrapPage(page + 1) })}`
              : group
                ? t.card.makeAGroup
                : fmt(t.card.makeA, { name: row?.name ?? '' })}
          </button>
        </div>
      )}
      {mushaf && <GotoSheet open={goto} onClose={() => setGoto(false)} mushaf={mushaf} page={page} onGo={setP} />}
      {words.node}
    </>
  );
}
