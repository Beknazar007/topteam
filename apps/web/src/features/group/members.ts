import type { Role } from '../../lib/me';

export interface Member {
  user_id: string;
  role: Role;
  name: string;
  avatar_url: string | null;
}

export type MemberAction = 'make_ustaz' | 'unmake_ustaz' | 'remove';

/**
 * Какие кнопки видит участник группы у строки другого участника (AC-9). Права всё равно проверяет БД —
 * это лишь скрытие лишних кнопок:
 * владелец — «Сделать устазом» / «Снять роль устаза» и «Убрать» у любого, кроме себя;
 * устаз — только «Убрать» и только у учеников; ученику список не показывается.
 */
export function memberActions(myRole: Role | null | undefined, myId: string, m: Member): MemberAction[] {
  if (m.user_id === myId || m.role === 'owner') return [];
  if (myRole === 'owner') return [m.role === 'ustaz' ? 'unmake_ustaz' : 'make_ustaz', 'remove'];
  if (myRole === 'ustaz' && m.role === 'student') return ['remove'];
  return [];
}

const ORDER: Record<Role, number> = { owner: 0, ustaz: 1, student: 2 };

/** Сначала владелец и устазы, затем ученики, внутри — по имени. */
export function sortMembers(list: Member[]): Member[] {
  return [...list].sort((a, b) => ORDER[a.role] - ORDER[b.role] || a.name.localeCompare(b.name, 'ru'));
}
