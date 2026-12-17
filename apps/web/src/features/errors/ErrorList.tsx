import { Chip } from '../../components/ui/Chip';
import { fmt, useT } from '../../lib/i18n';
import { findWord, surahName, type Mushaf } from '../../lib/mushaf';
import { keyParts, type Mark } from '../../lib/marks';
import { goalLabel, type Goal } from '../../lib/goals';

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
const BackIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </svg>
);

/**
 * Список ошибок (.err-item в reference, AC-33): слово на «листе», «Стр. p · <сура> s:a», заметка, пометка «Устаз»,
 * справа — галочка «Исправлено» / «Вернуть». Нажатие на строку — мусхаф с подсвеченным словом (onOpen).
 * Общий для ученика («Ошибки») и устаза (карточка ученика).
 */
export function ErrorList({
  marks,
  mushaf,
  onOpen,
  onToggle,
  goals,
}: {
  marks: readonly Mark[];
  /** Фрагменты ученика: у ошибки внутри фрагмента — пометка «Заучивание: <сура> <с>–<по>» (AC-33, этап 4). */
  goals?: readonly Goal[];
  mushaf: Mushaf | null;
  onOpen: (m: Mark) => void;
  onToggle: (m: Mark) => void;
}) {
  const t = useT();
  const goalOf = (m: Mark) => (m.goal_id ? goals?.find((g) => g.id === m.goal_id) : undefined);
  return (
    <ul className="grid gap-2.5" data-testid="error-list">
      {marks.map((m) => {
        const [s, a] = keyParts(m.word_key);
        const word = (mushaf && findWord(mushaf, m.word_key, m.page)) || m.word;
        return (
          <li key={m.id} className="card relative flex min-h-[64px] items-center gap-3 p-3" data-testid="error-row">
            <button type="button" onClick={() => onOpen(m)} className="absolute inset-0 rounded-[inherit]" aria-label={`${t.reading.page} ${m.page} · ${s}:${a}`} />
            <div className="font-hafs flex min-w-[72px] max-w-[40%] flex-none items-center justify-center truncate rounded-[14px] bg-sheet px-2.5 py-1.5 text-[28px] leading-snug text-ink shadow-[inset_0_0_0_1px_var(--frame)]" dir="rtl">
              {word}
            </div>
            <div className="min-w-0 flex-1">
              <b className="num block text-[15px] leading-snug">
                {t.reading.page} {m.page} · {mushaf ? `${surahName(mushaf, s)} ` : ''}
                {s}:{a}
              </b>
              {m.note && <div className="mt-0.5 break-words text-sm text-gold [overflow-wrap:anywhere]">{m.note}</div>}
              {(m.author === 'ustaz' || goalOf(m)) && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {m.author === 'ustaz' && <Chip kind="warn">{t.errors.ustaz}</Chip>}
                  {goalOf(m) && (
                    // Не Chip: длинное название суры переносится, а не раздвигает строку на 390px
                    <span className="max-w-full rounded-[14px] border border-line bg-surface2 px-2.5 py-1 text-[13px] font-semibold leading-snug text-muted [overflow-wrap:anywhere]" data-testid="error-goal">
                      {fmt(t.hifz.errLabel, { name: goalLabel(goalOf(m)!) })}
                    </span>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onToggle(m)}
              aria-label={m.fixed ? t.errors.toggleUnfix : t.errors.toggleFix}
              className={`relative flex h-12 w-12 flex-none items-center justify-center rounded-2xl border ${
                m.fixed ? 'border-line bg-surface2 text-muted' : 'border-ok/30 bg-ok/10 text-ok'
              }`}
              data-testid="toggle-fix"
            >
              {m.fixed ? <BackIcon /> : <CheckIcon />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
