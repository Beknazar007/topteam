import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { STUDENTS_KEY, GROUP_PAGE_KEY } from '../../lib/api/group';
import { useT } from '../../lib/i18n';
import { ME_KEY, type Me, type Profile } from '../../lib/me';
import { errorText, supabase } from '../../lib/supabase';
import { toast } from '../../lib/toast';
import { EditIcon } from '../../components/ui/icons';
import { Avatar } from '../../components/ui/Avatar';

/** Ключ списка участников на экране «Группа» (GroupPage, membersKey) — по префиксу, для любой группы. */
const MEMBERS_KEY = 'group-members';

/**
 * Длина в символах, как length() в Postgres (check 1–64 на profiles.display_name):
 * эмодзи — один символ, а не две UTF-16-половинки.
 */
const nameLength = (s: string) => [...s].length;
const validName = (s: string) => {
  const n = nameLength(s.trim());
  return n >= 1 && n <= 64;
};

/**
 * Имя пользователя в «Ещё» с кнопкой «Изменить» (edit-name). Пишет profiles.display_name своей строки:
 * грант update(display_name) и RLS «правлю себя» уже в БД. Вход через Telegram имя не перезаписывает
 * (upsert_tg_profile при повторном входе обновляет только tg_username).
 */
export function NameEditor({ profile, groupName, roleName }: { profile: Profile; groupName?: string; roleName?: string }) {
  const t = useT();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(profile.display_name);
  const valid = validName(draft);

  const setName = (display_name: string) =>
    qc.setQueriesData<Me | null>({ queryKey: ME_KEY }, (m) => (m ? { ...m, profile: { ...m.profile, display_name } } : m));

  const save = async () => {
    if (!valid) return;
    const next = draft.trim();
    const prev = profile.display_name;
    setOpen(false);
    if (next === prev) return;
    setName(next); // сразу, не дожидаясь сети
    // select: RLS без ошибки вернула бы 0 строк — это тоже «не сохранилось»
    const { data, error } = await supabase.from('profiles').update({ display_name: next }).eq('id', profile.id).select('id');
    if (error || !data?.length) {
      setName(prev); // откат к тому, что на сервере
      toast(errorText(error ?? new Error('forbidden'), t));
    } else {
      toast(t.more.nameSaved);
    }
    // Имя показывают «Ученики» (group_students) и «Группа» (участники) — перечитать, если открыты на этом устройстве
    for (const k of [ME_KEY[0], STUDENTS_KEY, GROUP_PAGE_KEY, MEMBERS_KEY]) void qc.invalidateQueries({ queryKey: [k] });
  };

  return (
    <>
      {/* Профиль сверху вкладки «Я» (решение 2026-12-22): аватар, имя, группа и роль, ✎ — сменить имя */}
      <div className="card mb-2 flex min-w-0 items-center gap-3 p-3">
        <Avatar name={profile.display_name} url={profile.avatar_url} size={52} />
        <div className="min-w-0 flex-1">
          <div data-testid="my-name" className="truncate text-[18px] font-extrabold">
            {profile.display_name}
          </div>
          {(groupName || roleName) && <div className="truncate text-sm text-muted">{[groupName, roleName].filter(Boolean).join(' · ')}</div>}
        </div>
        <button
          type="button"
          aria-label={t.more.nameEditAria}
          onClick={() => {
            setDraft(profile.display_name);
            setOpen(true);
          }}
          title={t.more.nameEdit}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-gold active:scale-95"
        >
          {/* ✎ вместо кнопки «Изменить» (решение 2026-12-22) */}
          <EditIcon />
        </button>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="block">
            <span className="mb-2 block text-lg font-black">{t.more.name}</span>
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              autoComplete="name"
              enterKeyHint="done"
              className="h-12 w-full rounded-2xl border border-line bg-surface2 px-3 text-lg font-bold text-text"
            />
          </label>
          <p className="mt-2 text-[13px] text-muted">{t.more.nameHint}</p>
          <Button type="submit" className="mt-4" disabled={!valid}>
            {t.more.nameSave}
          </Button>
          <Button type="button" variant="ghost" className="mt-2" onClick={() => setOpen(false)}>
            {t.common.cancel}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
