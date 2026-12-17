// Проверка собранного фронтенда (npm postbuild), AC-47: в сборке нет следов CrossFit-версии.
// Исключение — имя бота TopTeam07Bot: бот пока прежний (решение 1 спеки, ответ человека на вопрос 1 плана).
// AC-35: mushaf-data.js в сборке побайтно совпадает с эталоном (SHA-256 из src/lib/mushaf-sha.ts).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = process.argv[2] ?? fileURLToPath(new URL('../dist', import.meta.url));
const FORBIDDEN = [
  { name: 'WOD', re: /WOD/ },
  { name: 'лидерборд', re: /лидерборд/i },
  { name: 'XP', re: /\bXP\b/ },
  { name: 'TopTeam', re: /TopTeam(?!07Bot)/ },
];

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(js|html|css|webmanifest)$/.test(e.name)) yield p;
  }
}

if (!fs.existsSync(dist)) {
  console.error(`check-dist: нет папки ${dist} — сначала vite build`);
  process.exit(1);
}
let bad = 0;
const shaSrc = fs.readFileSync(fileURLToPath(new URL('../src/lib/mushaf-sha.ts', import.meta.url)), 'utf8');
const expected = /'([0-9a-f]{64})'/.exec(shaSrc)?.[1];
const mushafFile = path.join(dist, 'mushaf', 'mushaf-data.js');
if (!expected || !fs.existsSync(mushafFile)) {
  console.error('check-dist: нет mushaf/mushaf-data.js в сборке или константы MUSHAF_SHA256 (AC-35)');
  process.exit(1);
}
const actual = crypto.createHash('sha256').update(fs.readFileSync(mushafFile)).digest('hex');
if (actual !== expected) {
  console.error(`check-dist: SHA-256 мусхафа ${actual} ≠ ${expected} (AC-35)`);
  process.exit(1);
}
let files = 0;
for (const file of walk(dist)) {
  files++;
  const text = fs.readFileSync(file, 'utf8');
  for (const { name, re } of FORBIDDEN) {
    const m = re.exec(text);
    if (m) {
      bad++;
      const at = Math.max(0, m.index - 40);
      console.error(`check-dist: «${name}» в ${path.relative(dist, file)}: …${text.slice(at, m.index + 40).replace(/\s+/g, ' ')}…`);
    }
  }
}
if (bad) {
  console.error(`check-dist: найдено запрещённых строк — ${bad} (AC-47)`);
  process.exit(1);
}
console.log(`check-dist: ${files} файлов, запрещённых строк нет (AC-47); SHA-256 мусхафа совпадает (AC-35)`);
