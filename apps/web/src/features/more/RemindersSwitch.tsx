import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Switch } from '../../components/ui/Switch';
import { useT } from '../../lib/i18n';
import { ME_KEY, type Me, type Profile } from '../../lib/me';
import { errorText, supabase } from '../../lib/supabase';

/**
 * «Напоминания» (AC-36, AC-41): profiles.notify на сервере — по нему бот шлёт или не шлёт сообщения.
 * Тот же флаг меняют команды бота /stop и /notify, поэтому после сохранения профиль перечитывается.
 */
export function RemindersSwitch({ profile }: { profile: Profile }) {
  const t = useT();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const setNotify = (notify: boolean) =>
    qc.setQueriesData<Me | null>({ queryKey: ME_KEY }, (m) => (m ? { ...m, profile: { ...m.profile, notify } } : m));

  const change = async (notify: boolean) => {
    setError(null);
    setNotify(notify); // сразу, не дожидаясь сети
    const { error: e } = await supabase.from('profiles').update({ notify }).eq('id', profile.id);
    if (e) {
      setNotify(!notify); // не сохранилось — показываем, как есть на сервере
      setError(errorText(e, t));
    }
    void qc.invalidateQueries({ queryKey: ME_KEY });
  };

  return (
    <div className="border-b border-line px-4 py-2 last:border-0">
      <div className="flex min-h-[44px] items-center gap-3">
        <span className="min-w-0 flex-1 font-semibold">{t.more.reminders}</span>
        <Switch on={profile.notify} label={t.more.reminders} onChange={change} />
      </div>
      <p className="pb-1 text-xs text-muted">{t.more.remindersHint}</p>
      {error && (
        <p role="alert" className="pb-1 text-sm font-semibold text-err">
          {error}
        </p>
      )}
    </div>
  );
}
