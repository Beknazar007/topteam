import { Segmented } from '../../components/ui/Segmented';
import { useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { supabase } from '../../lib/supabase';
import { useTheme, type ThemeMode } from '../../lib/theme';
import { LanguagePicker } from './LanguagePicker';

/**
 * «Ещё» (AC-36), этап 0: «Язык», «Тема», «Выйти».
 * Вид листа, «Не гасить экран», вибрация, звук, напоминания, импорт и «Как пользоваться» добавляются по этапам 1, 5, 6.
 */
export function MorePage() {
  const me = useMe();
  const t = useT();
  const { mode, setMode } = useTheme();
  if (!me.data) return null;
  const { profile, group } = me.data;

  return (
    <>
      <h1 className="mb-1 text-[28px] font-black leading-tight tracking-tight">{t.more.title}</h1>
      <div className="mb-2 truncate text-sm text-muted">
        {profile.display_name}
        {group ? ` · ${group.name}` : ''}
      </div>

      <h2 className="h-section">{t.more.language}</h2>
      <LanguagePicker profile={profile} />

      <h2 className="h-section">{t.more.theme}</h2>
      <Segmented<ThemeMode>
        value={mode}
        onChange={setMode}
        options={[
          { value: 'paper', label: t.more.paper },
          { value: 'night', label: t.more.night },
          { value: 'system', label: t.more.system },
        ]}
      />

      <button
        className="mt-8 flex h-12 w-full items-center justify-center rounded-2xl border border-line bg-surface font-extrabold text-err"
        onClick={() => supabase.auth.signOut()}
      >
        {t.common.logout}
      </button>
      <p className="mt-6 text-center text-xs text-dim">{t.more.credits}</p>
    </>
  );
}
