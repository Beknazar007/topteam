import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { Switch } from '../../components/ui/Switch';
import { useCreatePlan, usePlanPreview, useUpdatePlan } from '../../lib/api/plan';
import { addDays, ddmm, weekRange } from '../../lib/hifz-week';
import { fmt, useT } from '../../lib/i18n';
import { planErrorText, validatePlan, type GroupPlan } from '../../lib/plan';
import { toast } from '../../lib/toast';

/**
 * Шторка «План» (AC-19, AC-27): создание и правка. Темп — 2 страницы в неделю, без выбора (решение 6).
 * Дата «До» необязательна: «Дата пока неизвестна» включено по умолчанию (решение 4). При правке первая неделя и её
 * страница не показываются — они не меняются. Живой итог считает сервер (group_plan_preview), а не вторая копия цепочки.
 */
export function PlanSheet({ gid, data, edit, onClose }: { gid: string; data: GroupPlan; edit: boolean; onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const plan = edit ? data.plan : null;
  const opts = data.start_options ?? [{ week: data.cur_week, page_a: data.group_page ?? null }];
  const [title, setTitle] = useState(plan?.title ?? t.plan.defaultTitle);
  const [unknown, setUnknown] = useState(plan ? plan.due_date === null : true);
  const [due, setDue] = useState(plan?.due_date ?? '');
  const [start, setStart] = useState(opts[0]?.week ?? data.cur_week);
  const isCur = start === data.cur_week;
  const groupPage = opts.find((o) => o.week === start)?.page_a ?? null;
  const [pageText, setPageText] = useState(data.group_page ? String(data.group_page) : '');
  const [remind, setRemind] = useState(plan?.remind_at ?? '13:00');
  const [shownErr, setShownErr] = useState<string | null>(null);
  const create = useCreatePlan(gid);
  const update = useUpdatePlan(gid);
  const busy = create.isPending || update.isPending;

  const page = isCur ? (/^\d+$/.test(pageText) ? Number(pageText) : null) : null;
  const dueVal = unknown || !due ? null : due;
  const maxDue = addDays(data.today, 366);
  const localErr = validatePlan({ title, due: dueVal, remind }, data.today, maxDue, t)
    ?? (!edit && isCur && (page === null ? groupPage === null : page < 1 || page > 604) ? t.plan.errPage : null);
  const preview = usePlanPreview(gid, edit ? null : localErr ? null : { start, page, due: dueVal });
  const pv = preview.data;

  const submit = () => {
    if (localErr) return setShownErr(localErr);
    const onError = (e: unknown) => setShownErr(planErrorText(e, t, { due: dueVal, today: data.today }));
    const onSuccess = () => {
      toast(t.plan.saved);
      onClose();
      nav('/plan');
    };
    if (edit) update.mutate({ title: title.trim(), due: dueVal, remind }, { onSuccess, onError });
    else create.mutate({ title: title.trim(), due: dueVal, start, page, remind }, { onSuccess, onError });
  };

  const input = 'num h-14 w-full min-w-0 rounded-2xl border border-line bg-surface2 px-3 text-lg font-bold text-text';
  return (
    <Sheet open onClose={onClose}>
      <div className="grid gap-3" data-testid="plan-sheet">
        <div className="text-lg font-black">{edit ? t.plan.edit : t.plan.title}</div>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-muted">{t.plan.name}</span>
          <input className={input} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} data-testid="plan-title" />
        </label>
        <div className="grid gap-1.5">
          <span className="text-sm font-semibold text-muted">{t.plan.due}</span>
          <div className="flex min-h-[44px] items-center gap-3">
            <span className="min-w-0 flex-1 font-semibold">{t.plan.dueUnknown}</span>
            <Switch on={unknown} label={t.plan.dueUnknown} onChange={setUnknown} />
          </div>
          {!unknown && (
            <input type="date" className={input} value={due} min={addDays(data.today, 1)} max={maxDue} onChange={(e) => setDue(e.target.value)} data-testid="plan-due" />
          )}
          <p className="text-[13px] text-muted">{t.plan.dueHint}</p>
        </div>
        {!edit && (
          <>
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold text-muted">{t.plan.firstWeek}</span>
              <select className={`${input} text-base`} value={start} onChange={(e) => setStart(e.target.value)} data-testid="plan-start">
                {opts.map((o) => (
                  <option key={o.week} value={o.week}>
                    {weekRange(o.week, t.time.days)}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="text-sm font-semibold text-muted">{t.plan.firstPage}</span>
              {isCur ? (
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={604}
                  className={input}
                  value={pageText}
                  onChange={(e) => setPageText(e.target.value)}
                  data-testid="plan-page"
                />
              ) : (
                <div className={`${input} flex items-center text-muted`} data-testid="plan-page-fixed">
                  {groupPage ?? '—'}
                </div>
              )}
            </label>
          </>
        )}
        <p className="text-[14px] font-semibold">{t.plan.pace}</p>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-muted">{t.plan.remindAt}</span>
          <input type="time" className={input} value={remind} min="05:00" max="21:00" onChange={(e) => setRemind(e.target.value)} data-testid="plan-remind" />
        </label>
        {!edit && (
          <p className="num min-h-5 text-[14px] font-bold text-gold" data-testid="plan-preview" aria-live="polite">
            {dueVal === null
              ? t.plan.previewNoDue
              : pv && pv.n !== null
                ? fmt(t.plan.previewDue, { date: ddmm(dueVal), w: pv.w ?? 0, n: pv.n, x: pv.first ?? '', y: pv.last ?? '' })
                : preview.isError
                  ? planErrorText(preview.error, t, { due: dueVal, today: data.today })
                  : ''}
          </p>
        )}
        {shownErr && (
          <p role="alert" className="text-sm font-bold text-err" data-testid="plan-error">
            {shownErr}
          </p>
        )}
        <Button disabled={busy} onClick={submit} data-testid="plan-save">
          {t.plan.save}
        </Button>
      </div>
    </Sheet>
  );
}
