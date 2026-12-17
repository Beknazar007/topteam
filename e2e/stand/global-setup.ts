// Перед прогоном: база стенда с нуля (все миграции + сид) → снимок .stand/db.tar.gz.
// Каждый тест поднимает свою копию из снимка (fixtures/app.ts), поэтому тесты не влияют друг на друга.
import fs from 'node:fs';
import path from 'node:path';
import { Backend, migratedDb } from './backend';
import { SEED_INFO, SNAPSHOT } from './env';
import { seed } from './seed';

export default async function globalSetup() {
  const t0 = Date.now();
  const db = await migratedDb();
  await db.exec(`set timezone = 'UTC'`); // как у Supabase: JSON-даты в UTC
  const info = await seed(new Backend(db));
  const dump = await db.dumpDataDir('gzip');
  fs.mkdirSync(path.dirname(SNAPSHOT), { recursive: true });
  fs.writeFileSync(SNAPSHOT, Buffer.from(await dump.arrayBuffer()));
  fs.writeFileSync(SEED_INFO, JSON.stringify(info, null, 2));
  await db.close();
  console.log(`Стенд: миграции и сид за ${((Date.now() - t0) / 1000).toFixed(1)} с, неделя ${info.week}, часть ${info.part}`);
}
