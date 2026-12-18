import { DEFAULT_PREFS, loadPrefs, PREFS_KEY, savePrefs } from './prefs';

describe('prefs: порядок «Прогресса группы» (student-progress AC-2c)', () => {
  beforeEach(() => localStorage.clear());
  it('по умолчанию — «Меньше всех»', () => {
    expect(DEFAULT_PREFS.progressOrder).toBe('least');
    expect(loadPrefs().progressOrder).toBe('least');
  });
  it('неизвестное значение → «Меньше всех»', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ progressOrder: 'zzz' }));
    expect(loadPrefs().progressOrder).toBe('least');
  });
  it('выбор «Больше всех» сохраняется на устройстве и не трогает сортировку «Учеников»', () => {
    savePrefs({ progressOrder: 'most' });
    expect(loadPrefs().progressOrder).toBe('most');
    expect(loadPrefs().studentsSort).toBe('behind');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY)!).progressOrder).toBe('most');
  });
});
