import { useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { Stepper } from '../../components/ui/Stepper';
import { useGroupSettings } from '../../lib/api/group';
import { useT } from '../../lib/i18n';
import type { Group } from '../../lib/me';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';

const hm = (s: string) => s.slice(0, 5); // 'HH:MM:SS' из БД → 'HH:MM' для <input type="time">

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-2 border-b border-line py-2 last:border-0">
    <span className="min-w-0 flex-1 basis-40 font-semibold">{label}</span>
    {children}
  </label>
);

/**
 * Настройки группы (AC-7): «Урок в воскресенье», «Урок в четверг», «Утреннее напоминание», «Повторений на страницу».
 * Сохраняются на сервере (update_group_settings); там же пересчитывается текущая неделя учеников (AC-8).
 */
export function GroupSettingsCard({ group }: { group: Group }) {
  const t = useT();
  const save = useGroupSettings(group.id);
  const [sun, setSun] = useState(hm(group.lesson_sun));
  const [thu, setThu] = useState(hm(group.lesson_thu));
  const [morning, setMorning] = useState(hm(group.morning_at));
  const [reps, setReps] = useState(group.reps_default);
  const dirty = sun !== hm(group.lesson_sun) || thu !== hm(group.lesson_thu) || morning !== hm(group.morning_at) || reps !== group.reps_default;
  const time = 'num h-12 rounded-2xl border border-line bg-surface2 px-3 text-lg font-bold text-text';

  return (
    <>
      <h2 className="h-section">{t.group.settings}</h2>
      <div className="card py-1" data-testid="group-settings">
        <Field label={t.group.lessonSun}>
          <input type="time" required className={time} value={sun} onChange={(e) => e.target.value && setSun(e.target.value)} />
        </Field>
        <Field label={t.group.lessonThu}>
          <input type="time" required className={time} value={thu} onChange={(e) => e.target.value && setThu(e.target.value)} />
        </Field>
        <Field label={t.group.morning}>
          <input type="time" required min="05:00" max="12:00" className={time} value={morning} onChange={(e) => e.target.value && setMorning(e.target.value)} />
        </Field>
        <div className="flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-2 py-2">
          <span className="min-w-0 flex-1 basis-40 font-semibold">{t.group.reps}</span>
          <Stepper value={reps} min={1} max={200} onChange={setReps} label={t.group.reps} />
        </div>
      </div>
      <p className="mt-2 text-[13px] text-muted">{t.group.settingsHint}</p>
      {dirty && (
        <Button
          className="mt-3"
          disabled={save.isPending}
          onClick={() =>
            save.mutate(
              { lesson_sun: sun, lesson_thu: thu, morning_at: morning, reps },
              { onSuccess: () => toast(t.group.saved), onError: (e) => toast(errorText(e, t)) },
            )
          }
        >
          {t.group.save}
        </Button>
      )}
    </>
  );
}
