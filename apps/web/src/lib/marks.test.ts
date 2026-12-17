import { describe, expect, it } from 'vitest';
import { filterMarks, keyParts, markRights, marksMap, openCount, sortMarks, type Mark } from './marks';

const mk = (word_key: string, page: number, fixed = false, author: Mark['author'] = 'student'): Mark => ({
  id: word_key, user_id: 'u', word_key, page, word: 'w', note: '', author, goal_id: null, fixed, updated_at: '',
});

describe('marks', () => {
  it('openCount считает только открытые', () => {
    expect(openCount([mk('1:1:1', 1), mk('1:2:1', 1, true), mk('2:3:1', 2)])).toBe(2);
    expect(openCount(undefined)).toBe(0);
  });
  it('sortMarks: по странице, затем по ключу численно', () => {
    const r = sortMarks([mk('2:10:1', 3), mk('2:9:3', 3), mk('1:7:1', 1), mk('2:9:12', 3), mk('2:9:2', 3)]);
    expect(r.map((m) => m.word_key)).toEqual(['1:7:1', '2:9:2', '2:9:3', '2:9:12', '2:10:1']);
  });
  it('sortMarks не меняет исходный массив', () => {
    const a = [mk('1:2:1', 2), mk('1:1:1', 1)];
    sortMarks(a);
    expect(a[0].word_key).toBe('1:2:1');
  });
  it('filterMarks: «К уроку» и «Исправлено»', () => {
    const a = [mk('1:1:1', 1), mk('1:2:1', 1, true)];
    expect(filterMarks(a, 'open').map((m) => m.word_key)).toEqual(['1:1:1']);
    expect(filterMarks(a, 'fixed').map((m) => m.word_key)).toEqual(['1:2:1']);
  });
  it('marksMap: ok = fixed', () => {
    expect(marksMap([mk('1:1:1', 1), mk('1:2:1', 1, true)])).toEqual({ '1:1:1': { ok: false }, '1:2:1': { ok: true } });
  });
  it('keyParts', () => expect(keyParts('67:5:2')).toEqual([67, 5, 2]));
  it('markRights: ученик и замечание устаза — только «Исправлено» (AC-32)', () => {
    expect(markRights(mk('1:1:1', 1, false, 'ustaz'), false)).toEqual({ edit: false, del: false, fix: true });
    expect(markRights(mk('1:1:1', 1), false)).toEqual({ edit: true, del: true, fix: true });
    expect(markRights(undefined, false)).toEqual({ edit: true, del: false, fix: false });
  });
  it('markRights: staff правит и удаляет любые (AC-18)', () => {
    expect(markRights(mk('1:1:1', 1, false, 'student'), true)).toEqual({ edit: true, del: true, fix: true });
    expect(markRights(mk('1:1:1', 1, true, 'ustaz'), true)).toEqual({ edit: true, del: true, fix: true });
  });
});
