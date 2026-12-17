import { IMPORT_MAX_BYTES, parseBackup } from './import';

const file = {
  lang: 'ky', reps: 30, lh: 18, lm: 0, th: 21, tm: 0, anchorKey: '2026-03-01', anchorPage: 64,
  pw: { '2026-03-01': { a: 64, b: 65 } },
  events: [{ t: 1772366400000, g: 'A', w: '2026-03-01' }],
  marks: { '1:2:1': { p: 1, w: 'ٱلْحَمْدُ', note: '', ok: false, t: 1772366400000 } },
  sound: true, haptic: false, awake: true, onboarded: true, mpage: 64,
};

describe('parseBackup (AC-38)', () => {
  it('файл qt.v1: на сервер — только events, marks, pw; настройки устройства — отдельно', () => {
    const r = parseBackup(JSON.stringify(file));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.payload).sort()).toEqual(['events', 'marks', 'pw']);
    expect(r.payload.events).toHaveLength(1);
    expect(r.prefs).toEqual({ sound: true, haptic: false, awake: true });
  });
  it('без pw — пустой объект', () => {
    const r = parseBackup(JSON.stringify({ events: [], marks: {} }));
    expect(r.ok && r.payload.pw).toEqual({});
  });
  it.each([
    ['не JSON', 'hello'],
    ['пустой объект', '{}'],
    ['массив', '[]'],
    ['events — не массив', '{"events": 1, "marks": {}}'],
    ['marks — массив', '{"events": [], "marks": []}'],
    ['null', 'null'],
  ])('«Неверный файл»: %s', (_, text) => {
    expect(parseBackup(text)).toEqual({ ok: false, code: 'invalid_file' });
  });
  it('больше 5 МБ или 100 000 событий — «слишком большой»', () => {
    expect(parseBackup('{}', IMPORT_MAX_BYTES + 1)).toEqual({ ok: false, code: 'file_too_large' });
    const many = JSON.stringify({ events: Array.from({ length: 100_001 }, () => 0), marks: {} });
    expect(parseBackup(many, 1)).toEqual({ ok: false, code: 'file_too_large' });
  });
});
