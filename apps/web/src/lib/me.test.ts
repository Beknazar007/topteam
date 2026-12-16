import { homePath, isStaff, type Role } from './me';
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
