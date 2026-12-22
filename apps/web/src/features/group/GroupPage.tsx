import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { Spinner } from '../../components/ui/Spinner';
import { fmt, useT } from '../../lib/i18n';
import { useMe, type Group, type Role } from '../../lib/me';
import { errorText, supabase } from '../../lib/supabase';
import { InviteCard } from './InviteCard';
import { ChatCard } from './ChatCard';
import { GroupSettingsCard } from './GroupSettings';
import { memberActions, sortMembers, type Member, type MemberAction } from './members';
import { PageHeader } from '../../components/ui/PageHeader';

const membersKey = (gid: string) => ['group-members', gid];
const settingsKey = (g: Group) => [g.lesson_sun, g.lesson_thu, g.morning_at, g.reps_default].join('|');

/** Участники группы. RLS отдаёт staff всех участников вместе с профилями (can_see_profile). */
function useMembers(gid: string) {
  return useQuery({
    queryKey: membersKey(gid),
    queryFn: async (): Promise<Member[]> => {
      const { data, error } = await supabase
        .from('gym_members')
        .select('user_id, role, profiles(display_name, avatar_url)')
        .eq('gym_id', gid);
      if (error) throw error;
      return sortMembers(
        (data ?? []).map((r) => {
          const p = r.profiles as unknown as { display_name: string; avatar_url: string | null } | null;
          return { user_id: r.user_id as string, role: r.role as Role, name: p?.display_name ?? '—', avatar_url: p?.avatar_url ?? null };
        }),
      );
    },
  });
}

/** «Группа» (устаз и владелец): приглашение, Telegram-группа шакиртов (chat-report), время уроков и цель (AC-7, AC-8), участники (AC-9). */
export function GroupPage() {
  const me = useMe();
  if (!me.data?.group) return null;
  return (
    <>
      <PageHeader title={me.data.group.name} />
      <InviteCard group={me.data.group} />
      <ChatCard group={me.data.group} />
      {/* Ключ — значения с сервера: после сохранения (или правки с другого устройства) форма берёт их заново */}
      <GroupSettingsCard key={settingsKey(me.data.group)} group={me.data.group} />
      <Members group={me.data.group} myRole={me.data.role} myId={me.data.profile.id} />
    </>
  );
}

function Members({ group, myRole, myId }: { group: Group; myRole: Role | null; myId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const members = useMembers(group.id);
  const [confirm, setConfirm] = useState<Member | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = useMutation({
    mutationFn: async ({ m, action }: { m: Member; action: MemberAction }) => {
      const { error: e } =
        action === 'remove'
          ? await supabase.rpc('remove_member', { p_gym: group.id, p_user: m.user_id })
          : await supabase.rpc('set_member_role', {
              p_gym: group.id,
              p_user: m.user_id,
              p_role: action === 'make_ustaz' ? 'ustaz' : 'student',
            });
      if (e) throw e;
    },
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e, t)),
    onSettled: () => qc.invalidateQueries({ queryKey: membersKey(group.id) }),
  });

  const label: Record<MemberAction, string> = {
    make_ustaz: t.group.makeUstaz,
    unmake_ustaz: t.group.unmakeUstaz,
    remove: t.group.remove,
  };

  return (
    <>
      <h2 className="h-section">
        {t.group.members}
        {members.data ? ` · ${members.data.length}` : ''}
      </h2>
      {members.isLoading && <Spinner label={t.common.loading} />}
      {error && (
        <p role="alert" className="mb-2 text-sm font-semibold text-err">
          {error}
        </p>
      )}
      <ul className="grid gap-2">
        {members.data?.map((m) => {
          const actions = memberActions(myRole, myId, m);
          return (
            <li key={m.user_id} className="card flex flex-wrap items-center gap-3 p-3" data-testid="member">
              <Avatar name={m.name} url={m.avatar_url} size={40} />
              <div className="min-w-0 flex-1 basis-32">
                <div className="truncate font-bold">
                  {m.name}
                  {m.user_id === myId && <span className="font-normal text-muted"> ({t.group.you})</span>}
                </div>
                <div className={`text-[13px] ${m.role === 'student' ? 'text-muted' : 'text-gold'}`}>{t.roles[m.role]}</div>
              </div>
              {actions.length > 0 && (
                <div className="flex w-full flex-wrap gap-2">
                  {actions.map((a) => (
                    <button
                      key={a}
                      disabled={act.isPending}
                      onClick={() => (a === 'remove' ? setConfirm(m) : act.mutate({ m, action: a }))}
                      className={`min-h-12 flex-1 basis-36 rounded-2xl border border-line px-3 text-sm font-extrabold disabled:opacity-50 ${
                        a === 'remove' ? 'bg-surface text-err' : 'bg-surface2 text-text'
                      }`}
                    >
                      {label[a]}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Sheet open={Boolean(confirm)} onClose={() => setConfirm(null)}>
        {confirm && (
          <div className="grid gap-3">
            <div className="text-lg font-black">{fmt(t.group.removeQ, { name: confirm.name })}</div>
            <p className="text-sm text-muted">{t.group.removeHint}</p>
            <button
              className="min-h-12 rounded-2xl bg-err/15 font-extrabold text-err"
              onClick={() => {
                act.mutate({ m: confirm, action: 'remove' });
                setConfirm(null);
              }}
            >
              {t.group.remove}
            </button>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              {t.common.cancel}
            </Button>
          </div>
        )}
      </Sheet>
    </>
  );
}
