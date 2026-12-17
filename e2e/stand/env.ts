// Адреса стенда. Бэкенда по этому адресу нет: все запросы фронтенда к API_URL перехватывает Playwright
// (fixtures/app.ts) и выполняет на PGlite в процессе теста (stand/backend.ts). Прод не используется никогда.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const E2E = path.join(ROOT, 'e2e');
export const MIGRATIONS = path.join(ROOT, 'supabase/migrations');
export const SNAPSHOT = path.join(E2E, '.stand/db.tar.gz');
export const SEED_INFO = path.join(E2E, '.stand/seed.json');

export const API_URL = 'http://127.0.0.1:54321';
export const WEB_PORT = 5187;
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
// Ключ anon для фронтенда стенда: только строка-заглушка, проверку делает сам стенд (role из JWT)
export const ANON_KEY = fakeJwt({ role: 'anon', iss: 'e2e-stand' });
// supabase-js: sb-<первая часть hostname>-auth-token
export const STORAGE_KEY = 'sb-127-auth-token';

/** JWT без подписи: стенд читает из него только sub и role. */
export function fakeJwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: 4102444800, ...payload })}.e2e-stand`;
}

/** Защита: стенд работает только с localhost. */
export function assertLocal(url: string) {
  const h = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost'].includes(h)) throw new Error(`Стенд работает только с localhost, а не ${h}`);
}
