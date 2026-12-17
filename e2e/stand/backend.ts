// Бэкенд стенда: настоящая схема Kazyk · Хифз (все миграции supabase/migrations) на PGlite в процессе теста
// и маленькая подмена Supabase (PostgREST + auth) поверх неё. Фронтенд ходит на API_URL, Playwright перехватывает
// запросы (context.route) и выполняет их здесь от имени пользователя из JWT — с RLS и проверками в RPC.
// Так «forbidden» в тестах — это ответ настоящих RPC, а не нарисованный мок. Docker и прод не нужны.
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { Route } from '@playwright/test';
import { API_URL, MIGRATIONS, SNAPSHOT, fakeJwt } from './env';

// Заглушки Supabase — как в supabase/tests/db.test.mjs: роли, схема auth, auth.uid(), права по умолчанию
const STUBS = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

/** Чистая база со всеми миграциями (для снимка в global-setup). */
export async function migratedDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(STUBS);
  for (const f of fs.readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql')).sort()) {
    try {
      await db.exec(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
    } catch (e) {
      throw new Error(`Миграция ${f}: ${(e as Error).message}`);
    }
  }
  return db;
}

export type Caller = { uid: string | null }; // null — аноним

type ErrBody = { code?: string; message: string; details?: string | null; hint?: string | null };
export class RpcError extends Error {
  status: number;
  body: ErrBody;
  constructor(status: number, body: ErrBody) {
    super(body.message);
    this.status = status;
    this.body = body;
  }
}

type FnInfo = { args: Map<string, string>; retset: boolean; void: boolean };

export class Backend {
  /** Все вызовы RPC (для проверок «один вызов, без дублей»). */
  calls: { fn: string; uid: string | null; args: unknown }[] = [];
  /** «Нет сети»: запросы к API падают, как без интернета. */
  offline = false;
  private chain: Promise<unknown> = Promise.resolve();
  private fnCache = new Map<string, FnInfo[]>();

  db: PGlite;
  constructor(db: PGlite) {
    this.db = db;
  }

  /** Новая база из снимка (миграции + сид стенда): каждый тест начинает с одинаковых данных. */
  static async fromSnapshot(): Promise<Backend> {
    const blob = new Blob([fs.readFileSync(SNAPSHOT)]);
    const db = new PGlite({ loadDataDir: blob });
    await db.waitReady;
    return new Backend(db);
  }

