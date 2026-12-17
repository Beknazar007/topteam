import { useState } from 'react';
import { Segmented } from '../../components/ui/Segmented';
import { usePartVerdict, useWeekRows, type WeekRow } from '../../lib/api/group';
import { useT } from '../../lib/i18n';
import { addDays, ddmm, type Part } from '../../lib/hifz-week';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';

/** Одна часть: «Сдал» / «Не сдал», комментарий до 300 символов (AC-16). */
function PartVerdict({ row, part, onSave, busy }: { row: WeekRow; part: Part; onSave: (passed: boolean | null, comment: string) => void; busy: boolean }) {
  const t = useT();
  const passed = part === 'A' ? row.a_passed : row.b_passed;
  const saved = (part === 'A' ? row.a_comment : row.b_comment) ?? '';
  const [comment, setComment] = useState(saved);
  const page = part === 'A' ? row.page_a : row.page_b;
  const btn = (on: boolean, kind: 'ok' | 'err') =>
    `min-h-12 flex-1 basis-28 rounded-2xl border px-3 text-[15px] font-extrabold disabled:opacity-50 ${
      on ? (kind === 'ok' ? 'border-ok bg-ok/15 text-ok' : 'border-err bg-err/15 text-err') : 'border-line bg-surface2 text-text'
    }`;
  return (
    <div className="border-b border-line py-3 last:border-0" data-testid={`verdict-${part}`}>
      <div className="mb-2 flex items-baseline gap-2">
        <b className={part === 'A' ? 'text-gold' : 'text-teal'}>{part === 'A' ? t.week.partA : t.week.partB}</b>
        <span className="num text-sm text-muted">
          {t.reading.page} {page}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={passed === true} disabled={busy} className={btn(passed === true, 'ok')} onClick={() => onSave(true, comment)}>
          ✓ {t.card.passed}
        </button>
        <button type="button" aria-pressed={passed === false} disabled={busy} className={btn(passed === false, 'err')} onClick={() => onSave(false, comment)}>
          ✗ {t.card.failed}
        </button>
      </div>
      <textarea
        rows={2}
        maxLength={300}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder={t.card.comment}
        aria-label={t.card.comment}
        className="mt-2 w-full resize-none rounded-2xl border border-line bg-surface2 px-3 py-2.5 text-[15px] text-text placeholder:text-dim"
      />
      <div className="flex flex-wrap gap-2">
        {comment.trim() !== saved.trim() && (
          <button type="button" disabled={busy} onClick={() => onSave(passed, comment)} className="h-11 rounded-full bg-accent px-4 text-sm font-extrabold text-onaccent disabled:opacity-50">
            {t.card.saveComment}
          </button>
        )}
        {passed !== null && (
          <button type="button" disabled={busy} onClick={() => onSave(null, comment)} className="h-11 rounded-full border border-line px-4 text-sm font-bold text-muted disabled:opacity-50">
            {t.card.clear}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Блок «Сдача» в карточке ученика (AC-16, AC-16a). Часть B сдаётся на воскресном уроке, когда уже идёт новая неделя,
 * поэтому можно выбрать «Прошлую неделю» (отметку разрешено менять до конца следующей недели). По умолчанию:
 * до урока в четверг — прошлая неделя (сдают её B), после — эта (сдают A).
 */
export function VerdictBlock({ gymId, userId, week, partNow }: { gymId: string; userId: string; week: string; partNow: Part }) {
  const t = useT();
  const rows = useWeekRows(userId);
  const verdict = usePartVerdict(gymId);
  const prev = addDays(week, -7);
  const [sel, setSel] = useState<string>(partNow === 'A' ? prev : week);
  const row = rows.data?.find((r) => r.week_start === sel);
  const save = (part: Part) => (passed: boolean | null, comment: string) =>
    verdict.mutate({ userId, week: sel, part, passed, comment }, { onError: (e) => toast(errorText(e, t)) });
  return (
    <>
      <h2 className="h-section">{t.card.verdict}</h2>
      <Segmented<string>
        value={sel}
        onChange={setSel}
        options={[
          { value: prev, label: `${t.card.prevWeek} · ${ddmm(prev)}` },
          { value: week, label: `${t.card.thisWeek} · ${ddmm(week)}` },
        ]}
      />
      <div className="card mt-2 py-1" data-testid="verdict-block">
        {!rows.data ? (
          <div className="py-4 text-center text-muted">{t.common.loading}</div>
        ) : !row ? (
          <div className="py-4 text-center text-muted">{t.card.noWeek}</div>
        ) : (
          (['A', 'B'] as const).map((p) => (
            <PartVerdict key={`${sel}-${p}-${(p === 'A' ? row.a_comment : row.b_comment) ?? ''}`} row={row} part={p} onSave={save(p)} busy={verdict.isPending} />
          ))
        )}
      </div>
      <p className="mt-2 text-[13px] text-muted">{t.card.failHint}</p>
    </>
  );
}
