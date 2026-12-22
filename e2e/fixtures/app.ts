// Помощники e2e Kazyk · Хифз. Импортировать test/expect отсюда, а не из @playwright/test:
// здесь поднимается бэкенд стенда (PGlite) и стоит предохранитель от прода и внешней сети.
import fs from 'node:fs';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { shiftDateScript } from '../stand/clock';
import { Backend, RpcError, sessionOf } from '../stand/backend';
import { API_URL, SEED_INFO, STORAGE_KEY } from '../stand/env';
import { PEOPLE, type Role } from '../stand/people';
import type { SeedInfo } from '../stand/seed';

export { PEOPLE, type Role };

type Opts = {
  /** Тема на устройстве (kz.theme); null — не выбрана. */
  theme: 'paper' | 'night' | 'system' | null;
  /** Сторис «Как пользоваться» уже показаны (kz.prefs.guideAuto) — иначе они откроются сами у ученика. */
  guideSeen: boolean;
};

export const test = base.extend<Opts & { backend: Backend; seed: SeedInfo }>({
  theme: [null, { option: true }],
  guideSeen: [true, { option: true }],
  // Идентификаторы сида (группы, неделя, фрагменты) — пишет global-setup
  seed: async ({}, use) => use(JSON.parse(fs.readFileSync(SEED_INFO, 'utf8'))),
  backend: async ({}, use) => {
    const b = await Backend.fromSnapshot();
    await b.db.exec(`set timezone = 'UTC'`);
    await use(b);
    await b.db.close();
  },
  context: async ({ context, backend, theme, guideSeen }, use) => {
    // Предохранитель: внешняя сеть (Telegram, шрифты) обрывается; запрос в прод — провал теста
    const prod: string[] = [];
    await context.route((u) => !/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(u.href), (route) => {
      const u = route.request().url();
      if (/supabase\.co|topteam-kl7\.pages\.dev|api\.telegram\.org/.test(u)) prod.push(u);
      return route.abort('blockedbyclient');
    });
    await context.route(`${API_URL}/**`, (route) => backend.handle(route));
    await context.addInitScript({ content: shiftDateScript }); // браузер живёт в том же «сейчас», что и БД стенда
    await context.addInitScript(
      ([th, gs]) => {
        if (sessionStorage.getItem('e2e.init')) return; // только при первом открытии: тест может менять настройки
        sessionStorage.setItem('e2e.init', '1');
        if (th) localStorage.setItem('kz.theme', th as string);
        if (gs && !localStorage.getItem('kz.prefs')) localStorage.setItem('kz.prefs', JSON.stringify({ guideAuto: true, readingChrome: true }));
      },
      [theme, guideSeen] as const,
    );
    await use(context);
    expect(prod, 'запросы в прод из теста').toEqual([]);
  },
});
export { expect };

/** Положить сессию человека стенда в localStorage (вход без Telegram) и открыть path. */
export async function loginAs(page: Page, role: Role, path = '/') {
  await setSession(page.context(), role);
  await page.goto(path);
}

export async function setSession(context: BrowserContext, role: Role) {
  const p = PEOPLE[role];
  await context.addInitScript(
    ([k, v]) => {
      if (!localStorage.getItem(k)) localStorage.setItem(k, v);
    },
    [STORAGE_KEY, JSON.stringify(sessionOf(p.id, p.tg))] as const,
  );
}

/** Сменить пользователя в той же вкладке (другой телефон не нужен: сессия — в localStorage) и открыть path. */
export async function switchUser(page: Page, role: Role, path = '/') {
  const p = PEOPLE[role];
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(sessionOf(p.id, p.tg))] as const);
  await page.goto('about:blank');
  await page.goto(path);
}

/** RPC от имени роли — как из приложения (через ту же подмену PostgREST). Ошибка — { error: code }. */
export async function rpc(backend: Backend, role: Role | null, fn: string, args: Record<string, unknown> = {}) {
  try {
    return { data: await backend.rpc({ uid: role ? PEOPLE[role].id : null }, fn, args), error: null as null | string, status: 200 };
  } catch (e) {
    if (e instanceof RpcError) return { data: null, error: e.body.message, status: e.status };
    throw e;
  }
}

/** Ожидать отказ RPC с кодом (forbidden, cannot_change_own_role …). */
export async function expectRpcError(backend: Backend, role: Role | null, fn: string, args: Record<string, unknown>, code: string | RegExp) {
  const r = await rpc(backend, role, fn, args);
  expect(r.error, `${fn} от ${role ?? 'анонима'}`).toMatch(code);
}

/** Нет горизонтального скролла (экран телефона, ~390px). */
export async function expectNoHScroll(page: Page) {
  const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, vw: window.innerWidth }));
  expect(Math.max(w.doc, w.body), `горизонтальный скролл при ширине ${w.vw}px`).toBeLessThanOrEqual(w.vw);
}

/** Нижняя навигация (вкладки) — по подписям. */
export function nav(page: Page) {
  return page.getByRole('navigation').last();
}