  /** Запросы выполняются по одному: у PGlite одно соединение, а роль и sub ставятся на транзакцию. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** SQL от имени пользователя (как PostgREST: роль authenticated/anon и sub из JWT). */
  as<T = Record<string, unknown>>(c: Caller, sql: string, params: unknown[] = []) {
    return this.serial(async () => {
      await this.db.exec('begin');
      try {
        await this.db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [c.uid ?? '']);
        await this.db.exec(`set local role ${c.uid ? 'authenticated' : 'anon'}`);
        const r = await this.db.query<T>(sql, params);
        await this.db.exec('commit');
        return r.rows;
      } catch (e) {
        await this.db.exec('rollback');
        throw e;
      }
    });
  }

  /** SQL суперпользователем — только для сида и проверок в тестах, не для запросов приложения. */
  sql<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return this.serial(async () => (await this.db.query<T>(sql, params)).rows);
  }

  private async fnInfo(name: string): Promise<FnInfo[]> {
    if (!this.fnCache.has(name)) {
      const rows = await this.sql<{ names: string[] | null; types: string[]; retset: boolean; rettype: string }>(
        `select p.proargnames names,
                array(select format_type(t, null) from unnest(p.proargtypes) t) types,
                p.proretset retset, format_type(p.prorettype, null) rettype
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = $1`,
        [name],
      );
      this.fnCache.set(
        name,
        rows.map((r) => ({
          args: new Map((r.types ?? []).map((t, i) => [r.names?.[i] ?? `$${i + 1}`, t])),
          retset: r.retset,
          void: r.rettype === 'void',
        })),
      );
    }
    return this.fnCache.get(name)!;
  }

  /** Вызов RPC как POST /rest/v1/rpc/<fn>: ответ — как у PostgREST (объект, массив, скаляр или null). */
  async rpc(c: Caller, fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
    this.calls.push({ fn, uid: c.uid, args });
    if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new RpcError(404, { code: 'PGRST202', message: `no function ${fn}` });
    const keys = Object.keys(args);
    const info = (await this.fnInfo(fn)).find((f) => keys.every((k) => f.args.has(k)));
    if (!info) throw new RpcError(404, { code: 'PGRST202', message: `Could not find the function public.${fn}` });
    const params: unknown[] = [];
    const named = keys.map((k) => {
      const type = info.args.get(k)!;
      const v = args[k];
      if (v === null || v === undefined) params.push(null);
      else if (type.endsWith('[]')) params.push(JSON.stringify(v));
      else if (type === 'json' || type === 'jsonb') params.push(JSON.stringify(v));
      else params.push(typeof v === 'object' ? JSON.stringify(v) : v); // PGlite сериализует по типу параметра
      const ph = `$${params.length}`;
      const expr = type.endsWith('[]')
        ? `(select array_agg(x) from jsonb_array_elements_text(${ph}::jsonb) x)::${type}`
        : `${ph}::${type}`;
      return `${k} => ${expr}`;
    });
    const call = `public.${fn}(${named.join(', ')})`;
    try {
      if (info.retset) return (await this.as<{ v: unknown }>(c, `select coalesce(json_agg(t), '[]'::json) v from ${call} t`, params))[0].v;
      if (info.void) {
        await this.as(c, `select ${call}`, params);
        return null;
      }
      return (await this.as<{ v: unknown }>(c, `select to_json(${call}) v`, params))[0].v;
    } catch (e) {
      throw pgError(e, c);
    }
  }

  // ----- маленький PostgREST для таблиц: select (с одним уровнем вложенных связей), eq/is/in, order, limit; PATCH; POST -----

  private async fk(table: string, rel: string): Promise<{ col: string; fcol: string }> {
    const r = await this.sql<{ col: string; fcol: string }>(
      `select a.attname col, fa.attname fcol from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
         join pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = c.confkey[1]
        where c.contype = 'f' and c.conrelid = ('public.' || $1)::regclass and c.confrelid = ('public.' || $2)::regclass
        limit 1`,
      [table, rel],
    );
    if (!r[0]) throw new RpcError(400, { code: 'PGRST200', message: `no relationship ${table} → ${rel}` });
    return r[0];
  }

  private async selectList(table: string, sel: string): Promise<string> {
    const parts: string[] = [];
    let depth = 0;
    let cur = '';
    for (const ch of sel) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        parts.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    const out: string[] = [];
    for (const raw of parts) {
      const [alias, item] = raw.includes(':') && !raw.includes('(') ? raw.split(':') : [null, raw];
      const m = /^([a-z_][a-z0-9_]*)(?:!\w+)?\((.*)\)$/.exec(item);
      if (m) {
        const { col, fcol } = await this.fk(table, m[1]);
        const inner = m[2].trim() === '*' ? 'r.*' : m[2].split(',').map((x) => `r.${ident(x.trim())}`).join(', ');
        out.push(`(select to_json(x) from (select ${inner} from public.${ident(m[1])} r where r.${ident(fcol)} = t0.${ident(col)}) x) as ${ident(alias ?? m[1])}`);
      } else if (item === '*') out.push('t0.*');
      else out.push(`t0.${ident(item)}${alias ? ` as ${ident(alias)}` : ''}`);
    }
    return out.join(', ');
  }

  private where(q: URLSearchParams, params: unknown[]): string {
    const conds: string[] = [];
    for (const [k, v] of q) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
      const [op, ...rest] = v.split('.');
      const val = rest.join('.');
      const col = `t0.${ident(k)}`;
      const ops: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
      if (ops[op]) {
        params.push(val);
        conds.push(`${col}::text ${ops[op]} $${params.length}`);
      } else if (op === 'is') conds.push(`${col} is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`);
      else if (op === 'in') {
        params.push(val.replace(/^\(|\)$/g, '').split(','));
        conds.push(`${col}::text = any($${params.length}::text[])`);
      } else throw new RpcError(400, { code: 'PGRST100', message: `unsupported filter ${k}=${v}` });
    }
    return conds.length ? ` where ${conds.join(' and ')}` : '';
  }

  async select(c: Caller, table: string, q: URLSearchParams): Promise<unknown[]> {
    const params: unknown[] = [];
    let sql = `select ${await this.selectList(table, q.get('select') ?? '*')} from public.${ident(table)} t0${this.where(q, params)}`;
    const order = q.get('order');
    if (order)
      sql += ' order by ' + order.split(',').map((o) => {
        const [col, ...mods] = o.split('.');
        return `t0.${ident(col)} ${mods.includes('desc') ? 'desc' : 'asc'}${mods.includes('nullsfirst') ? ' nulls first' : mods.includes('nullslast') ? ' nulls last' : ''}`;
      }).join(', ');
    if (q.get('limit')) sql += ` limit ${Number(q.get('limit'))}`;
    try {
      return (await this.as<{ v: unknown[] }>(c, `select coalesce(json_agg(s), '[]'::json) v from (${sql}) s`, params))[0].v;
    } catch (e) {
      throw pgError(e, c);
    }
  }

  async update(c: Caller, table: string, q: URLSearchParams, body: Record<string, unknown>): Promise<unknown[]> {
    const params: unknown[] = [];
    const sets = Object.entries(body).map(([k, v]) => {
      params.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
      return `${ident(k)} = $${params.length}`;
    });
    const sql = `with u as (update public.${ident(table)} t0 set ${sets.join(', ')}${this.where(q, params)} returning t0.*) select coalesce(json_agg(u), '[]'::json) v from u`;
    try {
      return (await this.as<{ v: unknown[] }>(c, sql, params))[0].v;
    } catch (e) {
      throw pgError(e, c);
    }
  }

  async insert(c: Caller, table: string, body: Record<string, unknown> | Record<string, unknown>[]): Promise<unknown[]> {
    const rows = Array.isArray(body) ? body : [body];
    const out: unknown[] = [];
    for (const row of rows) {
      const keys = Object.keys(row);
      const params = keys.map((k) => (row[k] !== null && typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k]));
      const sql = `with i as (insert into public.${ident(table)} (${keys.map(ident).join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')}) returning *) select coalesce(json_agg(i), '[]'::json) v from i`;
      try {
        out.push(...(await this.as<{ v: unknown[] }>(c, sql, params))[0].v);
      } catch (e) {
        throw pgError(e, c);
      }
    }
    return out;
  }

  // ----- HTTP: обработчик для context.route(`${API_URL}/**`) -----

  async handle(route: Route) {
    const req = route.request();
    if (this.offline) return route.abort('internetdisconnected');
    const url = new URL(req.url());
    const headers = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
    const json = (status: number, body: unknown) => route.fulfill({ status, headers, body: body === undefined ? '' : JSON.stringify(body) });
    if (req.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const caller = callerOf(req.headers()['authorization']);
    const p = url.pathname;
    try {
      if (p.startsWith('/auth/v1/')) {
        if (p === '/auth/v1/user' && caller.uid) return json(200, userOf(caller.uid));
        if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers });
        return json(400, { error: 'unsupported_on_stand', error_description: `${p} не поддерживается стендом` });
      }
      if (p.startsWith('/functions/v1/')) return json(404, { error: 'edge functions не поднимаются на стенде' });
      const body = req.postData() ? JSON.parse(req.postData()!) : {};
      const rpcM = /^\/rest\/v1\/rpc\/([\w]+)$/.exec(p);
      if (rpcM) {
        const data = await this.rpc(caller, rpcM[1], body);
        return data === null ? route.fulfill({ status: 204, headers }) : json(200, data);
      }
      const tblM = /^\/rest\/v1\/([\w]+)$/.exec(p);
      if (tblM) {
        const minimal = (req.headers()['prefer'] ?? '').includes('return=minimal') || !(req.headers()['prefer'] ?? '').includes('return=');
        let rows: unknown[];
        if (req.method() === 'GET' || req.method() === 'HEAD') rows = await this.select(caller, tblM[1], url.searchParams);
        else if (req.method() === 'PATCH') rows = await this.update(caller, tblM[1], url.searchParams, body);
        else if (req.method() === 'POST') rows = await this.insert(caller, tblM[1], body);
        else return json(405, { message: 'method not allowed' });
        if (req.method() !== 'GET' && minimal) return route.fulfill({ status: 204, headers });
        if ((req.headers()['accept'] ?? '').includes('vnd.pgrst.object')) {
          if (rows.length !== 1)
            return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows`, hint: null });
          return json(200, rows[0]);
        }
        return json(200, rows);
      }
      return json(404, { message: `стенд: неизвестный адрес ${p}` });
    } catch (e) {
      if (e instanceof RpcError) return json(e.status, e.body);
      return json(500, { message: String((e as Error).message ?? e) });
    }
  }
}

const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new RpcError(400, { code: 'PGRST100', message: `bad identifier ${s}` });
  return `"${s}"`;
};

function pgError(e: unknown, c: Caller): RpcError {
  if (e instanceof RpcError) return e;
  const err = e as { code?: string; message: string; detail?: string; hint?: string };
  // Как PostgREST: нет прав — 401 анониму / 403 вошедшему; raise exception — 400
  const status = err.code === '42501' ? (c.uid ? 403 : 401) : err.code === 'P0001' ? 400 : 400;
  return new RpcError(status, { code: err.code, message: err.message, details: err.detail ?? null, hint: err.hint ?? null });
}

function callerOf(auth: string | undefined): Caller {
  const token = auth?.replace(/^Bearer\s+/i, '');
  if (!token) return { uid: null };
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    return { uid: payload.role === 'authenticated' && payload.sub ? String(payload.sub) : null };
  } catch {
    return { uid: null };
  }
}

export const emailOf = (tg: number) => `tg_${tg}@users.topteam.local`;

export function userOf(uid: string, tg = 0) {
  return {
    id: uid,
    aud: 'authenticated',
    role: 'authenticated',
    email: emailOf(tg),
    app_metadata: { provider: 'email' },
    user_metadata: {},
    created_at: '2026-12-01T00:00:00Z',
  };
}

/** Сессия Supabase для localStorage (вход без Telegram): токен с sub пользователя. */
export function sessionOf(uid: string, tg: number) {
  const exp = 4102444800; // 2100 год — supabase-js не пытается обновить токен
  return {
    access_token: fakeJwt({ sub: uid, role: 'authenticated', aud: 'authenticated', email: emailOf(tg) }),
    token_type: 'bearer',
    expires_in: exp - Math.floor(Date.now() / 1000),
    expires_at: exp,
    refresh_token: `stand-${uid}`,
    user: userOf(uid, tg),
  };
}

export { API_URL };
