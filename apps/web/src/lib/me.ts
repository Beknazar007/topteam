import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './auth';

/** Роли в группе (gym_members.role). Владелец платформы без группы — отдельный признак isAppOwner. */
export type Role = 'owner' | 'ustaz' | 'student';

export interface Profile {
  id: string;
  tg_id: number;
  tg_username: string | null;
  display_name: string;
  avatar_url: string | null;
  notify: boolean;
  lang: 'ru' | 'ky';
}
/** Группа — таблица gyms (в интерфейсе — «группа»). */
export interface Group {
  id: string;
  name: string;
  invite_code: string;
  lesson_sun: string; // 'HH:MM:SS', урок в воскресенье по Бишкеку
  lesson_thu: string;
  morning_at: string; // утреннее напоминание
  reps_default: number;
}
export interface Me {
  profile: Profile;
  group: Group | null;
  role: Role | null;
  isAppOwner: boolean;
}

export const ME_KEY = ['me'];

/** Устаз и владелец группы — «staff»: экраны «Ученики» и «Группа». */
export function isStaff(role: Role | null | undefined): boolean {
  return role === 'ustaz' || role === 'owner';
}

/** Главный экран роли: ученик — «Чтение» (/), staff — «Ученики» (AC-6, AC-42). */
export function homePath(role: Role | null | undefined): string {
  return isStaff(role) ? '/students' : '/';
}

/** Текущий пользователь: профиль, группа (одна, AC-5), роль и признак владельца платформы. */
export function useMe() {
  const { session } = useAuth();
  const uid = session?.user.id;
  return useQuery({
    queryKey: [...ME_KEY, uid],
    enabled: Boolean(uid),
    queryFn: async (): Promise<Me | null> => {
      const [p, m, o] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', uid!).maybeSingle(),
        supabase.from('gym_members').select('role, gyms(*)').eq('user_id', uid!).maybeSingle(),
        supabase.rpc('is_app_owner'),
      ]);
      if (p.error) throw p.error;
      if (!p.data) return null;
      const group = (m.data?.gyms as unknown as Group | null) ?? null;
      return {
        profile: p.data as Profile,
        group,
        role: group ? ((m.data?.role as Role) ?? null) : null,
        isAppOwner: o.data === true,
      };
    },
  });
}
