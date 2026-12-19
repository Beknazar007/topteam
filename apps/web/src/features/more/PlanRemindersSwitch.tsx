import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Switch } from '../../components/ui/Switch';
import { useT } from '../../lib/i18n';
import { ME_KEY, type Me, type Profile } from '../../lib/me';
import { errorText, supabase } from '../../lib/supabase';

/**
 * «План группы» (student-progress AC-36): profiles.notify_plan — ежедневное сообщение о плане и сообщения о новом плане
 * и дате. По умолчанию включён. При выключенных «Напоминаниях» (/stop) не приходит ничего — переключатель неактивен.
 */
export function PlanRemindersSwitch({ profile }: { profile: Profile }) {
  const t = useT();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const on = profile.notify_plan !== false;
  const disabled = !profile.notify;

  const setLocal = (notify_plan: boolean) =>
    qc.setQueriesData<Me | null>({ queryKey: ME_KEY }, (m) => (m ? { ...m, profile: { ...m.profile, notify_plan } } : m));

  const change = async (v: boolean) => {
    if (disabled) return;
    setError(null);
    setLocal(v);
    const { error: e } = await supabase.from('profiles').update({ notify_plan: v }).eq('id', profile.id);
    if (e) {
      setLocal(!v);
      setError(errorText(e, t));
    }
    void qc.invalidateQueries({ queryKey: ME_KEY });
  };

  return (
    <div className={`border-b border-line px-4 py-2 last:border-0 ${disabled ? 'opacity-50' : ''}`} data-testid="plan-reminders">
      <div className="flex min-h-[44px] items-center gap-3">
        <span className="min-w-0 flex-1 font-semibold">{t.plan.reminders}</span>
        <fieldset disabled={disabled} className="contents">
          <Switch on={on && !disabled} label={t.plan.reminders} onChange={change} />
        </fieldset>
      </div>
      <p className="pb-1 text-xs text-muted">{t.plan.remindersHint}</p>
      {error && (
        <p role="alert" className="pb-1 text-sm font-semibold text-err">
          {error}
        </p>
      )}
    </div>
  );
}
