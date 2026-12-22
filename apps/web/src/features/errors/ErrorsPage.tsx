import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/ui/EmptyState';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { useFixMark, useMarks } from '../../lib/api/marks';
import { useGoals } from '../../lib/api/goals';
import { useT } from '../../lib/i18n';
import { filterMarks, sortMarks } from '../../lib/marks';
import { useMe } from '../../lib/me';
import { useMushaf } from '../../lib/mushaf';
import { errorText } from '../../lib/supabase';
import { haptic } from '../../lib/feedback';
import { toast } from '../../lib/toast';
import { ErrorList } from './ErrorList';
import { PageHeader } from '../../components/ui/PageHeader';

/**
 * «Ошибки» ученика (/errors, AC-33): «К уроку · n» / «Исправлено · m», сортировка по странице,
 * пометка «Устаз», галочка переносит ошибку в «Исправлено», нажатие — мусхаф с подсвеченным словом.
 * Пометка «Заучивание: <сура> <с>–<по>» — у ошибок на словах фрагмента (этап 4).
 */
export function ErrorsPage() {
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const uid = me.data?.profile.id;
  const marks = useMarks(uid);
  const fix = useFixMark();
  const goals = useGoals();
  const { mushaf } = useMushaf();
  const [tab, setTab] = useState<'open' | 'fixed'>('open');
  const all = useMemo(() => sortMarks(marks.data ?? []), [marks.data]);
  const list = filterMarks(all, tab);
  const nOpen = all.length - filterMarks(all, 'fixed').length;

  return (
    <>
      <PageHeader title={t.errors.title} />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'open', label: `${t.errors.toLesson} · ${nOpen}` },
          { value: 'fixed', label: `${t.errors.fixed} · ${all.length - nOpen}` },
        ]}
      />
      <div className="h-4" />
      {marks.isPending ? (
        <Spinner />
      ) : marks.isError ? (
        <div className="card text-center">{t.errors.loadFail}</div>
      ) : list.length ? (
        <ErrorList
          marks={list}
          mushaf={mushaf}
          goals={goals.data?.list}
          onOpen={(m) => nav(`/mushaf?p=${m.page}&hl=${encodeURIComponent(m.word_key)}`)}
          onToggle={(m) => {
            haptic();
            fix.mutate({ id: m.id, fixed: !m.fixed }, { onError: (e) => toast(errorText(e, t)) });
          }}
        />
      ) : (
        <EmptyState emoji="﷽" title={tab === 'open' ? t.errors.empty : t.errors.emptyFixed}>
          {tab === 'open' ? t.errors.emptyHint : null}
        </EmptyState>
      )}
    </>
  );
}
