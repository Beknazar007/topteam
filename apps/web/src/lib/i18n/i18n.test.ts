import { detectLang, DICTS, fmt } from './index';

/** Все пути ключей словаря: «tabs.reading», «login.features» … */
function keys(o: unknown, prefix = ''): string[] {
  if (Array.isArray(o)) return [`${prefix}[${o.length}]`];
  if (o && typeof o === 'object')
    return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
  return [prefix];
}
function values(o: unknown): string[] {
  if (typeof o === 'string') return [o];
  if (o && typeof o === 'object') return Object.values(o as Record<string, unknown>).flatMap(values);
  return [];
}

describe('i18n (AC-37)', () => {
  it('у ru и ky одинаковый набор ключей', () => {
    expect(keys(DICTS.ky).sort()).toEqual(keys(DICTS.ru).sort());
  });
  it('нет пустых строк; подстановки совпадают', () => {
    for (const d of [DICTS.ru, DICTS.ky]) expect(values(d).every((s) => s.trim().length > 0)).toBe(true);
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    const ru = keys(DICTS.ru);
    const get = (d: unknown, path: string) => path.split('.').reduce((o, k) => (o as Record<string, unknown>)[k], d) as unknown;
    for (const p of ru) {
      const a = get(DICTS.ru, p);
      if (typeof a === 'string') expect(ph(get(DICTS.ky, p) as string)).toBe(ph(a));
    }
  });
  it('ky переведён полностью: совпадает с ru только то, что одинаково на обоих языках', () => {
    // Имена собственные и общие слова: название приложения, «Мусхаф», «Устаз», «Тема», «Бот», названия языков, приветствие, «A — a · B — b»
    const SAME = ['app.name', 'tabs.mushaf', 'tabs.progress', 'onboarding.hello', 'roles.ustaz', 'errors.ustaz', 'more.theme', 'more.ru', 'more.ky',
      'more.secNotify', 'students.groupPages',
      // «Прогресс · <имя>» и названия месяцев в кыргызском обиходе — те же слова (student-progress)
      'sprog.titleOf', 'sprog.months[12]', 'plan.button',
      // «✓ 1 · ⏱ 0 · ✗ 3» рядом с «⏱ Дочитать» — только значки и числа (progress-catchup AC-4)
      'progress.statusLineTiny',
      // подпись иконки в карточке ученика (решение 2026-12-22) — то же слово
      'card.progressShort'];
    const flat = (o: unknown, p = ''): [string, unknown][] =>
      o && typeof o === 'object' && !Array.isArray(o)
        ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, p ? `${p}.${k}` : k))
        : [[Array.isArray(o) ? `${p}[${o.length}]` : p, o]];
    const ky = Object.fromEntries(flat(DICTS.ky).map(([k, v]) => [k, JSON.stringify(v)]));
    const same = flat(DICTS.ru).filter(([k, v]) => typeof v !== 'function' && ky[k] === JSON.stringify(v)).map(([k]) => k);
    expect(same.filter((k) => !SAME.includes(k))).toEqual([]);
  });
  it('вкладки ученика на кыргызском — «Окуу, Жаттоо, Прогресс, Каталар, Мен»', () => {
    const t = DICTS.ky.tabs;
    expect([t.reading, t.hifz, t.progress, t.errors, t.more]).toEqual(['Окуу', 'Жаттоо', 'Прогресс', 'Каталар', 'Мен']);
  });
  it('без упоминаний CrossFit (AC-47)', () => {
    for (const d of [DICTS.ru, DICTS.ky]) expect(values(d).join(' ')).not.toMatch(/TopTeam|WOD|\bXP\b|лидерборд|зал\b/);
  });
  it('язык до входа — по браузеру', () => {
    expect(detectLang({ language: 'ky-KG' })).toBe('ky');
    expect(detectLang({ language: 'ru-RU', languages: ['ru-RU', 'ky'] })).toBe('ky');
    expect(detectLang({ language: 'en-US' })).toBe('ru');
  });
  it('fmt подставляет значения и оставляет неизвестные', () => {
    expect(fmt('Убрать {name} из группы?', { name: 'Айбек' })).toBe('Убрать Айбек из группы?');
    expect(fmt('{a} {b}', { a: 1 })).toBe('1 {b}');
  });
});
