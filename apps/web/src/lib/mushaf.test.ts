/// <reference types="node" />
// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findWord, juzOf, MUSHAF_SHA256, pagesOfRange, pageSurahs, pageTitle, surahOfPage, wrapPage, type Mushaf } from './mushaf';

const pub = fileURLToPath(new URL('../../public/mushaf/mushaf-data.js', import.meta.url));
const ref = fileURLToPath(new URL('../../../../reference/hifz/mushaf-data.js', import.meta.url));
const win: { MUSHAF?: Mushaf } = {};
new Function('window', fs.readFileSync(pub, 'utf8'))(win);
const M = win.MUSHAF!;
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

describe('целостность мусхафа (AC-35)', () => {
  it('SHA-256 public/mushaf = reference/hifz = MUSHAF_SHA256', () => {
    expect(sha(pub)).toBe(MUSHAF_SHA256);
    expect(sha(ref)).toBe(MUSHAF_SHA256);
  });
  it('шрифт листа — побайтная копия reference', () => {
    const a = fileURLToPath(new URL('../../public/fonts/UthmanicHafs.woff2', import.meta.url));
    const b = fileURLToPath(new URL('../../../../reference/hifz/fonts/UthmanicHafs.woff2', import.meta.url));
    expect(sha(a)).toBe(sha(b));
  });
});

describe('помощники мусхафа', () => {
  it('604 страницы, 114 сур', () => {
    expect(M.pages.length).toBe(605);
    expect(M.surahs).toHaveLength(114);
  });
  it('wrapPage: после 604 — 1, перед 1 — 604', () => {
    expect(wrapPage(605)).toBe(1);
    expect(wrapPage(0)).toBe(604);
    expect(wrapPage(606)).toBe(2);
    expect(wrapPage(64)).toBe(64);
  });
  it('juzOf', () => {
    expect(juzOf(1)).toBe(1);
    expect(juzOf(21)).toBe(1);
    expect(juzOf(22)).toBe(2);
    expect(juzOf(604)).toBe(30);
  });
  it('surahOfPage, pageSurahs, pageTitle', () => {
    expect(surahOfPage(M, 1)).toBe(1);
    expect(surahOfPage(M, 562)).toBe(67);
    expect(pageSurahs(M, 1)).toEqual([1]);
    expect(pageTitle(M, 562)).toContain('Аль-Мульк');
    expect(pageSurahs(M, 604)).toEqual([112, 113, 114]);
  });
  it('findWord: первое слово Фатихи', () => expect(findWord(M, '1:1:1', 1)).toBe('بِسۡمِ'));
  it('pagesOfRange: Аль-Мульк 10–20 и фрагмент на одном листе', () => {
    expect(pagesOfRange(M, 67, 10, 20)).toEqual([562, 563]); // 562: 1–12, 563: 13–26
    expect(pagesOfRange(M, 67, 27, 30)).toEqual([564]);
    expect(pagesOfRange(M, 67, 1, 5)).toEqual([562]);
    expect(pagesOfRange(M, 1, 1, 7)).toEqual([1]);
  });
});
