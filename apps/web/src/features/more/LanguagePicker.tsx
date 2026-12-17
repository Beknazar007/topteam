import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Segmented } from '../../components/ui/Segmented';
import { useT } from '../../lib/i18n';
import { ME_KEY, type Me, type Profile } from '../../lib/me';
import { errorText, supabase } from '../../lib/supabase';

/** «Русский / Кыргызча»: язык хранится в профиле на сервере — по нему пишет и бот (AC-37). */
export function LanguagePicker({ profile }: { profile: Profile }) {
  const t = useT();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const change = async (lang: Profile['lang']) => {
    if (lang === profile.lang) return;
    setError(null);
    // Сразу переключаем интерфейс, не дожидаясь сети
    qc.setQueriesData<Me | null>({ queryKey: ME_KEY }, (m) => (m ? { ...m, profile: { ...m.profile, lang } } : m));
    const { error: e } = await supabase.from('profiles').update({ lang }).eq('id', profile.id);
    if (e) setError(errorText(e, t));
    void qc.invalidateQueries({ queryKey: ME_KEY });
  };

  return (
    <>
      <Segmented
        value={profile.lang}
        onChange={change}
        options={[
          { value: 'ru', label: t.more.ru },
          { value: 'ky', label: t.more.ky },
        ]}
      />
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-err">
          {error}
        </p>
      )}
    </>
  );
}
