import { guideFor } from './story-texts';

const shape = (g: ReturnType<typeof guideFor>) => g.ch.map((c) => [c.f, c.s.length, c.s.map((s) => s.k ?? '').join()]);
const text = (g: ReturnType<typeof guideFor>) => g.ch.flatMap((c) => [c.t, ...c.s.flatMap((s) => [s.t, s.s ?? ''])]).join(' ');

describe('«Как пользоваться» (AC-36, AC-37)', () => {
  it.each(['student', 'ustaz', 'owner'] as const)('%s: ru и ky — одинаковые главы и слайды', (role) => {
    expect(shape(guideFor('ky', role, 30))).toEqual(shape(guideFor('ru', role, 30)));
    expect(Object.keys(guideFor('ky', role, 30).ui).sort()).toEqual(Object.keys(guideFor('ru', role, 30).ui).sort());
  });
  it('ученику — глава «Заучивание», без «Не потеряй свои записи» и «Повторений на страницу»', () => {
    const g = guideFor('ru', 'student', 25);
    expect(g.ch.map((c) => c.t)).toContain('Заучивание');
    expect(text(g)).not.toMatch(/Не потеряй|Повторений на страницу|Изменить страницу/);
    expect(text(g)).toContain('Каждую — 25 раз');
  });
  it('устазу — ученики, сдача, группа; владельцу — ещё роли', () => {
    const u = guideFor('ru', 'ustaz', 30);
    expect(u.ch.map((c) => c.f)).toEqual(expect.arrayContaining(['students', 'card', 'group']));
    expect(text(u)).not.toContain('Владелец назначает');
    expect(text(guideFor('ru', 'owner', 30))).toContain('Владелец назначает устазов');
  });
  it('без следов CrossFit и пустых строк', () => {
    for (const lang of ['ru', 'ky'] as const)
      for (const role of ['student', 'ustaz', 'owner'] as const) {
        const g = guideFor(lang, role, 30);
        expect(text(g)).not.toMatch(/TopTeam|WOD|\bXP\b|лидерборд/);
        expect(g.ch.every((c) => c.t.trim() && c.s.length > 0 && c.s.every((s) => s.t.trim()))).toBe(true);
      }
  });
});
