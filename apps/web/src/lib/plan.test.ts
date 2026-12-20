import { DICTS } from './i18n';
import { planErrorText, planHeadline, planPct, sortPlanRows, validatePlan, weekLine, type PlanStudent } from './plan';

const t = DICTS.ru;
const S = (name: string, r: number, s: number, me = false): PlanStudent => ({ user_id: `id-${name}`, name, r, s, me });

describe('план: порядок учеников (AC-24)', () => {
  const rows = [S('Эмир', 5, 1), S('Айбек', 8, 3), S('Бакыт', 5, 2), S('Нурлан', 5, 1), S('Азамат', 0, 0)];
  it('«Больше всех»: r ↓, s ↓, имя А→Я', () => {
    expect(sortPlanRows(rows, 'most').map((x) => x.name)).toEqual(['Айбек', 'Бакыт', 'Нурлан', 'Эмир', 'Азамат']);
  });
  it('«Меньше всех»: r ↑, s ↑, имя по-прежнему А→Я; по умолчанию — «Меньше всех»', () => {
    expect(sortPlanRows(rows, 'least').map((x) => x.name)).toEqual(['Азамат', 'Нурлан', 'Эмир', 'Бакыт', 'Айбек']);
    expect(sortPlanRows(rows).map((x) => x.name)).toEqual(['Азамат', 'Нурлан', 'Эмир', 'Бакыт', 'Айбек']);
  });
  it('не меняет исходный список', () => {
    sortPlanRows(rows, 'most');
    expect(rows[0].name).toBe('Эмир');
  });
});

describe('план: подписи', () => {
  it('неделя — «Вс 20.12 → Вс 27.12 · Стр. 66–67»', () => {
    expect(weekLine({ week_start: '2026-12-20', page_a: 66, page_b: 67 }, t)).toBe('Вс 20.12 → Вс 27.12 · Стр. 66–67');
    expect(weekLine({ week_start: '2026-12-20', page_a: 66, page_b: 67 }, DICTS.ky)).toContain('66–67-беттер');
  });
  it('«до 16.02 · осталось 5 нед.» и без даты', () => {
    expect(planHeadline({ due_date: '2027-02-16' }, { x: 5 }, t)).toBe('до 16.02 · осталось 5 нед.');
    expect(planHeadline({ due_date: null }, { x: null }, t)).toBe('Дата окончания пока не задана');
  });
  it('полоса r из P', () => {
    expect(planPct(5, 8)).toBe(62.5);
    expect(planPct(0, 0)).toBe(0);
    expect(planPct(9, 8)).toBe(100);
  });
});

describe('план: ошибки (AC-20)', () => {
  it('коды RPC → тексты; invalid_due различает «не в будущем» и «нет уроков»', () => {
    expect(planErrorText({ message: 'plan_exists' }, t)).toBe('У группы уже есть план. Измените его');
    expect(planErrorText({ message: 'invalid_due' }, t, { due: '2026-12-19', today: '2026-12-19' })).toBe('Дата окончания должна быть в будущем');
    expect(planErrorText({ message: 'invalid_due' }, t, { due: '2026-12-20', today: '2026-12-19' })).toBe('До этой даты нет ни одного урока');
    expect(planErrorText({ message: 'range_too_long' }, t)).toBe('Не дальше 366 дней');
    expect(planErrorText({ message: 'invalid_time' }, t)).toBe('Время — с 05:00 до 21:00');
    expect(planErrorText({ message: 'week_closed' }, t)).toBe('Эту неделю уже нельзя изменить');
  });
  it('проверки шторки до запроса', () => {
    const ok = { title: 'До Орозо', due: null, remind: '13:00' };
    expect(validatePlan(ok, '2026-12-19', '2027-12-20', t)).toBeNull();
    expect(validatePlan({ ...ok, title: ' Я ' }, '2026-12-19', '2027-12-20', t)).toBe('Название — от 2 до 80 символов');
    expect(validatePlan({ ...ok, due: '2026-12-19' }, '2026-12-19', '2027-12-20', t)).toBe('Дата окончания должна быть в будущем');
    expect(validatePlan({ ...ok, due: '2027-12-21' }, '2026-12-19', '2027-12-20', t)).toBe('Не дальше 366 дней');
    expect(validatePlan({ ...ok, remind: '04:30' }, '2026-12-19', '2027-12-20', t)).toBe('Время — с 05:00 до 21:00');
    expect(validatePlan({ ...ok, remind: '21:00' }, '2026-12-19', '2027-12-20', t)).toBeNull();
  });
});
