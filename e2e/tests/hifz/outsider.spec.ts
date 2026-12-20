// Kazyk · Хифз — посторонний (вошёл, но не в группе) и аноним. Спека specs/hifz.md.
import { test, expect, loginAs, rpc, expectRpcError, expectNoHScroll, PEOPLE } from '../../fixtures/app';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GROUP } from '../../stand/people';
import { PAGE_A } from '../../stand/seed';
import { E2E, ROOT } from '../../stand/env';
import { colorsOf, lum, whiteOrLight } from '../../fixtures/colors';

const ROLE = 'outsider' as const;

test.describe(`hifz · ${ROLE}`, () => {
  test('AC-1: без входа — экран входа «Kazyk · Хифз» с подписью и двумя кнопками входа', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Kazyk · Хифз' })).toBeVisible();
    await expect(page.getByText('Трекер чтения и заучивания Корана')).toBeVisible();
    await expect(page.getByRole('link', { name: /Открыть в Telegram/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Войти в этом браузере' })).toBeVisible();
    await expect(page.getByText(/TopTeam|WOD|лидерборд/i)).toHaveCount(0);
    await expectNoHScroll(page);
  });

  test('AC-35: без входа /mushaf и другие экраны уводят на /login', async ({ page }) => {
    for (const path of ['/mushaf', '/week', '/students', '/hifz', '/errors']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login$/);
    }
  });

  test('AC-2: не владелец без группы — онбординг с языком и кодом, без «Создать группу»; create_group → forbidden', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole('button', { name: 'Русский' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Кыргызча' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Код группы' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Вступить' })).toBeVisible();
    await expect(page.getByText('Код группы выдаёт устаз')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Создать группу' })).toHaveCount(0);
    await expect(page.getByText('Название группы')).toHaveCount(0);
    await expectNoHScroll(page);
    await expectRpcError(backend, ROLE, 'create_group', { p_name: 'Моя группа' }, 'forbidden');
  });

  test('AC-4: неверный код — «Код не найден. Проверьте код у устаза.», членства нет', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/onboarding');
    await page.getByRole('textbox', { name: 'Код группы' }).fill('ZZZZZZ');
    await page.getByRole('button', { name: 'Вступить' }).click();
    await expect(page.getByText('Код не найден. Проверьте код у устаза.')).toBeVisible();
    const rows = await backend.sql(`select 1 from gym_members where user_id = $1`, [PEOPLE[ROLE].id]);
    expect(rows).toHaveLength(0);
  });

  test('AC-4: по ссылке /join/<КОД> после входа становится учеником и попадает на «Чтение»', async ({ page, backend, seed }) => {
    await loginAs(page, ROLE, `/join/${GROUP.code}`);
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    // group-page: у группы уже есть страница — новый ученик сразу на ней, с кнопкой +1
    await expect(page.getByRole('button', { name: /^Прочитал страницу: \+1/ })).toBeVisible();
    // «Чтение» открывает текущую часть: до урока в Чт — A (64), после — B (65)
    await expect(page.getByText(`Стр. ${seed.part === 'A' ? PAGE_A : PAGE_A + 1}`).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Чтение' })).toBeVisible();
    const [m] = await backend.sql<{ role: string }>(`select role from gym_members where user_id = $1`, [PEOPLE[ROLE].id]);
    expect(m.role).toBe('student');
  });

  test('AC-4: код, введённый вручную (в любом регистре), — вступление учеником', async ({ page, backend }) => {
    await loginAs(page, ROLE, '/onboarding');
    await page.getByRole('textbox', { name: 'Код группы' }).fill(GROUP.code.toLowerCase());
    await page.getByRole('button', { name: 'Вступить' }).click();
    await expect(page.getByRole('link', { name: 'Заучивание' })).toBeVisible();
    const [m] = await backend.sql<{ role: string }>(`select role from gym_members where user_id = $1`, [PEOPLE[ROLE].id]);
    expect(m.role).toBe('student');
  });

  test('AC-44: посторонний не видит ничего из группы — любой адрес ведёт на онбординг', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    for (const path of ['/students', '/group', '/mushaf', '/week', '/hifz', '/errors', `/students/${PEOPLE.student.id}`]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/onboarding$/);
    }
    await expect(page.getByText(GROUP.name)).toHaveCount(0);
    await expect(page.getByText(PEOPLE.student.name)).toHaveCount(0);
  });

  test('AC-44: RPC данных группы постороннему — forbidden, таблицы — пусто', async ({ backend, seed }) => {
    const st = PEOPLE.student.id;
    const forbidden: [string, Record<string, unknown>][] = [
      ['student_week', { p_user: st }],
      ['student_stats', { p_user: st }],
      ['group_students', { p_gym: seed.g1 }],
      ['student_goals', { p_user: st }],
      ['assign_page', { p_gym: seed.g1, p_user: st, p_page: 10 }],
      ['set_group_page', { p_gym: seed.g1, p_page: 10 }],
      ['group_page', { p_gym: seed.g1 }],
      ['clear_student_page', { p_gym: seed.g1, p_user: st }],
      ['set_student_reps', { p_gym: seed.g1, p_user: st, p_reps: 10 }],
      ['set_part_verdict', { p_gym: seed.g1, p_user: st, p_week: seed.week, p_part: 'A', p_passed: true, p_comment: null }],
      ['update_group_settings', { p_gym: seed.g1, p_lesson_sun: '18:00', p_lesson_thu: '21:00', p_morning_at: '08:00', p_reps: 30 }],
      ['set_member_role', { p_gym: seed.g1, p_user: st, p_role: 'ustaz' }],
      ['remove_member', { p_gym: seed.g1, p_user: st }],
      ['mark_word', { p_user: st, p_word_key: '3:109:4', p_page: 64, p_word: 'x', p_note: '' }],
      ['set_mark_fixed', { p_mark: seed.markUstaz, p_fixed: true }],
      ['delete_mark', { p_mark: seed.markOwn }],
      ['sync_reps', { p_ops: [] }],
      ['import_legacy', { p_data: { events: [], marks: {} } }],
    ];
    for (const [fn, args] of forbidden) await expectRpcError(backend, ROLE, fn, args, 'forbidden');
    const who = { uid: PEOPLE[ROLE].id };
    for (const t of ['readings', 'word_marks', 'week_pages', 'group_week_pages', 'hifz_goals', 'gym_members', 'student_settings']) {
      expect(await backend.select(who, t, new URLSearchParams()), t).toEqual([]);
    }
    // Группу без кода не найти
    expect(await backend.select(who, 'gyms', new URLSearchParams())).toEqual([]);
  });

  test('AC-60: фрагменты ученика постороннему — forbidden', async ({ backend, seed }) => {
    for (const [fn, args] of [
      ['goal_detail', { p_id: seed.goalOwn }],
      ['save_goal', { p_id: null, p_user: PEOPLE.student.id, p_surah: 67, p_from: 1, p_to: 5, p_due: null, p_reps: null }],
      ['set_goal_ready', { p_id: seed.goalOwn, p_ready: true }],
      ['set_goal_verdict', { p_id: seed.goalOwn, p_passed: true }],
      ['set_goal_note', { p_id: seed.goalOwn, p_note: 'x' }],
      ['delete_goal', { p_id: seed.goalOwn }],
    ] as const)
      await expectRpcError(backend, ROLE, fn, args as Record<string, unknown>, 'forbidden');
  });

  test('AC-44: аноним — отказ без данных (not_authenticated / нет прав)', async ({ backend, seed }) => {
    for (const [fn, args] of [
      ['student_week', { p_user: PEOPLE.student.id }],
      ['group_students', { p_gym: seed.g1 }],
      ['group_page', { p_gym: seed.g1 }],
      ['set_group_page', { p_gym: seed.g1, p_page: 10 }],
      ['clear_student_page', { p_gym: seed.g1, p_user: PEOPLE.student.id }],
      ['goal_detail', { p_id: seed.goalOwn }],
      ['join_group', { p_code: GROUP.code }],
    ] as const) {
      const r = await rpc(backend, null, fn, args as Record<string, unknown>);
      expect(r.data, fn).toBeNull();
      expect(r.error, fn).toMatch(/not_authenticated|permission denied/);
    }
    for (const t of ['readings', 'word_marks', 'gyms', 'profiles', 'group_week_pages']) {
      const r = await backend.select({ uid: null }, t, new URLSearchParams()).catch((e) => e.body?.message ?? String(e));
      expect(Array.isArray(r) ? r : [], t).toEqual([]);
    }
  });

  test('AC-47: старые адреса TopTeam уводят на главный экран роли (постороннему — онбординг)', async ({ page }) => {
    await loginAs(page, ROLE, '/');
    for (const path of ['/feed', '/leaderboard', '/profile', '/athlete/1', '/stats', '/wod/new']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/onboarding$/);
    }
  });
});

