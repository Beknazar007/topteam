import { fetchMe, homePath, isStaff, type Role } from './me';
import { memberActions, sortMembers, type Member } from '../features/group/members';

describe('роли', () => {
  it('isStaff: устаз и владелец — да, ученик и «без группы» — нет', () => {
    expect(isStaff('ustaz')).toBe(true);
    expect(isStaff('owner')).toBe(true);
    expect(isStaff('student')).toBe(false);
    expect(isStaff(null)).toBe(false);
    expect(isStaff(undefined)).toBe(false);
  });
  it('главный экран роли (AC-6, AC-42)', () => {
    expect(homePath('student')).toBe('/');
    expect(homePath('ustaz')).toBe('/students');
    expect(homePath('owner')).toBe('/students');
  });
});

describe('кнопки участников (AC-9)', () => {
  const m = (user_id: string, role: Role): Member => ({ user_id, role, name: user_id, avatar_url: null });
  it('владелец: устаз/ученик — роль и «Убрать»; себя и владельца — ничего', () => {
    expect(memberActions('owner', 'o', m('s', 'student'))).toEqual(['make_ustaz', 'remove']);
    expect(memberActions('owner', 'o', m('u', 'ustaz'))).toEqual(['unmake_ustaz', 'remove']);
    expect(memberActions('owner', 'o', m('o', 'owner'))).toEqual([]);
  });
  it('устаз: только «Убрать» и только у учеников', () => {
    expect(memberActions('ustaz', 'u', m('s', 'student'))).toEqual(['remove']);
    expect(memberActions('ustaz', 'u', m('u2', 'ustaz'))).toEqual([]);
    expect(memberActions('ustaz', 'u', m('o', 'owner'))).toEqual([]);
    expect(memberActions('ustaz', 'u', m('u', 'ustaz'))).toEqual([]);
  });
  it('ученик: никаких кнопок', () => {
    expect(memberActions('student', 's', m('s2', 'student'))).toEqual([]);
  });
  it('сортировка: владелец, устазы, ученики; внутри — по имени', () => {
    const list = [m('Я', 'student'), m('Б', 'ustaz'), m('А', 'student'), m('В', 'owner')];
    expect(sortMembers(list).map((x) => x.user_id)).toEqual(['В', 'Б', 'А', 'Я']);
  });
});

describe('fetchMe: ошибки запросов не превращаются в «нет группы» (ревью этапа 0, №1)', () => {
  type R = { data: unknown; error: unknown };
  const client = (profile: R, member: R, owner: R) => {
    const chain = (r: R) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => r }) }) });
    return {
      from: (t: string) => chain(t === 'profiles' ? profile : member),
      rpc: async () => owner,
    } as unknown as Parameters<typeof fetchMe>[0];
  };
  const prof = { data: { id: 'u', display_name: 'А', lang: 'ru' }, error: null };
  const err = { data: null, error: { message: 'Failed to fetch' } };
  it('ошибка gym_members → исключение', async () => {
    await expect(fetchMe(client(prof, err, { data: false, error: null }), 'u')).rejects.toEqual({ message: 'Failed to fetch' });
  });
  it('ошибка is_app_owner → исключение', async () => {
    await expect(fetchMe(client(prof, { data: null, error: null }, err), 'u')).rejects.toEqual({ message: 'Failed to fetch' });
  });
  it('без ошибок: нет членства → group null, role null', async () => {
    const me = await fetchMe(client(prof, { data: null, error: null }, { data: true, error: null }), 'u');
    expect(me?.group).toBeNull();
    expect(me?.role).toBeNull();
    expect(me?.isAppOwner).toBe(true);
  });
  it('с членством → группа и роль', async () => {
    const me = await fetchMe(client(prof, { data: { role: 'ustaz', gyms: { id: 'g', name: 'Г' } }, error: null }, { data: false, error: null }), 'u');
    expect(me?.group?.id).toBe('g');
    expect(me?.role).toBe('ustaz');
  });
});
