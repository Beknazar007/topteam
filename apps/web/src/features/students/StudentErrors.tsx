import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { useFixMark, useMarks } from '../../lib/api/marks';
import { useGoals } from '../../lib/api/goals';
import { useT } from '../../lib/i18n';
import { filterMarks, sortMarks } from '../../lib/marks';
import { useMushaf } from '../../lib/mushaf';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';
import { ErrorList } from '../errors/ErrorList';

/**
 * Ошибки ученика в карточке (AC-12 «Ошибки (n)», AC-18): все — и отмеченные учеником, и замечания устаза.
 * Строка открывает лист ученика с подсвеченным словом, там — шторка «Замечание устаза» (AC-17).
 */
export function StudentErrors({ userId, page }: { userId: string; page: number | null }) {
  const t = useT();
  const nav = useNavigate();
  const marks = useMarks(userId);
  const fix = useFixMark();
  const goals = useGoals(userId);
  const { mushaf } = useMushaf();
  const [tab, setTab] = useState<'open' | 'fixed'>('open');
  const all = useMemo(() => sortMarks(marks.data ?? []), [marks.data]);
  const list = filterMarks(all, tab);
  const nFixed = filterMarks(all, 'fixed').length;

  return (
    <section className="mb-4" data-testid="student-errors">
      <p className="mb-3 text-[13px] text-muted">{t.errors.staffHint}</p>
      <Link
        to={`/students/${userId}/page/${page ?? 1}`}
        className="mb-3 flex min-h-12 items-center justify-center rounded-2xl border border-line bg-surface px-4 text-center font-bold text-gold"
      >
        {t.errors.openSheet}
      </Link>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'open', label: `${t.errors.toLesson} · ${all.length - nFixed}` },
          { value: 'fixed', label: `${t.errors.fixed} · ${nFixed}` },
        ]}
      />
      <div className="h-3" />
      {marks.isPending ? (
        <Spinner />
      ) : marks.isError ? (
        <div className="card text-center">{t.errors.loadFail}</div>
      ) : list.length ? (
        <ErrorList
          marks={list}
          mushaf={mushaf}
          goals={goals.data?.list}
          onOpen={(m) => nav(`/students/${userId}/page/${m.page}?hl=${encodeURIComponent(m.word_key)}`)}
          onToggle={(m) => fix.mutate({ id: m.id, fixed: !m.fixed }, { onError: (e) => toast(errorText(e, t)) })}
        />
      ) : (
        <div className="card py-6 text-center text-muted">{tab === 'open' ? t.errors.empty : t.errors.emptyFixed}</div>
      )}
    </section>
  );
}