test.describe(`hifz · ${ROLE} · «Ночь»`, () => {
  test.use({ theme: 'night' });
  test('AC-63: вход и онбординг в «Ночи» — тёмный фон, без белого текста и светлых фонов', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Войти в этом браузере' })).toBeVisible();
    expect(lum((await colorsOf(page, 'body')).bg)).toBeLessThanOrEqual(0.12);
    expect(await whiteOrLight(page, { lightBg: true }), '/login').toEqual([]);
    await loginAs(page, ROLE, '/onboarding');
    await expect(page.getByRole('button', { name: 'Вступить' })).toBeVisible();
    expect(await whiteOrLight(page, { lightBg: true }), '/onboarding').toEqual([]);
  });
});

// Сборка и репозиторий — то, что видит любой, даже без входа (AC-35, AC-47, AC-48)
test.describe('hifz · сборка', () => {
  const dist = path.join(E2E, '.web-dist');
  const files = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : [path.join(dir, d.name)]));

  test('AC-35: SHA-256 мусхафа в сборке совпадает с reference/hifz/mushaf-data.js', async () => {
    const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    expect(sha(path.join(dist, 'mushaf/mushaf-data.js'))).toBe(sha(path.join(ROOT, 'reference/hifz/mushaf-data.js')));
  });

  test('AC-47: в собранном фронтенде нет «WOD», «лидерборд», «XP», «TopTeam» (кроме имени бота)', async () => {
    const hits: string[] = [];
    for (const f of files(dist).filter((x) => /\.(js|html|css|webmanifest)$/.test(x) && !x.includes('/mushaf/'))) {
      const t = fs.readFileSync(f, 'utf8').replaceAll('TopTeam07Bot', '');
      for (const re of [/WOD/, /лидерборд/i, /\bXP\b/, /TopTeam/]) if (re.test(t)) hits.push(`${path.relative(dist, f)}: ${re}`);
    }
    expect(hits).toEqual([]);
  });

  test('AC-46: после всех миграций в базе нет таблиц и функций CrossFit', async ({ backend }) => {
    const tables = ['results', 'wods', 'feed_items', 'nominations', 'xp_events', 'user_stats', 'badges', 'personal_records', 'wod_leaderboard'];
    const left = await backend.sql<{ t: string }>(`select t from unnest($1::text[]) t where to_regclass('public.' || t) is not null`, [tables]);
    expect(left).toEqual([]);
    const fns = await backend.sql<{ proname: string }>(
      `select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where nspname = 'public' and proname = any($1::text[])`,
      [['log_result', 'create_wod', 'daily_podium', 'award_nominations', 'toggle_fire', 'join_gym', 'create_gym']],
    );
    expect(fns).toEqual([]);
  });

  test('AC-48: в репозитории нет publish-day.mjs и агента coach-assistant', async () => {
    expect(fs.existsSync(path.join(ROOT, 'supabase/scripts/publish-day.mjs'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, '.claude/agents/coach-assistant.md'))).toBe(false);
  });
});
