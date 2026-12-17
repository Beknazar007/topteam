// Разовый генератор справочника сур для миграции 20261217000014_hifz_reading.sql (план specs/hifz.plan.md, этап 1).
// Источник — reference/hifz/mushaf-data.js: surahs[i] = [name_ar, name_ru, start_page, ayahs].
// Печатает SQL-литерал `insert into public.surahs …` в stdout; результат вставляется в миграцию вручную.
// Боевую БД не трогает. Запуск: node supabase/scripts/gen-surahs.mjs > surahs.sql
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = process.argv[2] ?? fileURLToPath(new URL('../../reference/hifz/mushaf-data.js', import.meta.url));
const win = {};
new Function('window', fs.readFileSync(src, 'utf8'))(win);
const { surahs } = win.MUSHAF;
if (surahs.length !== 114) throw new Error(`ожидалось 114 сур, найдено ${surahs.length}`);

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const rows = surahs.map(([ar, ru, page, ayahs], i) => `  (${i + 1}, ${q(ar)}, ${q(ru)}, ${page}, ${ayahs})`);
console.log(`insert into public.surahs (n, name_ar, name_ru, start_page, ayahs) values\n${rows.join(',\n')};`);
