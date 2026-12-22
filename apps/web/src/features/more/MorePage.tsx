import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Segmented } from '../../components/ui/Segmented';
import { Switch } from '../../components/ui/Switch';
import { MushafIcon } from '../../components/ui/icons';
import { ViewSheet } from '../../components/mushaf/ViewSheet';
import { useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { haptic, tick } from '../../lib/feedback';
import { supabase } from '../../lib/supabase';
import { useTheme, type ThemeMode } from '../../lib/theme';
import { openGuide } from '../guide/guide-store';
import { ImportButton } from './ImportButton';
import { LanguagePicker } from './LanguagePicker';
import { NameEditor } from './NameEditor';
import { RemindersSwitch } from './RemindersSwitch';
import { PlanRemindersSwitch } from './PlanRemindersSwitch';
import { PageHeader } from '../../components/ui/PageHeader';

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-h-[60px] items-center gap-3 border-b border-line px-4 py-2 last:border-0">
    <span className="min-w-0 flex-1 font-semibold">{label}</span>
    {children}
  </div>
);

/**
 * «Ещё» (AC-36). Имя с кнопкой «Изменить» (edit-name, все роли), «Как пользоваться», «Мусхаф», «Язык», «Тема», «Вид и размер шрифта», «Выйти»; у ученика ещё «Напоминания» (бот),
 * «Не гасить экран», «Вибрация», «Звук нажатия» и «Загрузить данные из старого приложения».
 * Напоминания AC-39–40 получают только ученики, поэтому переключатель — только у ученика (план, этап 5).
 */
export function MorePage() {
  const me = useMe();
  const t = useT();
  const { mode, setMode } = useTheme();
  const prefs = usePrefs();
  const [view, setView] = useState(false);
  if (!me.data) return null;
  const { profile, group, role } = me.data;
  const student = role === 'student';

  return (
    <>
      <PageHeader title={t.more.title} />
      <NameEditor profile={profile} groupName={group?.name} roleName={role ? t.roles[role] : undefined} />

      <button
        type="button"
        onClick={openGuide}
        className="mt-4 flex min-h-[60px] w-full items-center gap-3 rounded-card border border-line bg-surface px-4 py-2 text-left"
      >
        <span className="min-w-0 flex-1">
          <b className="block font-semibold">{t.more.guide}</b>
          <small className="text-xs text-muted">{t.more.guideHint}</small>
        </span>
        <span aria-hidden className="text-xl text-dim">›</span>
      </button>

      {/* Мусхаф ушёл из нижнего меню (там теперь «Прогресс») — вход сюда, плюс чип страницы на «Чтении» */}
      <Link
        to="/mushaf"
        className="mt-2 flex min-h-[60px] w-full items-center gap-3 rounded-card border border-line bg-surface px-4 py-2 text-left"
        data-testid="more-mushaf"
      >
        <MushafIcon />
        <span className="min-w-0 flex-1">
          <b className="block font-semibold">{t.tabs.mushaf}</b>
          <small className="text-xs text-muted">{t.more.mushafHint}</small>
        </span>
        <span aria-hidden className="text-xl text-dim">›</span>
      </Link>

      <h2 className="h-section">{t.more.language}</h2>
      <LanguagePicker profile={profile} />

      {student && (
        <>
          <h2 className="h-section">{t.more.secNotify}</h2>
          <div className="overflow-hidden rounded-card border border-line bg-surface">
            <RemindersSwitch profile={profile} />
            <PlanRemindersSwitch profile={profile} />
          </div>
        </>
      )}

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

      <h2 className="h-section">{t.more.secRead}</h2>
      <div className="overflow-hidden rounded-card border border-line bg-surface">
        <Row label={t.more.view}>
          <button type="button" onClick={() => setView(true)} className="h-11 max-w-[50%] truncate rounded-2xl border border-line bg-surface2 px-3.5 text-sm font-bold">
            {prefs.view === 'flow' ? `${t.view.flow} · ${prefs.flowFs}` : t.view.lines}
          </button>
        </Row>
        {student && (
          <Row label={t.more.awake}>
            <Switch on={prefs.awake} label={t.more.awake} onChange={(v) => savePrefs({ awake: v })} />
          </Row>
        )}
      </div>

      {student && (
        <>
          <h2 className="h-section">{t.more.secFeel}</h2>
          <div className="overflow-hidden rounded-card border border-line bg-surface">
            <Row label={t.more.haptic}>
              <Switch
                on={prefs.haptic}
                label={t.more.haptic}
                onChange={(v) => {
                  savePrefs({ haptic: v });
                  if (v) haptic();
                }}
              />
            </Row>
            <Row label={t.more.sound}>
              <Switch
                on={prefs.sound}
                label={t.more.sound}
                onChange={(v) => {
                  savePrefs({ sound: v });
                  if (v) tick(false, true);
                }}
              />
            </Row>
          </div>
        </>
      )}

      {student && (
        <>
          <h2 className="h-section">{t.more.secData}</h2>
          <div className="overflow-hidden rounded-card border border-line bg-surface">
            <ImportButton />
          </div>
        </>
      )}

      <button
        className="mt-8 flex h-12 w-full items-center justify-center rounded-2xl border border-line bg-surface font-extrabold text-err"
        onClick={() => supabase.auth.signOut()}
      >
        {t.common.logout}
      </button>
      <p className="mt-6 text-center text-xs text-dim">{t.more.credits}</p>
      <ViewSheet open={view} onClose={() => setView(false)} />
    </>
  );
}
