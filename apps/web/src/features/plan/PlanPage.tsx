import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chip } from '../../components/ui/Chip';
import { Segmented } from '../../components/ui/Segmented';
import { Sheet } from '../../components/ui/Sheet';
import { Spinner } from '../../components/ui/Spinner';
import { useDeletePlan, useGroupPlan } from '../../lib/api/plan';
import { hhmm } from '../../lib/group-progress';
import { ddmm } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { planErrorText, planHeadline, planPct, sortPlanRows, weekLine, type PlanWeek } from '../../lib/plan';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { toast } from '../../lib/toast';
import { AssignSheet } from '../students/AssignSheet';
import { PlanSheet } from './PlanSheet';
import { PlanWeekSheet } from './PlanWeekSheet';

/**
 * «План группы» (/plan, AC-24…AC-28): недели и страницы наперёд, N при заданной дате, «Пройдено группой», цифры
 * учеников (только цифры, решение 2) с тем же порядком «Больше / Меньше всех», что в «Прогрессе группы».
 * Видят все участники группы; правят устаз и владелец (кнопки ниже — не защита, права проверяет RPC).
 */
export function PlanPage() {
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const gid = me.data?.group?.id;
  const uid = me.data?.profile.id;
  const q = useGroupPlan(gid);
  const d = q.data;
  const { progressOrder } = usePrefs();
  const [sheet, setSheet] = useState<'create' | 'edit' | 'delete' | 'group' | null>(null);
  const [weekSel, setWeekSel] = useState<PlanWeek | null>(null);
  const del = useDeletePlan(gid ?? '');
  const failed = q.isError || q.fetchStatus === 'paused';
  const plan = d?.plan;
  const st = d?.state;
  const staff = Boolean(d?.staff);
  const rows = useMemo(() => (st ? sortPlanRows(st.students, progressOrder) : []), [st, progressOrder]);
  const mine = st?.students.find((s) => s.user_id === uid);

  // При открытии видна «Эта неделя» (AC-24)
  const curRef = useRef<HTMLLIElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !curRef.current) return;
    scrolled.current = true;
    curRef.current.scrollIntoView?.({ block: 'center' });
  }, [st]);

  const goBack = () => ((window.history.state as { idx?: number } | null)?.idx ? nav(-1) : nav('/'));
  const dueKey = plan?.due_date ?? null;

  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex h-11 flex-none items-center gap-1 rounded-full border border-line bg-surface px-4 text-sm font-bold text-gold"
          data-testid="plan-back"
        >
          ← {t.sprog.back}
        </button>
      </div>
      <h1 className="mb-1 truncate text-[26px] font-black leading-tight tracking-tight">{plan?.title ?? t.plan.title}</h1>

      {!d ? (
        failed ? (
          <div className="card text-center" data-testid="plan-fail">
            <p className="mb-3">{t.plan.loadFail}</p>
            <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void q.refetch()}>
              {t.common.retry}
            </button>
          </div>
        ) : (
          <Spinner />
        )
      ) : !plan || !st ? (
        <div className="card mt-3 grid gap-3 py-6 text-center" data-testid="plan-none">
          <p className="font-bold">{t.plan.none}</p>
          {staff && (
            <button type="button" onClick={() => setSheet('create')} className="min-h-12 rounded-2xl bg-accent px-4 font-extrabold text-onaccent" data-testid="plan-create">
              {t.plan.title}
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="num mb-2 text-sm text-muted" data-testid="plan-headline">
            {plan.status === 'done' ? fmt(t.plan.doneLine, { title: plan.title, p: st.p }) : planHeadline(plan, st, t)}
          </p>
          {failed && (
            <div className="mb-2" data-testid="plan-offline">
              <Chip kind="warn">{fmt(t.sprog.offlineAt, { time: hhmm(d._fetchedAt) })}</Chip>
            </div>
          )}
          <div className="card mb-3 grid gap-1 p-3" data-testid="plan-summary">
            {dueKey && st.n !== null && (
              <b className="num text-[16px]" data-testid="plan-total">
                {fmt(t.plan.totalLine, { date: ddmm(dueKey), n: st.n, x: st.first ?? '', y: st.last ?? '' })}
              </b>
            )}
            <span className="num text-[15px]" data-testid="plan-passed">
              {st.n !== null ? fmt(t.plan.passedGroupOf, { p: st.p, n: st.n }) : fmt(t.plan.passedGroup, { p: st.p })}
            </span>
            {mine && (
              <span className="mt-1 grid gap-1.5" data-testid="plan-you">
                <span className="num text-[15px] font-bold text-gold">{fmt(t.plan.youFull, { r: mine.r, p: st.p, s: mine.s })}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-line/60">
                  <i className="block h-full rounded-full bg-gold" style={{ width: `${planPct(mine.r, st.p)}%` }} />
                </span>
              </span>
            )}
          </div>

          <ul className="mb-3 grid grid-cols-1 gap-1.5" data-testid="plan-weeks">
            {st.weeks.map((w) => {
              const future = !w.past && !w.current;
              const canEdit = staff && plan.status === 'active' && (future || w.current);
              const body = (
                <>
                  <span className="num min-w-0 flex-1 text-[15px] font-bold">
                    {w.past ? '✓ ' : ''}
                    {weekLine(w, t)}
                  </span>
                  <span className="flex flex-none flex-wrap justify-end gap-1">
                    {w.current && <Chip kind="ok">{t.plan.thisWeek}</Chip>}
                    {w.override === 'repeat' && <Chip kind="neutral">{t.plan.repeat}</Chip>}
                    {w.override === 'page' && <Chip kind="neutral">{t.plan.changed}</Chip>}
                  </span>
                </>
              );
              const cls = `card flex min-h-12 w-full flex-wrap items-center gap-2 px-3 py-2 text-left ${w.current ? 'border-accent bg-accent/10' : ''} ${w.past ? 'opacity-60' : ''}`;
              return (
                <li key={w.week_start} ref={w.current ? curRef : undefined} data-testid="plan-week" data-current={w.current ? '1' : undefined}>
                  {canEdit ? (
                    <button type="button" className={cls} onClick={() => (w.current ? setSheet('group') : setWeekSel(w))}>
                      {body}
                    </button>
                  ) : (
                    <div className={cls}>{body}</div>
                  )}
                  {dueKey && !w.b_in && (
                    <p className="num px-3 pt-1 text-[12px] text-muted" data-testid="plan-after-due">
                      B · {fmt(t.plan.afterDue, { date: ddmm(dueKey) })}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {st.more_after && <p className="mb-3 text-center text-[13px] text-muted">{t.plan.moreAfter}</p>}

          {rows.length > 0 && (
            <section className="mb-3" data-testid="plan-students">
              <h2 className="h-section mb-2">{t.plan.students}</h2>
              <div className="mb-2">
                <Segmented
                  value={progressOrder}
                  onChange={(v) => savePrefs({ progressOrder: v })}
                  ariaLabel={t.progress.orderLabel}
                  testId="plan-order"
                  options={[
                    { value: 'most', label: t.progress.orderMost },
                    { value: 'least', label: t.progress.orderLeast },
                  ]}
                />
              </div>
              <ul className="grid grid-cols-1 gap-2">
                {rows.map((s) => (
                  <li key={s.user_id} data-testid="plan-student">
                    <button
                      type="button"
                      onClick={() => nav(`/progress/${s.user_id}`)}
                      className={`card flex min-h-[60px] w-full items-center gap-3 p-3 text-left ${s.me ? 'border-accent/50 bg-accent/10' : ''}`}
                    >
                      <span className="min-w-0 flex-1">
                        <b className="block truncate">{s.name}</b>
                        <span className="mt-1.5 flex items-center gap-2">
                          <span className="num flex-none text-[14px] font-bold text-gold">
                            {s.r}/{st.p}
                          </span>
                          <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line/60">
                            <i className="block h-full rounded-full bg-gold" style={{ width: `${planPct(s.r, st.p)}%` }} />
                          </span>
                        </span>
                      </span>
                      <span className="num flex-none text-[13px] text-muted">{fmt(t.plan.passedShort, { s: s.s })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {staff && (
            <div className="mb-3 flex flex-wrap gap-2">
              {plan.status === 'active' && (
                <button type="button" onClick={() => setSheet('edit')} className="min-h-12 flex-1 basis-40 rounded-2xl border border-line bg-surface px-3 font-extrabold text-gold" data-testid="plan-edit">
                  {t.plan.edit}
                </button>
              )}
              <button type="button" onClick={() => setSheet('delete')} className="min-h-12 flex-1 basis-40 rounded-2xl border border-line bg-surface px-3 font-extrabold text-err" data-testid="plan-delete">
                {t.plan.del}
              </button>
            </div>
          )}
        </>
      )}

      {gid && d && (sheet === 'create' || sheet === 'edit') && <PlanSheet gid={gid} data={d} edit={sheet === 'edit'} onClose={() => setSheet(null)} />}
      {gid && weekSel && <PlanWeekSheet gid={gid} week={weekSel} onClose={() => setWeekSel(null)} />}
      {gid && sheet === 'group' && (
        <AssignSheet open onClose={() => setSheet(null)} gymId={gid} current={st?.weeks.find((w) => w.current)?.page_a ?? null} />
      )}
      {sheet === 'delete' && plan && (
        <Sheet open onClose={() => setSheet(null)}>
          <div className="grid gap-3" data-testid="plan-delete-confirm">
            <p className="text-[16px] font-bold">{fmt(t.plan.delConfirm, { title: plan.title })}</p>
            <button
              type="button"
              disabled={del.isPending}
              onClick={() =>
                del.mutate(undefined, {
                  onSuccess: () => setSheet(null),
                  onError: (e) => toast(planErrorText(e, t)),
                })
              }
              className="h-12 rounded-2xl border border-err bg-surface2 font-extrabold text-err disabled:opacity-60"
              data-testid="plan-delete-yes"
            >
              {t.plan.delYes}
            </button>
            <button type="button" onClick={() => setSheet(null)} className="h-12 rounded-2xl border border-line bg-surface2 font-bold">
              {t.common.cancel}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
