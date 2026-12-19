import { useNavigate } from 'react-router-dom';
import { ddmm } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';
import { planPct, type GroupPlan } from '../../lib/plan';

/**
 * Карточка «План группы» на «Неделе» (AC-29): название, срок, остаток и «Вы: r из P» с полосой; нажатие — /plan.
 * Только при действующем плане.
 */
export function PlanCard({ data, userId }: { data: GroupPlan | undefined; userId: string | undefined }) {
  const t = useT();
  const nav = useNavigate();
  const plan = data?.plan;
  const st = data?.state;
  if (!plan || !st || plan.status !== 'active') return null;
  const me = st.students.find((s) => s.user_id === userId);
  return (
    <button type="button" onClick={() => nav('/plan')} className="card mb-3 flex min-h-14 w-full items-center gap-3 p-3.5 text-left" data-testid="plan-card">
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <b className="min-w-0 truncate text-[16px]">{plan.title}</b>
          <span className="num flex-none text-[13px] text-muted">
            {plan.due_date ? fmt(t.plan.dueShort, { date: ddmm(plan.due_date) }) : t.plan.dueLater}
          </span>
        </span>
        {plan.due_date && st.n !== null && (
          <span className="num block text-[13px] text-muted">{fmt(t.plan.leftLine, { x: st.x ?? 0, y: Math.max(0, st.n - st.p) })}</span>
        )}
        {me && (
          <span className="mt-1.5 flex items-center gap-2">
            <span className="num flex-none text-[14px] font-bold text-gold">{fmt(t.plan.youShort, { r: me.r, p: st.p })}</span>
            <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line/60">
              <i className="block h-full rounded-full bg-gold" style={{ width: `${planPct(me.r, st.p)}%` }} />
            </span>
          </span>
        )}
      </span>
      <span className="flex-none text-2xl font-black text-gold" aria-hidden>
        ›
      </span>
    </button>
  );
}

/** Блок «План группы» внизу прогресса ученика (AC-31): только цифры, поэтому его видят все участники группы. */
export function PlanBlock({ data, studentId }: { data: GroupPlan | undefined; studentId: string }) {
  const t = useT();
  const nav = useNavigate();
  const st = data?.state;
  const row = st?.students.find((s) => s.user_id === studentId);
  if (!data?.plan || !st || !row) return null;
  return (
    <button type="button" onClick={() => nav('/plan')} className="card mb-3 flex min-h-12 w-full items-center gap-3 p-3 text-left" data-testid="sprog-plan">
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[15px]">
          {t.plan.title} · {data.plan.title}
        </b>
        <span className="num block text-[14px] text-muted">{fmt(t.plan.studentLine, { r: row.r, p: st.p, s: row.s })}</span>
      </span>
      <span className="flex-none text-2xl font-black text-gold" aria-hidden>
        ›
      </span>
    </button>
  );
}
