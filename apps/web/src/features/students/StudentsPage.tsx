import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar } from '../../components/ui/Avatar';
import { Chip } from '../../components/ui/Chip';
import { EmptyState } from '../../components/ui/EmptyState';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { useGroupPage, useGroupStudents, type GroupPage } from '../../lib/api/group';
import { fmt, useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { rowChip, sortStudents, studentView, type StudentsSort, type StudentView } from '../../lib/students-sort';
import { useNow } from '../../lib/use-now';
import { AssignSheet } from './AssignSheet';
import { PlanSheet } from '../plan/PlanSheet';
import { useGroupPlan } from '../../lib/api/plan';
import type { GroupPlan } from '../../lib/plan';
import { PageHeader } from '../../components/ui/PageHeader';

/**
 * Страница группы на эту неделю (AC-11, group-page): «A — a · B — b» и «Изменить для всех»; у группы ещё нет
 * страницы — большой призыв «Назначить страницу для группы». Ставится один раз на всех, дальше +2 каждую неделю.
 */
function GroupPageBlock({ gp, onChange, plan }: { gp: GroupPage; onChange: () => void; plan: ReactNode }) {
  const t = useT();
  if (!gp.assigned || gp.page_a === null || gp.page_b === null) {
    return (
      <div className="card mb-3 grid gap-3 border-accent/50 p-4" data-testid="group-page">
        <p className="text-[15px] text-muted">{t.students.assignGroupHint}</p>
        <button type="button" onClick={onChange} className="min-h-[56px] rounded-2xl bg-accent px-4 text-[17px] font-extrabold text-onaccent" data-testid="assign-group">
          {t.students.assignGroup}
        </button>
        {plan}
      </div>
    );
  }
  return (
    <div className="card mb-3 grid gap-2 p-4" data-testid="group-page">
      <div className="text-[13px] font-bold uppercase tracking-wide text-muted">{t.students.groupPage}</div>
      <div className="num text-[22px] font-black leading-tight text-gold">{fmt(t.students.groupPages, { a: gp.page_a, b: gp.page_b })}</div>
      {gp.personal > 0 && <div className="text-[13px] text-muted">{fmt(t.students.personalCount, { n: gp.personal })}</div>}
      <button type="button" onClick={onChange} className="mt-1 min-h-12 rounded-2xl border border-line bg-surface2 px-4 font-extrabold text-gold" data-testid="change-for-all">
        {t.students.changeForAll}
      </button>
      {plan}
    </div>
  );
}

/**
 * Кнопка «План» в блоке страницы группы (student-progress AC-18): есть действующий план — открыть /plan, нет — шторка
 * создания. Под ней — строка о завершённом плане (AC-28).
 */
function PlanButton({ data, onCreate }: { data: GroupPlan | undefined; onCreate: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const active = data?.plan?.status === 'active';
  return (
    <>
      <button
        type="button"
        disabled={!data}
        onClick={() => (active ? nav('/plan') : onCreate())}
        className="min-h-12 rounded-2xl border border-line bg-surface2 px-4 font-extrabold disabled:opacity-50"
        data-testid="plan-button"
      >
        {active ? `${t.plan.button} · ${data!.plan!.title}` : t.plan.button}
      </button>
      {data?.plan?.status === 'done' && data.state && (
        <button type="button" onClick={() => nav('/plan')} className="text-left text-[13px] text-muted underline" data-testid="plan-done">
          {fmt(t.plan.doneLine, { title: data.plan.title, p: data.state.p })}
        </button>
      )}
    </>
  );
}

/** Строка ученика (AC-10): аватар и имя, «Стр. A · B», «A n/цель» с полосой, «Сегодня x/норма», чип, ошибки, «К сдаче». */
function Row({ v, onOpen }: { v: StudentView; onOpen: () => void }) {
  const t = useT();
  const { row, part, pace: p } = v;
  const chip = rowChip(v, t.time);
  const tone = part === 'A' ? 'gold' : 'teal';
  const done = p ? p.rem === 0 : false;
  return (
    <li className="card relative flex min-h-[64px] items-center gap-3 p-3" data-testid="student-row">
      <button type="button" onClick={onOpen} className="absolute inset-0 rounded-[inherit]" aria-label={row.name} />
      <Avatar name={row.name} url={row.avatar} size={44} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <b className="min-w-0 flex-1 truncate">{row.name}</b>
          {row.assigned && (
            <span className="num flex-none text-[13px] text-muted">{fmt(t.students.pages, { a: row.page_a!, b: row.page_b! })}</span>
          )}
        </div>
        {!row.assigned || !p ? (
          // Без кнопки «Назначить»: страницу ставят всей группе блоком сверху (group-page), исключение — в карточке
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Chip kind="warn">{t.students.noPage}</Chip>
          </div>
        ) : (
          <>
            <div className="mt-1 flex items-center gap-2">
              <span className={`num flex-none text-[13px] font-bold ${done ? 'text-ok' : tone === 'gold' ? 'text-gold' : 'text-teal'}`}>
                {part} {p.count}/{row.reps}
              </span>
              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line/60">
                <i
                  className={`block h-full rounded-full ${done ? 'bg-ok' : tone === 'gold' ? 'bg-gold' : 'bg-teal'}`}
                  style={{ width: `${Math.min(100, (p.count / row.reps) * 100)}%` }}
                />
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px]">
              {!done && p.daysLeft > 0 && (
                <span className={`num font-semibold ${p.doneToday >= p.target ? 'text-ok' : 'text-muted'}`}>
                  {fmt(t.students.today, { x: p.doneToday, n: p.target })}
                </span>
              )}
              {chip && <Chip kind={chip.kind}>{chip.text}</Chip>}
              {row.personal && <Chip kind="neutral">{t.students.ownPage}</Chip>}
              {(row.open_marks ?? 0) > 0 && <Chip kind="bad">{fmt(t.students.errors, { n: row.open_marks! })}</Chip>}
              {(row.ready_goals ?? 0) > 0 && <Chip kind="ok">{fmt(t.students.toPass, { k: row.ready_goals! })}</Chip>}
            </div>
          </>
        )}
      </div>
    </li>
  );
}

/** «Ученики» (/students) — главный экран устаза и владельца (AC-6, AC-10, AC-11): сверху — страница группы. */
export function StudentsPage() {
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const prefs = usePrefs();
  const gid = me.data?.group?.id;
  const q = useGroupStudents(gid);
  const gp = useGroupPage(gid);
  const now = useNow();
  const [sheet, setSheet] = useState(false);
  const plan = useGroupPlan(gid);
  const [planSheet, setPlanSheet] = useState(false);
  const sort: StudentsSort = prefs.studentsSort;
  const list = useMemo(() => sortStudents((q.data ?? []).map((r) => studentView(r, now)), sort), [q.data, now, sort]);

  return (
    <>
      <PageHeader
        title={
          <>
            {t.students.title}
            {q.data ? <span className="num ml-2 text-lg font-bold text-muted">{q.data.length}</span> : null}
          </>
        }
      />
      {gp.data && (
        <GroupPageBlock gp={gp.data} onChange={() => setSheet(true)} plan={<PlanButton data={plan.data} onCreate={() => setPlanSheet(true)} />} />
      )}
      <button
        type="button"
        onClick={() => nav('/progress')}
        className="card mb-3 flex min-h-12 w-full items-center gap-3 p-3 text-left"
        data-testid="progress-button"
      >
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[16px]">{t.progress.title}</b>
          <span className="block truncate text-[13px] text-muted">{t.progress.subtitle}</span>
        </span>
        <span className="flex-none text-2xl font-black text-gold" aria-hidden>
          ›
        </span>
      </button>
      <div className="mb-3">
        <Segmented<StudentsSort>
          value={sort}
          onChange={(v) => savePrefs({ studentsSort: v })}
          options={[
            { value: 'behind', label: t.students.sortBehind },
            { value: 'name', label: t.students.sortName },
          ]}
        />
      </div>
      {!q.data ? (
        q.isError ? (
          <div className="card text-center">
            <p className="mb-3">{t.students.loadFail}</p>
            <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void q.refetch()}>
              {t.common.retry}
            </button>
          </div>
        ) : (
          <Spinner />
        )
      ) : list.length === 0 ? (
        <EmptyState emoji="👥" title={t.students.title}>
          {t.students.empty}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {list.map((v) => (
            <Row key={v.row.user_id} v={v} onOpen={() => nav(`/students/${v.row.user_id}`)} />
          ))}
        </ul>
      )}
      {sheet && gid && <AssignSheet open onClose={() => setSheet(false)} gymId={gid} current={gp.data?.page_a ?? null} />}
      {planSheet && gid && plan.data && <PlanSheet gid={gid} data={plan.data} edit={false} onClose={() => setPlanSheet(false)} />}
    </>
  );
}
