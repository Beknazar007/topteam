import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar } from '../../components/ui/Avatar';
import { Chip } from '../../components/ui/Chip';
import { EmptyState } from '../../components/ui/EmptyState';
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
import { IconButton } from '../../components/ui/IconButton';
import { CalendarIcon, EditIcon } from '../../components/ui/icons';

/**
 * Страница группы на эту неделю (AC-11, group-page) — одна строка «A — a · B — b» и чип плана рядом
 * (решение 2026-12-22: раньше — карточка с двумя большими кнопками, список начинался с середины экрана).
 * «Изменить для всех» — иконка ✎ в шапке. Страницы ещё нет — большой призыв «Назначить страницу для группы».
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
    <div className="card mb-3 px-3.5 py-2.5" data-testid="group-page">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="min-w-[180px] flex-1">
          <div className="text-[11.5px] font-bold uppercase tracking-wide text-muted">{t.students.groupPage}</div>
          <div className="num whitespace-nowrap text-[19px] font-black leading-tight text-gold">{fmt(t.students.groupPages, { a: gp.page_a, b: gp.page_b })}</div>
        </div>
        {plan}
      </div>
      {gp.personal > 0 && <div className="mt-1 text-[13px] text-muted">{fmt(t.students.personalCount, { n: gp.personal })}</div>}
    </div>
  );
}

/**
 * «План» (student-progress AC-18) — чип с календарём: есть действующий план — «План · название», открывает /plan;
 * нет — шторка создания. Под ним — строка о завершённом плане (AC-28).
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
        className="inline-flex h-11 max-w-full items-center gap-1.5 rounded-full border border-line bg-surface2 px-3.5 text-[14px] font-extrabold disabled:opacity-50"
        data-testid="plan-button"
      >
        <span className="flex-none text-gold">
          <CalendarIcon />
        </span>
        <span className="truncate">{active ? `${t.plan.button} · ${data!.plan!.title}` : t.plan.button}</span>
      </button>
      {data?.plan?.status === 'done' && data.state && (
        <button type="button" onClick={() => nav('/plan')} className="w-full text-left text-[13px] text-muted underline" data-testid="plan-done">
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
      {/* Действия экрана — иконки в шапке (решение 2026-12-22); «Прогресс группы» — вкладка нижнего меню, отдельной карточки нет */}
      <PageHeader
        title={
          <>
            {t.students.title}
            {q.data ? <span className="num ml-2 text-lg font-bold text-muted">{q.data.length}</span> : null}
          </>
        }
        right={
          <div className="flex flex-none items-center gap-2">
            <button
              type="button"
              onClick={() => savePrefs({ studentsSort: sort === 'behind' ? 'name' : 'behind' })}
              aria-label={`${sort === 'behind' ? t.students.sortBehind : t.students.sortName}. ${t.students.sortChange}`}
              className="h-11 flex-none whitespace-nowrap rounded-full border border-line bg-surface px-3.5 text-[14px] font-extrabold text-text active:scale-[0.98]"
              data-testid="students-sort"
            >
              {/* Вид — как у кнопки порядка «Прогресса» (OrderButton) */}
              ⇅ {sort === 'behind' ? t.students.sortBehindShort : t.students.sortName}
            </button>
            {gp.data?.assigned && (
              <IconButton label={t.students.changeForAll} onClick={() => setSheet(true)} testid="change-for-all">
                <EditIcon />
              </IconButton>
            )}
          </div>
        }
      />
      {gp.data && (
        <GroupPageBlock gp={gp.data} onChange={() => setSheet(true)} plan={<PlanButton data={plan.data} onCreate={() => setPlanSheet(true)} />} />
      )}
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
