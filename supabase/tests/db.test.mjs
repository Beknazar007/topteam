// Тесты БД Kazyk · Хифз: все миграции + RPC/RLS на PGlite (без прода и Docker).
// Секции по этапам плана specs/hifz.plan.md: // ===== Этап N =====
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const dir = process.argv[2] ?? fileURLToPath(new URL("../migrations", import.meta.url));
const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();

// Заглушки Supabase: роли, схема auth, auth.uid(), права по умолчанию как в Supabase (anon получает доступ к новым объектам)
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
const freshDb = async () => { const d = new PGlite(); await d.exec(STUBS); return d; };
/** Применить миграции, имя которых проходит фильтр (например, «до N»). */
const applyMigrations = async (d, filter = () => true, log = false) => {
  for (const f of files.filter(filter)) {
    try { await d.exec(fs.readFileSync(path.join(dir, f), 'utf8')); if (log) console.log('OK  ', f); }
    catch (e) { if (log) { console.log('FAIL', f, '\n   ', e.message); process.exit(1); } throw e; }
  }
};

const db = await freshDb();
await applyMigrations(db, () => true, true);

// Счётчик падений отдельно от process.exitCode: PGlite (emscripten) при закрытии базы сбрасывает process.exitCode,
// и FAIL из блока с отдельной freshDb() терялся — итог «Все проверки прошли» при падении.
let FAILS = 0;
const fail = () => { FAILS++; process.exitCode = 1; };
const ok = (label, cond) => { console.log(cond ? 'OK  ' : 'FAIL', label); if (!cond) fail(); };
const expectErr = async (label, p) => { try { await p; console.log('FAIL', label, '— ожидалась ошибка'); fail(); } catch (e) { console.log('OK  ', label, '→', e.message); } };
const expectCode = async (label, code, p) => { try { await p; console.log('FAIL', label, '— ожидалась ошибка', code); fail(); } catch (e) { ok(`${label} → ${e.message}`, e.message === code); } };
/** Ошибка прав для анонима: RPC закрыты грантом (42501), до тела функции дело не доходит (AC-44, решение по вопросу 2). */
const expectDenied = async (label, p) => { try { await p; console.log('FAIL', label, '— ожидался отказ в правах'); fail(); } catch (e) { ok(`${label} → ${e.message}`, /permission denied/.test(e.message)); } };
const as = async (uid, sql, params = []) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
};
const asAnon = async (sql, params = []) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
};
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];

// ===== Этап 0 =====
console.log('\n===== Этап 0: снос CrossFit, роли, группа =====');

// AC-46: тестовая БД после всех миграций пуста, CrossFit снесён
for (const t of ['profiles', 'gyms', 'notifications', 'gym_members']) {
  ok(`AC-46: ${t} пуста после миграций`, (await one(`select count(*)::int c from ${t}`)).c === 0);
}
const DROPPED_TABLES = ['user_badges', 'badges', 'xp_events', 'user_stats', 'game_config', 'comments', 'fires', 'feed_items',
  'nominations', 'nomination_types', 'personal_records', 'results', 'wods', 'benchmarks', 'exercises', 'wod_leaderboard'];
const left = (await db.query(`select t from unnest($1::text[]) t where to_regclass('public.' || t) is not null`, [DROPPED_TABLES])).rows.map(r => r.t);
ok('AC-46: нет таблиц и представления CrossFit' + (left.length ? ' — осталось: ' + left.join(', ') : ''), left.length === 0);
const DROPPED_FUNCS = ['tg_profiles_create_stats', 'tg_profiles_done', 'wod_gym', 'feed_item_gym', 'cfg', 'level_for_xp', 'format_score',
  'award_badge', 'roll_week', 'check_badges', 'grant_daily_xp', 'apply_result_game', 'revert_result_game',
  'create_wod', 'update_wod', 'move_wod', 'delete_wod', 'copy_week', 'set_day_visibility', 'log_result', 'delete_result',
  'pair_candidates', 'unlink_pair_result', 'feed_item_label', 'toggle_fire', 'add_comment', 'delete_comment',
  'daily_podium', 'close_weeks', 'streak_reminders', 'notify_day', 'notify_today',
  'period_end', 'athlete_points', 'nomination_candidates', 'nomination_standings', 'award_nominations', 'award_due',
  'create_gym', 'join_gym', 'shares_gym_with'];
const leftF = (await db.query(`select distinct proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where nspname = 'public' and proname = any($1::text[])`, [DROPPED_FUNCS])).rows.map(r => r.proname);
ok('AC-46: нет функций CrossFit' + (leftF.length ? ' — осталось: ' + leftF.join(', ') : ''), leftF.length === 0);
const KEPT = ['bishkek_today', 'bishkek_date', 'bishkek_week_start', 'gen_invite_code', 'is_gym_member', 'has_gym_role',
  'upsert_tg_profile', 'claim_notifications', 'cleanup_notifications'];
const keptF = (await db.query(`select count(distinct proname)::int c from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where nspname = 'public' and proname = any($1::text[])`, [KEPT])).rows[0].c;
ok('остались функции входа, времени и очереди уведомлений', keptF === KEPT.length);
ok('нет триггеров на profiles', (await one(`select count(*)::int c from pg_trigger where tgrelid = 'public.profiles'::regclass and not tgisinternal`)).c === 0);
const cols = (await db.query(`select column_name from information_schema.columns where table_schema='public' and table_name='profiles'`)).rows.map(r => r.column_name);
ok('profiles: нет sex, default_scale, week_goal; есть lang', !cols.includes('sex') && !cols.includes('default_scale') && !cols.includes('week_goal') && cols.includes('lang'));
ok('RLS включена на app_owners', (await one(`select relrowsecurity r from pg_class where oid = 'public.app_owners'::regclass`)).r === true);

// Пользователи: owner и owner2 — владельцы платформы (app_owners), ustaz, ученики st1/st2, посторонний out
const U = {
  owner: '11111111-1111-1111-1111-111111111111', ustaz: '22222222-2222-2222-2222-222222222222',
  st1: '33333333-3333-3333-3333-333333333333', st2: '44444444-4444-4444-4444-444444444444',
  out: '55555555-5555-5555-5555-555555555555', owner2: '66666666-6666-6666-6666-666666666666',
};
const TG = { owner: 1001, ustaz: 1002, st1: 1003, st2: 1004, out: 1005, owner2: 1006 };
for (const [k, id] of Object.entries(U)) {
  await db.query(`insert into auth.users values ($1)`, [id]);
  await db.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, TG[k], k]);
}
await db.query(`insert into app_owners (tg_id, note) values ($1, 'test'), ($2, 'test2')`, [TG.owner, TG.owner2]);
ok('новый профиль: lang = ru, notify = true', (await one(`select lang, notify from profiles where id=$1`, [U.st1])).lang === 'ru');

// upsert_tg_profile: запасное имя «Ученик», вызов только из Edge Function
const newU = '77777777-7777-7777-7777-777777777777';
await db.query(`insert into auth.users values ($1)`, [newU]);
await db.query(`select upsert_tg_profile($1, 777, 'aibek', '  ')`, [newU]);
ok('upsert_tg_profile: пустое имя → «Ученик»', (await one(`select display_name from profiles where id=$1`, [newU])).display_name === 'Ученик');
await expectDenied('upsert_tg_profile недоступна ученику', as(U.st1, `select upsert_tg_profile($1, 1, 'x', 'x')`, [U.st1]));

// is_app_owner
ok('is_app_owner: владелец — true', (await as(U.owner, `select is_app_owner() v`)).rows[0].v === true);
ok('is_app_owner: ученик — false', (await as(U.st1, `select is_app_owner() v`)).rows[0].v === false);
await expectDenied('is_app_owner: аноним', asAnon(`select is_app_owner()`));

// create_group (AC-2, AC-3)
await expectCode('AC-2: create_group от обычного пользователя', 'forbidden', as(U.st1, `select * from create_group('Моя группа')`));
await expectCode('AC-2: create_group от будущего устаза', 'forbidden', as(U.ustaz, `select * from create_group('Моя группа')`));
await expectCode('AC-2: create_group от постороннего', 'forbidden', as(U.out, `select * from create_group('Моя группа')`));
await expectDenied('AC-44: create_group от анонима', asAnon(`select * from create_group('Моя группа')`));
await expectCode('create_group: название из 1 символа', 'invalid_name', as(U.owner, `select * from create_group(' A ')`));
await expectCode('create_group: название длиннее 80', 'invalid_name', as(U.owner, `select * from create_group($1)`, ['x'.repeat(81)]));
ok('после отказов групп нет', (await one(`select count(*)::int c from gyms`)).c === 0);
const g1 = (await as(U.owner, `select * from create_group('  Медресе  ')`)).rows[0];
ok('AC-3: код из 6 символов ' + g1.invite_code, /^[A-Z2-9]{6}$/.test(g1.invite_code));
ok('AC-3: название обрезано по краям', g1.name === 'Медресе');
ok('AC-3: уроки Вс 18:00 и Чт 21:00, напоминание 08:00, цель 30',
  g1.lesson_sun === '18:00:00' && g1.lesson_thu === '21:00:00' && g1.morning_at === '08:00:00' && g1.reps_default === 30);
ok('AC-3: создатель — owner группы', (await one(`select role from gym_members where gym_id=$1 and user_id=$2`, [g1.id, U.owner])).role === 'owner');
await expectCode('create_group повторно у владельца', 'already_in_group', as(U.owner, `select * from create_group('Вторая')`));
const g2 = (await as(U.owner2, `select * from create_group('Группа 2')`)).rows[0];
ok('owner2 создал группу 2', Boolean(g2?.id) && g2.invite_code !== g1.invite_code);

// join_group (AC-4, AC-5)
await expectCode('AC-4: неверный код', 'invalid_invite_code', as(U.out, `select * from join_group('ZZZZZZ')`));
ok('AC-4: при неверном коде членства нет', (await one(`select count(*)::int c from gym_members where user_id=$1`, [U.out])).c === 0);
await expectDenied('AC-44: join_group от анонима', asAnon(`select * from join_group($1)`, [g1.invite_code]));
const j = (await as(U.ustaz, `select * from join_group($1)`, [' ' + g1.invite_code.toLowerCase() + ' '])).rows[0];
ok('join_group: код без учёта регистра и пробелов, возвращает группу', j.id === g1.id);
await as(U.st1, `select * from join_group($1)`, [g1.invite_code]);
await as(U.st2, `select * from join_group($1)`, [g1.invite_code]);
ok('AC-4: вступивший — ученик (student)', (await one(`select role from gym_members where gym_id=$1 and user_id=$2`, [g1.id, U.st1])).role === 'student');
await as(U.st1, `select * from join_group($1)`, [g1.invite_code]);
ok('повтор в ту же группу — без ошибки и без дубля', (await one(`select count(*)::int c from gym_members where user_id=$1`, [U.st1])).c === 1);
try {
  await as(U.st1, `select * from join_group($1)`, [g2.invite_code]);
  ok('AC-5: вторая группа → already_in_group', false);
} catch (e) {
  ok(`AC-5: вторая группа → ${e.message}, detail «${e.detail}»`, e.message === 'already_in_group' && e.detail === 'Медресе');
}
ok('AC-5: членство во второй группе не создано', (await one(`select count(*)::int c from gym_members where user_id=$1`, [U.st1])).c === 1);
await expectErr('AC-5: два членства невозможны и в обход RPC (уникальный индекс)',
  db.query(`insert into gym_members (gym_id, user_id) values ($1, $2)`, [g2.id, U.st1]));

// set_member_role (AC-9)
await as(U.owner, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.ustaz]);
ok('AC-9: владелец сделал устазом', (await one(`select role from gym_members where gym_id=$1 and user_id=$2`, [g1.id, U.ustaz])).role === 'ustaz');
await as(U.owner, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st2]);
await as(U.owner, `select set_member_role($1, $2, 'student')`, [g1.id, U.st2]);
ok('AC-9: владелец снял роль устаза', (await one(`select role from gym_members where gym_id=$1 and user_id=$2`, [g1.id, U.st2])).role === 'student');
await expectCode('AC-9: устаз меняет роль', 'forbidden', as(U.ustaz, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st1]));
await expectCode('AC-42: ученик меняет роль', 'forbidden', as(U.st1, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st1]));
await expectCode('AC-44: посторонний меняет роль', 'forbidden', as(U.out, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st1]));
await expectCode('AC-20: владелец другой группы меняет роль', 'forbidden', as(U.owner2, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st1]));
await expectCode('AC-9: владелец понижает себя', 'cannot_change_own_role', as(U.owner, `select set_member_role($1, $2, 'student')`, [g1.id, U.owner]));
await expectCode('set_member_role: роль owner не выдаётся', 'invalid_role', as(U.owner, `select set_member_role($1, $2, 'owner')`, [g1.id, U.st1]));
await expectCode('set_member_role: старая роль coach', 'invalid_role', as(U.owner, `select set_member_role($1, $2, 'coach')`, [g1.id, U.st1]));
await expectCode('set_member_role: не участник', 'not_a_member', as(U.owner, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.out]));
await expectDenied('AC-44: set_member_role от анонима', asAnon(`select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st1]));

// RLS: группа, участники, профили (AC-20, AC-42, AC-44)
ok('AC-44: посторонний не видит групп', (await as(U.out, `select count(*)::int c from gyms`)).rows[0].c === 0);
ok('AC-44: посторонний не видит участников', (await as(U.out, `select count(*)::int c from gym_members`)).rows[0].c === 0);
ok('AC-44: посторонний видит только свой профиль', (await as(U.out, `select count(*)::int c from profiles`)).rows[0].c === 1);
const stSees = (await as(U.st1, `select user_id from gym_members`)).rows.map(r => r.user_id).sort();
ok('AC-42: ученик видит свою строку и staff, но не одногруппника', JSON.stringify(stSees) === JSON.stringify([U.owner, U.ustaz, U.st1].sort()));
const stProf = (await as(U.st1, `select id from profiles`)).rows.map(r => r.id).sort();
ok('AC-42: ученик видит профили — свой и staff, не st2', JSON.stringify(stProf) === JSON.stringify([U.owner, U.ustaz, U.st1].sort()));
ok('ученик видит свою группу', (await as(U.st1, `select count(*)::int c from gyms`)).rows[0].c === 1);
ok('устаз видит всех участников группы (4)', (await as(U.ustaz, `select count(*)::int c from gym_members`)).rows[0].c === 4);
ok('устаз видит профили всех участников (4)', (await as(U.ustaz, `select count(*)::int c from profiles`)).rows[0].c === 4);
ok('AC-20: owner2 видит только свою группу', JSON.stringify((await as(U.owner2, `select id from gyms`)).rows.map(r => r.id)) === JSON.stringify([g2.id]));
ok('AC-20: owner2 не видит участников группы 1', (await as(U.owner2, `select count(*)::int c from gym_members where gym_id=$1`, [g1.id])).rows[0].c === 0);
ok('AC-20: owner2 не видит профили группы 1', (await as(U.owner2, `select count(*)::int c from profiles where id <> $1`, [U.owner2])).rows[0].c === 0);
ok('AC-44: аноним не видит профили (нет прав или 0 строк)', await asAnon(`select count(*)::int c from profiles`).then(r => r.rows[0].c === 0, e => /permission denied/.test(e.message)));
await expectErr('нельзя сменить себе tg_id', as(U.st1, `update profiles set tg_id = 1 where id = auth.uid()`));
await as(U.st1, `update profiles set lang = 'ky', notify = false where id = auth.uid()`);
const p1 = await one(`select lang, notify from profiles where id=$1`, [U.st1]);
ok('AC-37: можно сменить свой lang и notify', p1.lang === 'ky' && p1.notify === false);
await expectErr('lang только ru/ky', as(U.st1, `update profiles set lang = 'en' where id = auth.uid()`));
await as(U.st1, `update profiles set notify = true where id = auth.uid()`);
const r2 = await as(U.st1, `update profiles set display_name = 'взлом' where id = $1`, [U.st2]);
ok('нельзя править чужой профиль (0 строк)', r2.affectedRows === 0);

// edit-name: каждый меняет только своё имя (грант update(display_name) + политика «правлю себя»); вход через Telegram его не трогает
const nameOf = async (id) => (await one(`select display_name from profiles where id=$1`, [id])).display_name;
for (const k of ['st1', 'ustaz', 'owner']) {
  const r = await as(U[k], `update profiles set display_name = $1 where id = auth.uid()`, [`Новое ${k}`]);
  ok(`edit-name: ${k} меняет своё имя`, r.affectedRows === 1 && (await nameOf(U[k])) === `Новое ${k}`);
}
ok('edit-name: устаз сразу видит новое имя ученика', (await as(U.ustaz, `select display_name from profiles where id=$1`, [U.st1])).rows[0]?.display_name === 'Новое st1');
const rUst = await as(U.st1, `update profiles set display_name = 'взлом' where id = $1`, [U.ustaz]);
ok('edit-name: ученик не меняет имя устаза (0 строк)', rUst.affectedRows === 0 && (await nameOf(U.ustaz)) === 'Новое ustaz');
const rSt = await as(U.ustaz, `update profiles set display_name = 'взлом' where id = $1`, [U.st1]);
ok('edit-name: устаз не меняет имя ученика (0 строк)', rSt.affectedRows === 0 && (await nameOf(U.st1)) === 'Новое st1');
const rOut = await as(U.out, `update profiles set display_name = 'взлом' where id = $1`, [U.st1]);
ok('edit-name: посторонний не меняет чужое имя (0 строк)', rOut.affectedRows === 0 && (await nameOf(U.st1)) === 'Новое st1');
await expectDenied('edit-name: аноним не меняет имя', asAnon(`update profiles set display_name = 'взлом' where id = $1`, [U.st1]));
await expectErr('edit-name: пустое имя запрещено', as(U.st1, `update profiles set display_name = '' where id = auth.uid()`));
await expectErr('edit-name: имя длиннее 64 символов запрещено', as(U.st1, `update profiles set display_name = repeat('а', 65) where id = auth.uid()`));
await db.query(`update profiles set tg_id = 701 where id = $1`, [newU]);
await as(newU, `update profiles set display_name = 'Своё имя' where id = auth.uid()`);
await db.query(`select upsert_tg_profile($1, 701, 'aibek2', 'Имя из Telegram')`, [newU]);
const relog = await one(`select display_name, tg_username from profiles where id=$1`, [newU]);
ok('edit-name: повторный вход через Telegram не перезаписывает имя', relog.display_name === 'Своё имя' && relog.tg_username === 'aibek2');
for (const k of ['st1', 'ustaz', 'owner']) await db.query(`update profiles set display_name = $1 where id = $2`, [k, U[k]]);
await expectErr('нельзя вставить себе членство в обход RPC', as(U.out, `insert into gym_members (gym_id, user_id, role) values ($1, auth.uid(), 'owner')`, [g1.id]));
await expectErr('нельзя создать группу в обход RPC', as(U.out, `insert into gyms (name, invite_code) values ('xx', 'QQQQQQ')`));
const upd = await as(U.st1, `update gym_members set role = 'owner' where user_id = auth.uid()`).catch(e => e);
ok('ученик не повышает себе роль напрямую', (upd instanceof Error) || upd.affectedRows === 0);
await expectDenied('app_owners не читается учеником', as(U.st1, `select * from app_owners`));
await expectDenied('app_owners не читается устазом', as(U.ustaz, `select * from app_owners`));
await expectDenied('app_owners не правится владельцем', as(U.owner, `insert into app_owners (tg_id) values (42)`));
await db.query(`insert into notifications (user_id, kind, text) values ($1, 'test', 'x')`, [U.st1]);
ok('очередь уведомлений не видна ученику', (await as(U.st1, `select count(*)::int c from notifications`)).rows[0].c === 0);

// can_read_student — единственная точка RLS данных ученика (этапы 1–6)
const crs = async (who, g, u) => (await as(who, `select can_read_student($1, $2) v`, [g, u])).rows[0].v;
ok('can_read_student: ученик — себя', await crs(U.st1, g1.id, U.st1) === true);
ok('can_read_student: ученик — не одногруппника (AC-42)', await crs(U.st1, g1.id, U.st2) === false);
ok('can_read_student: устаз — своего ученика', await crs(U.ustaz, g1.id, U.st1) === true);
ok('can_read_student: владелец — своего ученика', await crs(U.owner, g1.id, U.st1) === true);
ok('can_read_student: владелец другой группы — нет (AC-20)', await crs(U.owner2, g1.id, U.st1) === false);
ok('can_read_student: owner2 подставил свою группу — нет', await crs(U.owner2, g2.id, U.st1) === false);
ok('can_read_student: посторонний — нет (AC-44)', await crs(U.out, g1.id, U.st1) === false);
ok('is_group_staff: устаз — да, ученик — нет',
  (await as(U.ustaz, `select is_group_staff($1) v`, [g1.id])).rows[0].v === true && (await as(U.st1, `select is_group_staff($1) v`, [g1.id])).rows[0].v === false);

// remove_member (AC-9, AC-45)
await expectCode('AC-42: ученик убирает участника', 'forbidden', as(U.st1, `select remove_member($1, $2)`, [g1.id, U.st2]));
await expectCode('AC-44: посторонний убирает участника', 'forbidden', as(U.out, `select remove_member($1, $2)`, [g1.id, U.st2]));
await expectCode('AC-20: владелец другой группы убирает участника', 'forbidden', as(U.owner2, `select remove_member($1, $2)`, [g1.id, U.st2]));
await expectCode('AC-9: устаз убирает владельца', 'forbidden', as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.owner]));
await as(U.owner, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st2]);
await expectCode('AC-9: устаз убирает другого устаза', 'forbidden', as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.st2]));
await as(U.owner, `select set_member_role($1, $2, 'student')`, [g1.id, U.st2]);
await expectCode('AC-9: устаз убирает себя', 'cannot_change_own_role', as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.ustaz]));
await expectCode('AC-9: владелец убирает себя', 'cannot_change_own_role', as(U.owner, `select remove_member($1, $2)`, [g1.id, U.owner]));
await expectCode('remove_member: не участник', 'not_a_member', as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.out]));
await expectDenied('AC-44: remove_member от анонима', asAnon(`select remove_member($1, $2)`, [g1.id, U.st2]));
await as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.st1]);
ok('AC-9: устаз убрал ученика', (await one(`select count(*)::int c from gym_members where user_id=$1`, [U.st1])).c === 0);
ok('AC-45: данные (профиль) удалённого не удалены', (await one(`select count(*)::int c from profiles where id=$1`, [U.st1])).c === 1);
ok('AC-45: удалённый не видит группу', (await as(U.st1, `select count(*)::int c from gyms`)).rows[0].c === 0);
ok('AC-45: удалённый не видит участников', (await as(U.st1, `select count(*)::int c from gym_members`)).rows[0].c === 0);
ok('AC-45: удалённый видит только свой профиль', (await as(U.st1, `select count(*)::int c from profiles`)).rows[0].c === 1);
ok('AC-45: can_read_student удалённого — нет и для него, и для устаза',
  await crs(U.st1, g1.id, U.st1) === false && await crs(U.ustaz, g1.id, U.st1) === false);
ok('AC-45: устаз больше не видит профиль удалённого', (await as(U.ustaz, `select count(*)::int c from profiles where id=$1`, [U.st1])).rows[0].c === 0);
await as(U.st1, `select * from join_group($1)`, [g1.invite_code]);
ok('AC-45: вернулся по коду — снова ученик и снова виден устазу',
  (await one(`select role from gym_members where user_id=$1`, [U.st1])).role === 'student' && await crs(U.ustaz, g1.id, U.st1) === true);
await as(U.owner, `select remove_member($1, $2)`, [g1.id, U.ustaz]);
ok('AC-9: владелец убрал устаза', (await one(`select count(*)::int c from gym_members where user_id=$1`, [U.ustaz])).c === 0);
await expectCode('бывший устаз больше не staff', 'forbidden', as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.st2]));
const sd = await one(`select prosecdef, proconfig from pg_proc where proname = 'remove_member'`);
ok('RPC группы — security definer с search_path', sd.prosecdef === true && String(sd.proconfig).includes('search_path=public'));

// Миграция 013 на «старых» данных: роли переименовываются, строки не теряются, недосланные уведомления гасятся
{
  const before13 = (f) => f < '20261217000013';
  const legacy = await freshDb();
  await applyMigrations(legacy, before13);
  const L = { o: 'aaaaaaaa-0000-0000-0000-000000000001', c: 'aaaaaaaa-0000-0000-0000-000000000002', a: 'aaaaaaaa-0000-0000-0000-000000000003' };
  for (const [k, id] of Object.entries(L)) {
    await legacy.query(`insert into auth.users values ($1)`, [id]);
    await legacy.query(`insert into profiles (id, tg_id, display_name, sex) values ($1, $2, $3, 'm')`, [id, 9000 + id.at(-1) * 1, k]);
  }
  const lg = (await legacy.query(`insert into gyms (name, invite_code) values ('Old Box', 'OLDBOX') returning id`)).rows[0].id;
  await legacy.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'coach'), ($1, $4, 'athlete')`, [lg, L.o, L.c, L.a]);
  await legacy.query(`insert into wods (gym_id, wod_date, title, format, score_type, description, created_by) values ($1, current_date, 'Fran', 'for_time', 'time', 'x', $2)`, [lg, L.c]);
  await legacy.query(`insert into notifications (user_id, kind, text) values ($1, 'new_wod', 'не досылать')`, [L.a]);
  await legacy.query(`insert into notifications (user_id, kind, text, sent_at) values ($1, 'old', 'уже отправлено', now())`, [L.a]);
  try { await applyMigrations(legacy, (f) => !before13(f)); ok('миграции 013+ применяются поверх старых данных', true); }
  catch (e) { ok('миграции 013+ применяются поверх старых данных: ' + e.message, false); }
  const roles = Object.fromEntries((await legacy.query(`select user_id, role from gym_members`)).rows.map(r => [r.user_id, r.role]));
  ok('роли: athlete → student, coach → ustaz, owner остаётся', roles[L.a] === 'student' && roles[L.c] === 'ustaz' && roles[L.o] === 'owner');
  ok('строки пользователей, групп и членства сохранены',
    (await legacy.query(`select (select count(*) from profiles)::int p, (select count(*) from gyms)::int g, (select count(*) from gym_members)::int m, (select count(*) from auth.users)::int u`)).rows
      .every(r => r.p === 3 && r.g === 1 && r.m === 3 && r.u === 3));
  const gl = (await legacy.query(`select lesson_sun, reps_default from gyms`)).rows[0];
  ok('старая группа получила умолчания уроков и цели', gl.lesson_sun === '18:00:00' && gl.reps_default === 30);
  const nt = (await legacy.query(`select text, sent_at is not null sent, error from notifications order by id`)).rows;
  ok('недосланное CrossFit-уведомление помечено legacy_skipped, строки не удалены',
    nt.length === 2 && nt[0].sent && nt[0].error === 'legacy_skipped' && nt[1].error === null);
  ok('таблица wods с данными снесена', (await legacy.query(`select to_regclass('public.wods') r`)).rows[0].r === null);
  await legacy.close();

  // Предполётная проверка: человек в двух залах — миграция останавливается, ничего не меняя
  const dup = await freshDb();
  await applyMigrations(dup, before13);
  await dup.query(`insert into auth.users values ('aaaaaaaa-0000-0000-0000-00000000000d')`);
  await dup.query(`insert into profiles (id, tg_id, display_name) values ('aaaaaaaa-0000-0000-0000-00000000000d', 1, 'd')`);
  await dup.query(`insert into gyms (name, invite_code) values ('A box', 'AAAAAA'), ('B box', 'BBBBBB')`);
  await dup.query(`insert into gym_members (gym_id, user_id) select id, 'aaaaaaaa-0000-0000-0000-00000000000d' from gyms`);
  try {
    await applyMigrations(dup, (f) => f.startsWith('20261217000013'));
    ok('предполётная проверка: дубли членства останавливают миграцию', false);
  } catch (e) {
    ok('предполётная проверка: дубли членства → ' + e.message, e.message.startsWith('hifz_reset: участник в нескольких группах'));
  }
  ok('после остановки миграции схема не изменилась (откат)',
    (await dup.query(`select to_regclass('public.wods') is not null w, (select count(*) from gym_members where role = 'athlete')::int a`)).rows.every(r => r.w && r.a === 2));
  await dup.close();
}

// ===== Этап 1 =====
console.log('\n===== Этап 1: мусхаф, страницы недели, нажатия, итоги =====');
{
  // Участники этапа: устаз возвращается в группу 1; st3 — для ленивых недель и итогов; st4 — ученик группы 2 (AC-20)
  await as(U.ustaz, `select * from join_group($1)`, [g1.invite_code]);
  await as(U.owner, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.ustaz]);
  U.st3 = '88888888-8888-8888-8888-888888888888'; U.st4 = '99999999-9999-9999-9999-999999999999';
  for (const [k, id, tg] of [['st3', U.st3, 1008], ['st4', U.st4, 1009]]) {
    await db.query(`insert into auth.users values ($1)`, [id]);
    await db.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, tg, k]);
  }
  await as(U.st3, `select * from join_group($1)`, [g1.invite_code]);
  await as(U.st4, `select * from join_group($1)`, [g2.invite_code]);

  // Справочник сур
  const sr = await one(`select count(*)::int c, sum(ayahs)::int a, (select ayahs from surahs where n = 67) mulk, (select name_ru from surahs where n = 67) mulk_ru from surahs`);
  ok(`surahs: 114 строк, 6236 аятов, Аль-Мульк — 30 (${sr.mulk_ru})`, sr.c === 114 && sr.a === 6236 && sr.mulk === 30 && sr.mulk_ru === 'Аль-Мульк');
  ok('surahs читает вошедший', (await as(U.out, `select count(*)::int c from surahs`)).rows[0].c === 114);
  await expectDenied('surahs: аноним не читает', asAnon(`select count(*) from surahs`));
  await expectErr('surahs: ученик не правит справочник', as(U.st1, `update surahs set ayahs = 1 where n = 1`));
  for (const t of ['surahs', 'student_settings', 'week_pages', 'readings']) {
    ok(`RLS включена на ${t}`, (await one(`select relrowsecurity r from pg_class where oid = $1::regclass`, ['public.' + t])).r === true);
  }
  for (const f of ['student_week', 'student_stats', 'sync_reps', 'ensure_week', 'hifz_week_at']) {
    const sd = await one(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }

  // Время: неделя и части по урокам группы (Вс 18:00, Чт 21:00), Бишкек. 2026-12-13 — воскресенье
  const wk = async (ts) => (await one(`select hifz_week_at($1, $2::timestamptz)::text w`, [g1.id, ts])).w;
  ok('неделя: суббота 23:00 → неделя прошлого воскресенья', await wk('2026-12-19 23:00+06') === '2026-12-13');
  ok('неделя: воскресенье 17:59 → ещё прошлая неделя', await wk('2026-12-20 17:59+06') === '2026-12-13');
  ok('неделя: воскресенье 18:00 → новая неделя', await wk('2026-12-20 18:00+06') === '2026-12-20');
  ok('неделя: воскресенье 10:00 до урока → прошлая', await wk('2026-12-13 10:00+06') === '2026-12-06');
  const b = await one(`select hifz_part_start($1, '2026-12-13', 'A') = '2026-12-13 18:00+06' a1, hifz_part_end($1, '2026-12-13', 'A') = '2026-12-17 21:00+06' a2,
    hifz_part_start($1, '2026-12-13', 'B') = '2026-12-17 21:00+06' b1, hifz_part_end($1, '2026-12-13', 'B') = '2026-12-20 18:00+06' b2`, [g1.id]);
  ok('границы частей: A Вс 18:00 → Чт 21:00, B Чт 21:00 → Вс 18:00', b.a1 && b.a2 && b.b1 && b.b2);
  const cp = await one(`select hifz_current_part($1, '2026-12-17 20:59+06') a, hifz_current_part($1, '2026-12-17 21:00+06') b`, [g1.id]);
  ok('текущая часть: Чт 20:59 — A, Чт 21:00 — B', cp.a === 'A' && cp.b === 'B');
  await expectDenied('hifz_week_at недоступна ученику', as(U.st1, `select hifz_week_at($1, now())`, [g1.id]));

  // Норма на сегодня (AC-28)
  const nm = async (goal, before, today, start, lesson) => (await one(`select hifz_norm($1, $2, $3, $4, $5) n`, [goal, before, today, start, lesson])).n;
  ok('AC-28: цель 30, урок через 3 дня (Пн→Ср), 0 прочитано → 10', await nm(30, 0, '2026-12-14', '2026-12-13', '2026-12-16') === 10);
  ok('AC-28: воскресенье после урока, урок в четверг → 5 дней → 6', await nm(30, 0, '2026-12-13', '2026-12-13', '2026-12-17') === 6);
  ok('AC-28: понедельник, в воскресенье 8 → ceil(22/4) = 6', await nm(30, 8, '2026-12-14', '2026-12-13', '2026-12-17') === 6);
  ok('AC-28: в день урока — весь остаток', await nm(30, 12, '2026-12-17', '2026-12-13', '2026-12-17') === 18);
  ok('норма после дня урока — остаток, цель набрана — 0', await nm(30, 12, '2026-12-18', '2026-12-13', '2026-12-17') === 18 && await nm(30, 31, '2026-12-15', '2026-12-13', '2026-12-17') === 0);

  const cur = (await one(`select hifz_week_at($1, now())::text w`, [g1.id])).w;
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const prev = addDays(cur, -7);

  // Ленивая неделя группы и ученика (миграция 23, group-page): страница — у группы, +2 за неделю с переносом 604 → 1,
  // пропуск недель; «Не сдал» страницу не задерживает (AC-16a изменено 2026-12-17). Отдельная группа g3 — чтобы не задеть g1.
  U.ow3 = 'aaaaaaaa-0000-4000-8000-000000000031'; U.st9 = 'aaaaaaaa-0000-4000-8000-000000000039'; U.st10 = 'aaaaaaaa-0000-4000-8000-000000000040';
  for (const [k, id, tg] of [['ow3', U.ow3, 1031], ['st9', U.st9, 1039], ['st10', U.st10, 1040]]) {
    await db.query(`insert into auth.users values ($1)`, [id]);
    await db.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, tg, k]);
  }
  await db.query(`insert into app_owners (tg_id, note) values (1031, 'test3')`);
  const g3 = (await as(U.ow3, `select * from create_group('Группа 3')`)).rows[0];
  await as(U.st9, `select * from join_group($1)`, [g3.invite_code]);
  await db.query(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 603, 604, false)`, [g3.id, addDays(cur, -21)]);
  await db.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 603, 604, 30)`, [g3.id, U.st9, addDays(cur, -21)]);
  const ew = await one(`select (ensure_week($1, $2, $3::date)).*`, [g3.id, U.st9, cur]);
  ok(`ensure_week: пропуск 3 недель → страница группы 603+6 → стр. ${ew.page_a}·${ew.page_b}`, ew.page_a === 5 && ew.page_b === 6 && ew.personal === false);
  const gmid = await one(`select page_a, page_b, auto from group_week_pages where gym_id = $1 and week_start = $2`, [g3.id, addDays(cur, -14)]);
  ok('ensure_group_week: +2 с переносом через 604 → 1 и 2; промежуточные недели группы записаны', gmid?.page_a === 1 && gmid?.page_b === 2 && gmid.auto === true);
  const mid = await one(`select page_a, page_b from week_pages where user_id = $1 and week_start = $2`, [U.st9, addDays(cur, -14)]);
  ok('ensure_week: промежуточные недели ученика — из страниц группы тех недель', mid?.page_a === 1 && mid?.page_b === 2);
  ok('ensure_week: записано 4 недели ученика и 4 недели группы', (await one(`select count(*)::int c from week_pages where user_id = $1`, [U.st9])).c === 4
    && (await one(`select count(*)::int c from group_week_pages where gym_id = $1`, [g3.id])).c === 4);
  const fut = await one(`select (ensure_week($1, $2, $3::date)).page_a a`, [g3.id, U.st9, addDays(cur, 7)]);
  ok('ensure_week: будущая неделя считается (7), но не записывается ни у ученика, ни у группы',
    fut.a === 7 && (await one(`select count(*)::int c from week_pages where user_id = $1`, [U.st9])).c === 4
    && (await one(`select count(*)::int c from group_week_pages where gym_id = $1`, [g3.id])).c === 4);
  await db.query(`update week_pages set a_passed = false where user_id = $1 and week_start = $2`, [U.st9, addDays(cur, -7)]);
  await db.query(`delete from week_pages where user_id = $1 and week_start = $2`, [U.st9, cur]);
  const fail = await one(`select (ensure_week($1, $2, $3::date)).*`, [g3.id, U.st9, cur]);
  ok('AC-16a (изменено): «Не сдал» не задерживает — неделя по странице группы (5·6)', fail.page_a === 5 && fail.page_b === 6 && fail.a_passed === null);
  await as(U.st10, `select * from join_group($1)`, [g3.invite_code]);
  const late = (await as(U.st10, `select student_week() r`)).rows[0].r;
  ok('вступивший позже сразу на странице группы (5·6), прошлые недели не дописаны', late.assigned && late.page_a === 5 && late.group_page_a === 5
    && late.personal === false && (await one(`select count(*)::int c from week_pages where user_id = $1`, [U.st10])).c === 1);
  ok('ensure_week: у группы нет страницы → null', (await one(`select (ensure_week($1, $2, $3::date)).page_a a`, [g1.id, U.st2, cur])).a === null);
  ok('ensure_group_week: у группы нет страницы → null', (await one(`select (ensure_group_week($1, $2::date)).page_a a`, [g1.id, cur])).a === null);
  await expectDenied('ensure_week недоступна ученику', as(U.st1, `select ensure_week($1, $2, $3::date)`, [g1.id, U.st1, cur]));
  await expectDenied('ensure_group_week недоступна устазу', as(U.ow3, `select ensure_group_week($1, $2::date)`, [g3.id, cur]));
  // st3 — история для итогов (4 недели, как раньше выводила ensure_week)
  await db.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values
    ($1, $2, $3, 603, 604, 30), ($1, $2, $4, 1, 2, 30), ($1, $2, $5, 3, 4, 30), ($1, $2, $6, 5, 6, 30)`,
    [g1.id, U.st3, addDays(cur, -21), addDays(cur, -14), addDays(cur, -7), cur]);

  // sync_reps (AC-23…27)
  await db.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 64, 65, 30), ($1, $2, $4, 62, 63, 30)`, [g1.id, U.st1, cur, prev]);
  const part = (await one(`select hifz_current_part($1, now()) p`, [g1.id])).p;
  const other = part === 'A' ? 'B' : 'A';
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const sync = async (who, ops) => (await as(who, `select sync_reps($1::jsonb) r`, [JSON.stringify(ops)])).rows[0].r;
  const add = (n, at, week = cur, p = part) => ({ id: uuid(n), op: 'add', kind: 'page', week, part: p, at });
  const cnt = async (u, w = cur, p = part) => (await one(`select count(*)::int c from readings where user_id = $1 and week_start = $2 and part = $3 and undone_at is null`, [u, w, p])).c;
  const t0 = Date.now();
  let r = await sync(U.st1, [add(1, t0 - 1000)]);
  ok(`sync_reps: добавление → ${r.results[0].status}; counts.${part} = ${r.counts[part]}`, r.results[0].status === 'ok' && r.counts[part] === 1 && r.counts.week_start === cur);
  r = await sync(U.st1, [add(1, t0 - 1000)]);
  ok('AC-25: повтор того же id → dup, дубля нет', r.results[0].status === 'dup' && await cnt(U.st1) === 1);
  r = await sync(U.st1, [add(2, t0 - 2000), add(90, t0 + 10 * 60000), add(91, t0 - 15 * 86400000), add(3, t0 - 3000)]);
  ok('AC-26: пакет — +10 мин и −15 дн. → invalid_time, остальные приняты', JSON.stringify(r.results.map((x) => x.status)) === JSON.stringify(['ok', 'invalid_time', 'invalid_time', 'ok']) && await cnt(U.st1) === 3);
  r = await sync(U.st1, [add(4, t0 - 3000 + 100)]);
  ok('AC-23: второе нажатие ближе 300 мс → too_fast', r.results[0].status === 'too_fast' && await cnt(U.st1) === 3);
  // Ревью этапа 1, №2: проверки не зависят от времени запуска — граница берётся от начала текущей недели
  // (всегда в окне 14 дней). Строка cur−14 нужна итогам ниже.
  const w14p = addDays(cur, -14);
  await db.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 60, 61, 30)`, [g1.id, U.st1, w14p]);
  // progress-catchup AC-12 (изменено осознанно): прошлая неделя со своей строкой теперь принимается (дочитывание),
  // invalid_week остаётся для будущей недели и недели позже момента нажатия (±5 мин у границы — ниже, блок 13).
  r = await sync(U.st1, [add(5, t0 - 1500, addDays(cur, 7))]);
  ok('AC-26 (изменено AC-12): будущая неделя → invalid_week', r.results[0].status === 'invalid_week');
  const curStart = Number((await one(`select (extract(epoch from hifz_part_start($1, $2::date, 'A')) * 1000)::bigint v`, [g1.id, cur])).v);
  r = await sync(U.st1, [add(17, curStart - 6 * 60000, cur, 'B')]);
  ok('AC-26: нажатие за 6 мин до начала недели с этой неделей → invalid_week', r.results[0].status === 'invalid_week');
  r = await sync(U.st1, [add(16, t0 - 1500, addDays(cur, -28), 'B')]);
  ok('AC-12: прошлая неделя без строки → no_page, строка не создана', r.results[0].status === 'no_page'
    && (await one(`select count(*)::int c from week_pages where user_id = $1 and week_start = $2`, [U.st1, addDays(cur, -28)])).c === 0);
  r = await sync(U.st2, [add(6, t0 - 1000)]);
  ok('AC-22: страница не назначена → no_page', r.results[0].status === 'no_page' && (await one(`select count(*)::int c from readings where user_id = $1`, [U.st2])).c === 0);
  r = await sync(U.st1, [{ id: uuid(101), op: 'undo', kind: 'page', week: cur, part, at: t0 }]);
  ok('AC-24: отмена убирает последнее прочтение части', r.results[0].status === 'ok' && await cnt(U.st1) === 2
    && (await one(`select undone_at is not null u from readings where user_id = $1 and id = $2`, [U.st1, uuid(1)])).u);
  r = await sync(U.st1, [{ id: uuid(101), op: 'undo', kind: 'page', week: cur, part, at: t0 }]);
  ok('AC-25: повтор отмены → dup, счётчик не меняется', r.results[0].status === 'dup' && await cnt(U.st1) === 2);
  r = await sync(U.st1, [{ id: uuid(102), op: 'undo', kind: 'page', week: cur, part: other, at: t0 }]);
  ok('отмена при нуле → empty', r.results[0].status === 'empty');
  r = await sync(U.st1, [{ id: uuid(103), op: 'undo', kind: 'page', week: prev, part: 'A', at: t0 }]);
  ok('AC-24: отмена прошлой недели → forbidden_past_week', r.results[0].status === 'forbidden_past_week');
  const ms = async (sql) => Number((await one(`select (extract(epoch from ${sql}) * 1000)::bigint v`, [g1.id, prev])).v);
  const aEnd = await ms(`hifz_part_end($1, $2::date, 'A')`);
  const bEnd = await ms(`hifz_part_end($1, $2::date, 'B')`);
  r = await sync(U.st1, [add(7, aEnd + 60000, prev, 'A'), add(8, bEnd - 3600000, prev, 'B')]);
  const ot = Object.fromEntries((await db.query(`select id, on_time from readings where user_id = $1 and id in ($2, $3)`, [U.st1, uuid(7), uuid(8)])).rows.map((x) => [x.id, x.on_time]));
  ok('AC-27: A после урока в четверг засчитано, но не вовремя; B до урока — вовремя',
    r.results.every((x) => x.status === 'ok') && ot[uuid(7)] === false && ot[uuid(8)] === true);
  r = await sync(U.st1, [{ id: uuid(9), op: 'add', kind: 'goal', goal: uuid(9), at: t0 }, { id: 'не-uuid', op: 'add', kind: 'page', week: cur, part, at: t0 }, { id: uuid(10), op: 'add', kind: 'page', week: cur, part: 'C', at: t0 }]);
  ok('фрагменты до этапа 4 → forbidden; кривые операции → invalid_op', JSON.stringify(r.results.map((x) => x.status)) === JSON.stringify(['forbidden', 'invalid_op', 'invalid_op']));
  await expectCode('AC-19: sync_reps от устаза', 'forbidden', as(U.ustaz, `select sync_reps($1::jsonb)`, [JSON.stringify([add(11, t0)])]));
  await expectCode('AC-19: sync_reps от владельца', 'forbidden', as(U.owner, `select sync_reps($1::jsonb)`, [JSON.stringify([add(12, t0)])]));
  await expectCode('AC-44: sync_reps от постороннего', 'forbidden', as(U.out, `select sync_reps($1::jsonb)`, [JSON.stringify([add(13, t0)])]));
  await expectDenied('AC-44: sync_reps от анонима', asAnon(`select sync_reps($1::jsonb)`, [JSON.stringify([add(14, t0)])]));
  await expectCode('sync_reps: больше 200 операций', 'too_many_ops', as(U.st1, `select sync_reps($1::jsonb)`, [JSON.stringify(Array.from({ length: 201 }, (_, i) => add(1000 + i, t0)))]));
  await expectCode('sync_reps: не массив', 'invalid_ops', as(U.st1, `select sync_reps('{}'::jsonb)`));
  await expectErr('readings: запись в обход RPC запрещена', as(U.st1, `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values (auth.uid(), gen_random_uuid(), $1, 'page', $2, 'A', now())`, [g1.id, cur]));
  const upd2 = await as(U.st1, `update readings set undone_at = null where user_id = auth.uid()`).catch((e) => e);
  ok('readings: правка в обход RPC запрещена', upd2 instanceof Error || upd2.affectedRows === 0);

  // Ревью этапа 1, м2(а): та же операция параллельно из второй вкладки — dup, а не error. Параллельную транзакцию
  // в одной сессии PGlite не запустить, поэтому триггер имитирует её результат — нарушение первичного ключа при вставке
  const raceId = uuid(18);
  await db.exec(`create function test_race_rd() returns trigger language plpgsql as $$ begin
      if new.id = '${raceId}' then raise exception 'duplicate key' using errcode = 'unique_violation'; end if;
      return new; end $$;
    create trigger test_race_rd before insert on readings for each row execute function test_race_rd();`);
  r = await sync(U.st1, [add(18, t0 - 4000), add(19, t0 - 5000)]);
  await db.exec(`drop trigger test_race_rd on readings; drop function test_race_rd();`);
  ok(`гонка add: вставка упёрлась в ключ → ${r.results[0].status}, соседняя операция пакета → ${r.results[1].status}`,
    r.results[0].status === 'dup' && r.results[1].status === 'ok');
  const und = (await one(`select count(*)::int c from readings where user_id = $1 and undone_at is not null`, [U.st1])).c;
  r = await sync(U.st1, [{ id: uuid(104), op: 'undo', kind: 'page', week: cur, part, at: t0 }]);
  ok('м2(б): отмена снимает ровно одно прочтение', r.results[0].status === 'ok'
    && (await one(`select count(*)::int c from readings where user_id = $1 and undone_at is not null`, [U.st1])).c === und + 1);

  // RLS прочтений и страниц (AC-42, AC-20, AC-44)
  const seen = async (who, t, u) => (await as(who, `select count(*)::int c from ${t} where user_id = $1`, [u])).rows[0].c;
  ok('RLS readings: ученик видит свои', await seen(U.st1, 'readings', U.st1) > 0);
  ok('AC-42: st2 не видит прочтения st1', await seen(U.st2, 'readings', U.st1) === 0);
  ok('RLS readings: устаз видит прочтения своего ученика', await seen(U.ustaz, 'readings', U.st1) > 0);
  ok('AC-20: owner2 не видит прочтения группы 1', await seen(U.owner2, 'readings', U.st1) === 0);
  ok('AC-44: посторонний не видит прочтения', (await as(U.out, `select count(*)::int c from readings`)).rows[0].c === 0);
  ok('AC-42: st2 не видит страницы st1', await seen(U.st2, 'week_pages', U.st1) === 0);
  ok('RLS week_pages: ученик видит свои, устаз — ученика', await seen(U.st1, 'week_pages', U.st1) === 3 && await seen(U.ustaz, 'week_pages', U.st1) === 3);
  await expectDenied('AC-44: аноним не читает readings', asAnon(`select count(*) from readings`));

  // student_week (AC-21, AC-22, AC-29, AC-42)
  const swk = async (who, u = null) => (await as(who, `select student_week($1) r`, [u])).rows[0].r;
  const me1 = await swk(U.st1);
  ok(`student_week: ученик — свою неделю (стр. ${me1.page_a}·${me1.page_b}, цель ${me1.reps}, ${part}: ${me1.parts[part].count})`,
    me1.assigned === true && me1.page_a === 64 && me1.page_b === 65 && me1.reps === 30 && me1.week_start === cur && me1.parts[part].count === 2);
  ok('student_week: сегодня/до сегодня, 8 дней, время частей', me1.parts[part].today + me1.parts[part].before_today === 2 && me1.days.length === 8
    && me1.parts.A.to === me1.parts.B.from && me1.lesson_sun === '18:00' && me1.lesson_thu === '21:00');
  const ustazView = await swk(U.ustaz, U.st1);
  ok('student_week: устаз — неделю своего ученика', ustazView.page_a === 64);
  ok('AC-22: без страницы — assigned = false', (await swk(U.st2)).assigned === false);
  await expectCode('AC-42: student_week ученика для одногруппника', 'forbidden', as(U.st1, `select student_week($1)`, [U.st2]));
  await expectCode('AC-20: устаз — ученик группы 2', 'forbidden', as(U.ustaz, `select student_week($1)`, [U.st4]));
  await expectCode('AC-20: owner2 — ученик группы 1', 'forbidden', as(U.owner2, `select student_week($1)`, [U.st1]));
  await expectCode('AC-44: посторонний — ученик группы', 'forbidden', as(U.out, `select student_week($1)`, [U.st1]));
  await expectCode('AC-44: посторонний — себе (нет группы)', 'forbidden', as(U.out, `select student_week()`));
  await expectCode('student_week: устаз себе', 'not_a_student', as(U.ustaz, `select student_week()`));
  await expectDenied('AC-44: student_week от анонима', asAnon(`select student_week()`));

  // student_stats (AC-29, AC-31): серия, всего, недели вовремя
  const yday = (await one(`select (bishkek_today() - 1)::text d`)).d;
  const dbd = (await one(`select (bishkek_today() - 2)::text d`)).d;
  await db.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values
    ($1, gen_random_uuid(), $2, 'page', $3, 'A', ($4::date + time '12:00') at time zone 'Asia/Bishkek'),
    ($1, gen_random_uuid(), $2, 'page', $3, 'A', ($5::date + time '12:00') at time zone 'Asia/Bishkek')`, [U.st3, g1.id, addDays(cur, -7), yday, dbd]);
  await db.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, undone_at) values
    ($1, gen_random_uuid(), $2, 'page', $3, 'A', now(), now())`, [U.st3, g1.id, cur]);
  const w14 = addDays(cur, -14);
  await db.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, on_time)
    select $1, gen_random_uuid(), $2, 'page', $3, p, ($3::date + case when p = 'A' then 1 else 5 end + time '12:00') at time zone 'Asia/Bishkek' + i * interval '1 second', true
    from unnest(array['A','B']) p, generate_series(1, 30) i`, [U.st3, g1.id, w14]);
  const st3s = (await as(U.st3, `select student_stats() r`)).rows[0].r;
  ok(`AC-31: серия при вчерашнем прочтении и пустом сегодня (отменённое не в счёт) → ${st3s.streak}`, st3s.streak === 2);
  ok(`AC-29: всего повторений — без отменённых (${st3s.total})`, st3s.total === 62);
  ok(`AC-31: «Недель вовремя» — обе части набрали цель (${st3s.weeks_on_time})`, st3s.weeks_on_time === 1);
  const pw14 = st3s.past_weeks.find((x) => x.week_start === w14);
  ok(`AC-29: прошлые недели — новые сверху, ≤ 8, ${w14} вовремя`, st3s.past_weeks.length === 3 && st3s.past_weeks[0].week_start > st3s.past_weeks[1].week_start && pw14?.on_time === true && pw14.a === 30);
  ok('student_stats: активность за 84 дня', st3s.activity.length === 84 && st3s.activity.at(-1).n === 0 && st3s.activity.at(-2).n === 1);
  const st1s = (await as(U.st1, `select student_stats() r`)).rows[0].r;
  ok(`AC-31: серия ученика с прочтением сегодня ≥ 1 (${st1s.streak}); today_total = ${st1s.today_total}`, st1s.streak >= 1 && st1s.today_total >= 2);
  ok('student_stats: устаз — своего ученика', (await as(U.ustaz, `select student_stats($1) r`, [U.st3])).rows[0].r.total === 62);
  await expectCode('AC-42: student_stats одногруппника', 'forbidden', as(U.st1, `select student_stats($1)`, [U.st3]));
  await expectCode('AC-20: student_stats — устаз для группы 2', 'forbidden', as(U.ustaz, `select student_stats($1)`, [U.st4]));
  await expectCode('AC-44: student_stats от постороннего', 'forbidden', as(U.out, `select student_stats($1)`, [U.st1]));
  await expectDenied('AC-44: student_stats от анонима', asAnon(`select student_stats()`));

  // AC-45: удалённый теряет доступ к своим прочтениям, после возвращения — снова видит
  await as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.st1]);
  ok('AC-45: удалённый не видит свои прочтения', await seen(U.st1, 'readings', U.st1) === 0);
  ok('AC-45: устаз не видит прочтения удалённого', await seen(U.ustaz, 'readings', U.st1) === 0);
  await expectCode('AC-45: удалённый — student_week', 'forbidden', as(U.st1, `select student_week()`));
  await expectCode('AC-45: удалённый — sync_reps', 'forbidden', as(U.st1, `select sync_reps($1::jsonb)`, [JSON.stringify([add(15, Date.now())])]));
  ok('AC-45: прочтения удалённого не удалены', (await one(`select count(*)::int c from readings where user_id = $1`, [U.st1])).c > 0);
  await as(U.st1, `select * from join_group($1)`, [g1.invite_code]);
  ok('AC-45: вернулся — снова видит свои прочтения и страницу', await seen(U.st1, 'readings', U.st1) > 0 && (await swk(U.st1)).page_a === 64);

  // Ревью этапа 0 (м1): гонка в join_group — уникальный индекс даёт already_in_group, а не сырую ошибку
  const racer = 'aaaaaaaa-0000-4000-8000-0000000000ff';
  await db.query(`insert into auth.users values ($1)`, [racer]);
  await db.query(`insert into profiles (id, tg_id, display_name) values ($1, 1010, 'racer')`, [racer]);
  // Триггер имитирует параллельное вступление в группу 2 между проверкой и вставкой
  await db.exec(`create function test_race() returns trigger language plpgsql as $$ begin
      if new.user_id = '${racer}' and new.gym_id <> '${g2.id}' then insert into gym_members (gym_id, user_id) values ('${g2.id}', new.user_id); end if;
      return new; end $$;
    create trigger test_race before insert on gym_members for each row execute function test_race();`);
  await expectCode('гонка в join_group → already_in_group', 'already_in_group', as(racer, `select * from join_group($1)`, [g1.invite_code]));
  await db.exec(`drop trigger test_race on gym_members; drop function test_race();`);
  ok('гонка: лишнего членства не появилось', (await one(`select count(*)::int c from gym_members where user_id = $1`, [racer])).c === 0);
}

// ===== Этап 2 =====
console.log('\n===== Этап 2: устаз — настройки группы, ученики, назначения, сдача =====');
{
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const cur = (await one(`select hifz_week_at($1, now())::text w`, [g1.id])).w;
  const prev = addDays(cur, -7);
  // st5 — ученик для сдачи частей (AC-16, AC-16a)
  U.st5 = 'bbbbbbbb-0000-4000-8000-000000000005';
  await db.query(`insert into auth.users values ($1)`, [U.st5]);
  await db.query(`insert into profiles (id, tg_id, display_name) values ($1, 1011, 'st5')`, [U.st5]);
  await as(U.st5, `select * from join_group($1)`, [g1.invite_code]);

  for (const f of ['update_group_settings', 'group_students', 'assign_page', 'set_student_reps', 'set_part_verdict', 'hifz_require_student']) {
    const sd = await one(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  await expectDenied('hifz_require_student недоступна устазу', as(U.ustaz, `select hifz_require_student($1, $2)`, [g1.id, U.st1]));

  // ----- update_group_settings (AC-7, AC-8) -----
  const ugs = (who, gym, sun, thu, morning, reps) =>
    as(who, `select * from update_group_settings($1, $2::time, $3::time, $4::time, $5)`, [gym, sun, thu, morning, reps]);
  const s1 = (await ugs(U.ustaz, g1.id, null, null, '07:30', 40)).rows[0];
  ok('AC-7: устаз сохранил утро 07:30 и цель 40; уроки не тронуты (null — как было)',
    s1.morning_at === '07:30:00' && s1.reps_default === 40 && s1.lesson_sun === '18:00:00' && s1.lesson_thu === '21:00:00');
  ok('AC-7: настройки остались в БД', (await one(`select reps_default from gyms where id = $1`, [g1.id])).reps_default === 40);
  ok('AC-8: цель текущей недели ученика без личной цели → 40',
    (await one(`select reps from week_pages where user_id = $1 and week_start = $2`, [U.st1, cur])).reps === 40);
  ok('AC-15: прошлая неделя сохранила свою цель 30',
    (await one(`select reps from week_pages where user_id = $1 and week_start = $2`, [U.st1, prev])).reps === 30);
  ok('владелец группы тоже меняет настройки', (await ugs(U.owner, g1.id, null, null, '08:00', 30)).rows[0].reps_default === 30);
  await expectCode('AC-42: настройки группы от ученика', 'forbidden', ugs(U.st1, g1.id, null, null, null, 25));
  await expectCode('AC-44: настройки группы от постороннего', 'forbidden', ugs(U.out, g1.id, null, null, null, 25));
  await expectCode('AC-20: настройки группы 1 от владельца группы 2', 'forbidden', ugs(U.owner2, g1.id, null, null, null, 25));
  await expectCode('AC-20: устаз группы 1 — настройки группы 2', 'forbidden', ugs(U.ustaz, g2.id, null, null, null, 25));
  await expectDenied('AC-44: настройки группы от анонима', asAnon(`select update_group_settings($1, null, null, null, 25)`, [g1.id]));
  await expectCode('настройки: цель 0', 'invalid_reps', ugs(U.ustaz, g1.id, null, null, null, 0));
  await expectCode('настройки: цель 201', 'invalid_reps', ugs(U.ustaz, g1.id, null, null, null, 201));
  ok('после отказов настройки прежние', (await one(`select reps_default from gyms where id = $1`, [g1.id])).reps_default === 30);
  // AC-8: урок в четверг сдвинулся — «вовремя» пересчитано, прочтения на месте
  const aEnd = (await one(`select hifz_part_end($1, $2::date, 'A') t`, [g1.id, cur])).t;
  const late = 'cccccccc-0000-4000-8000-000000000001';
  await db.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, on_time) values ($1, $2, $3, 'page', $4, 'A', $5::timestamptz + interval '1 hour', false)`,
    [U.st1, late, g1.id, cur, aEnd]);
  const before = (await one(`select count(*)::int c from readings where gym_id = $1`, [g1.id])).c;
  await ugs(U.ustaz, g1.id, null, '23:00', null, null);
  ok('AC-8: урок Чт 21:00 → 23:00 — прочтение Чт 22:00 стало «вовремя»',
    (await one(`select on_time from readings where user_id = $1 and id = $2`, [U.st1, late])).on_time === true);
  ok('AC-8: число прочтений не изменилось', (await one(`select count(*)::int c from readings where gym_id = $1`, [g1.id])).c === before);
  await ugs(U.ustaz, g1.id, null, '21:00', null, null);
  ok('AC-8: урок обратно 21:00 — снова «не вовремя»',
    (await one(`select on_time from readings where user_id = $1 and id = $2`, [U.st1, late])).on_time === false);
  await db.query(`delete from readings where user_id = $1 and id = $2`, [U.st1, late]);

  // ----- group_students (AC-10, AC-11) -----
  const gs = async (who, gym = g1.id) => (await as(who, `select group_students($1) r`, [gym])).rows[0].r;
  const list = await gs(U.ustaz);
  const byId = Object.fromEntries(list.map((x) => [x.user_id, x]));
  ok(`group_students: только ученики группы 1 (${list.length})`, Boolean(byId[U.st1] && byId[U.st2] && byId[U.st3] && byId[U.st5])
    && !byId[U.st4] && !byId[U.ustaz] && !byId[U.owner]);
  ok('AC-11: ученик без страницы — assigned = false', byId[U.st2].assigned === false && byId[U.st2].page_a === null);
  const sw1 = (await as(U.st1, `select student_week() r`)).rows[0].r;
  ok(`AC-10: счётчики совпадают с неделей ученика (A ${byId[U.st1].parts.A.count}, B ${byId[U.st1].parts.B.count})`,
    byId[U.st1].page_a === 64 && byId[U.st1].page_b === 65 && byId[U.st1].reps === 30 && byId[U.st1].name === 'st1'
    && byId[U.st1].parts.A.count === sw1.parts.A.count && byId[U.st1].parts.B.count === sw1.parts.B.count
    && byId[U.st1].parts.A.today === sw1.parts.A.today && byId[U.st1].parts.A.to === sw1.parts.A.to && byId[U.st1].week_start === cur);
  ok('group_students: владелец группы видит список', (await gs(U.owner)).length === list.length);
  await as(U.st1, `update profiles set display_name = 'Айбек' where id = auth.uid()`);
  ok('edit-name: новое имя ученика сразу в group_students', (await gs(U.ustaz)).find((x) => x.user_id === U.st1)?.name === 'Айбек');
  await db.query(`update profiles set display_name = 'st1' where id = $1`, [U.st1]);
  await expectCode('AC-42: group_students от ученика', 'forbidden', gs(U.st1));
  await expectCode('AC-44: group_students от постороннего', 'forbidden', gs(U.out));
  await expectCode('AC-20: group_students группы 1 от владельца группы 2', 'forbidden', gs(U.owner2));
  await expectCode('AC-20: устаз группы 1 — список группы 2', 'forbidden', gs(U.ustaz, g2.id));
  await expectDenied('AC-44: group_students от анонима', asAnon(`select group_students($1)`, [g1.id]));
  ok('owner2 видит только своих учеников', (await gs(U.owner2, g2.id)).map((x) => x.user_id).join() === U.st4);

  // ----- assign_page (AC-13, AC-14, AC-30) -----
  // Страница группы (миграция 23): у всех сразу, у st1 (64) — совпадает с его прежней
  const sg = (await as(U.ustaz, `select set_group_page($1, 64) r`, [g1.id])).rows[0].r;
  ok('AC-13 (изменено): страница группы 64 · 65', sg.assigned === true && sg.page_a === 64 && sg.page_b === 65 && sg.week_start === cur);
  ok('AC-11 (изменено): ученик без своей страницы сразу на странице группы', (await as(U.st2, `select student_week() r`)).rows[0].r.page_a === 64);
  const ap = (who, user, page, gym = g1.id) => as(who, `select * from assign_page($1, $2, $3)`, [gym, user, page]);
  const a604 = (await ap(U.ustaz, U.st2, 604)).rows[0];
  ok('AC-13: личная стр. 604 → A = 604, B = 1, исключение недели', a604.page_a === 604 && a604.page_b === 1 && a604.auto === false
    && a604.personal === true && a604.set_by === U.ustaz && a604.reps === 30
    && (await one(`select count(*)::int c from week_pages where user_id = $1 and week_start = $2 and page_a = 604`, [U.st2, cur])).c === 1);
  ok('AC-13: ученик сразу видит свою страницу', (await as(U.st2, `select student_week() r`)).rows[0].r.page_a === 604);
  ok('AC-13 (изменено): следующая неделя — снова по группе (64 + 2 = 66)',
    (await one(`select (ensure_week($1, $2, $3::date)).page_a a`, [g1.id, U.st2, addDays(cur, 7)])).a === 66);
  const st1Count = (await one(`select count(*)::int c from readings where user_id = $1 and week_start = $2 and undone_at is null`, [U.st1, cur])).c;
  const a100 = (await ap(U.owner, U.st1, 100)).rows[0];
  ok('AC-13: владелец группы тоже назначает; прочтения текущей недели на месте',
    a100.page_a === 100 && a100.page_b === 101
    && (await one(`select count(*)::int c from readings where user_id = $1 and week_start = $2 and undone_at is null`, [U.st1, cur])).c === st1Count
    && (await as(U.st1, `select student_week() r`)).rows[0].r.parts.A.count === sw1.parts.A.count);
  await expectCode('AC-30: ученик назначает себе страницу', 'forbidden', ap(U.st1, U.st1, 5));
  await expectCode('AC-42: ученик назначает страницу одногруппнику', 'forbidden', ap(U.st1, U.st2, 5));
  await expectCode('AC-20: устаз группы 1 — ученику группы 2 (через свою группу)', 'forbidden', ap(U.ustaz, U.st4, 5));
  await expectCode('AC-20: устаз группы 1 — ученику группы 2 (через группу 2)', 'forbidden', ap(U.ustaz, U.st4, 5, g2.id));
  await expectCode('AC-20: владелец группы 2 — ученику группы 1', 'forbidden', ap(U.owner2, U.st1, 5));
  await expectCode('AC-44: посторонний назначает страницу', 'forbidden', ap(U.out, U.st1, 5));
  await expectDenied('AC-44: assign_page от анонима', asAnon(`select assign_page($1, $2, 5)`, [g1.id, U.st1]));
  await expectCode('assign_page: устазу (решение 8)', 'not_a_student', ap(U.owner, U.ustaz, 5));
  await expectCode('assign_page: стр. 0', 'invalid_page', ap(U.ustaz, U.st1, 0));
  await expectCode('assign_page: стр. 605', 'invalid_page', ap(U.ustaz, U.st1, 605));
  ok('после отказов страница st1 прежняя (100)', (await one(`select page_a from week_pages where user_id = $1 and week_start = $2`, [U.st1, cur])).page_a === 100);

  // ----- set_student_reps (AC-15, AC-30) -----
  const sr = (who, user, reps, gym = g1.id) => as(who, `select set_student_reps($1, $2, $3)`, [gym, user, reps]);
  await sr(U.ustaz, U.st1, 50);
  ok('AC-15: личная цель 50 — с текущей недели', (await as(U.st1, `select student_week() r`)).rows[0].r.reps === 50
    && (await one(`select reps from student_settings where user_id = $1`, [U.st1])).reps === 50);
  ok('AC-15: прошлая неделя считается по прежней цели 30', (await one(`select reps from week_pages where user_id = $1 and week_start = $2`, [U.st1, prev])).reps === 30);
  await ugs(U.ustaz, g1.id, null, null, null, 35);
  ok('AC-15: смена цели группы не трогает личную цель', (await one(`select reps from week_pages where user_id = $1 and week_start = $2`, [U.st1, cur])).reps === 50
    && (await one(`select reps from week_pages where user_id = $1 and week_start = $2`, [U.st2, cur])).reps === 35);
  ok('group_students: личная цель видна устазу', (await gs(U.ustaz)).find((x) => x.user_id === U.st1).personal_reps === 50);
  await sr(U.owner, U.st1, null);
  ok('AC-15: «Как у группы» → цель группы (35)', (await as(U.st1, `select student_week() r`)).rows[0].r.reps === 35
    && (await one(`select reps from student_settings where user_id = $1`, [U.st1])).reps === null);
  await ugs(U.ustaz, g1.id, null, null, null, 30);
  await expectCode('AC-30: ученик меняет себе цель', 'forbidden', sr(U.st1, U.st1, 5));
  await expectCode('AC-44: цель от постороннего', 'forbidden', sr(U.out, U.st1, 5));
  await expectCode('AC-20: цель от владельца группы 2', 'forbidden', sr(U.owner2, U.st1, 5));
  await expectCode('AC-20: устаз — цель ученику группы 2', 'forbidden', sr(U.ustaz, U.st4, 5));
  await expectDenied('AC-44: цель от анонима', asAnon(`select set_student_reps($1, $2, 5)`, [g1.id, U.st1]));
  await expectCode('цель 0', 'invalid_reps', sr(U.ustaz, U.st1, 0));
  await expectCode('цель 201', 'invalid_reps', sr(U.ustaz, U.st1, 201));
  await expectCode('цель устазу', 'not_a_student', sr(U.owner, U.ustaz, 10));
  await expectErr('student_settings: запись в обход RPC запрещена', as(U.st1, `insert into student_settings (gym_id, user_id, reps) values ($1, $2, 1)`, [g1.id, U.st1]));

  // ----- set_part_verdict (AC-16, AC-16a) -----
  // У st5 строка текущей недели уже есть (страница группы, записана group_students / update_group_settings) — перезаписать
  await db.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 10, 11, 30), ($1, $2, $4, 12, 13, 30)
    on conflict (gym_id, user_id, week_start) do update set page_a = excluded.page_a, page_b = excluded.page_b`, [g1.id, U.st5, prev, cur]);
  const pv = (who, week, part, passed, comment = null, user = U.st5, gym = g1.id) =>
    as(who, `select * from set_part_verdict($1, $2, $3::date, $4, $5, $6)`, [gym, user, week, part, passed, comment]);
  const pages = async (w = cur) => { const x = await one(`select page_a, page_b from week_pages where user_id = $1 and week_start = $2`, [U.st5, w]); return `${x.page_a}·${x.page_b}`; };
  const v1 = (await pv(U.ustaz, prev, 'A', false, '  Повтори аят 5  ')).rows[0];
  ok('AC-16: «Не сдал» у A с комментарием (обрезан)', v1.a_passed === false && v1.a_comment === 'Повтори аят 5' && v1.verdict_by === U.ustaz);
  ok(`AC-16a (изменено): после «Не сдал» страница следующей недели не меняется (${await pages()})`, await pages() === '12·13');
  await pv(U.ustaz, prev, 'A', true);
  ok(`AC-16a (изменено): смена на «Сдал» — страницы те же (${await pages()}), комментарий снят`, await pages() === '12·13'
    && (await one(`select a_comment from week_pages where user_id = $1 and week_start = $2`, [U.st5, prev])).a_comment === null);
  await pv(U.owner, prev, 'B', false, 'Таджвид');
  ok('AC-16a (изменено): «Не сдал» у B (владелец группы) — страницы те же', await pages() === '12·13');
  await pv(U.ustaz, prev, 'B', null);
  const wk5 = (await as(U.st5, `select a_passed, b_passed, a_comment from week_pages where week_start = $1`, [prev])).rows[0];
  ok('AC-16: ученик видит свою отметку', wk5.a_passed === true && wk5.b_passed === null);
  await pv(U.ustaz, cur, 'A', true, 'Мааша Аллах');
  const sw5 = (await as(U.st5, `select student_week() r`)).rows[0].r;
  ok('AC-16: отметка текущей недели — в неделе ученика (чип и комментарий)', sw5.verdicts.a_passed === true && sw5.verdicts.a_comment === 'Мааша Аллах');
  await pv(U.ustaz, cur, 'B', false);
  ok('AC-16a (изменено): «Не сдал» текущей недели — следующая неделя по группе (64 + 2 = 66)',
    (await one(`select (ensure_week($1, $2, $3::date)).page_a a`, [g1.id, U.st5, addDays(cur, 7)])).a === 66);
  await pv(U.ustaz, cur, 'B', true);
  await db.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 8, 9, 30)`, [g1.id, U.st5, addDays(cur, -14)]);
  await expectCode('AC-16: неделя W−2 — отметка закрыта', 'verdict_closed', pv(U.ustaz, addDays(cur, -14), 'A', true));
  await expectCode('сдача будущей недели', 'no_page', pv(U.ustaz, addDays(cur, 7), 'A', true));
  // st6 — вступил позже: строк нет, но у группы страница есть — отметка ставится сразу
  U.st6 = 'bbbbbbbb-0000-4000-8000-000000000006';
  await db.query(`insert into auth.users values ($1)`, [U.st6]);
  await db.query(`insert into profiles (id, tg_id, display_name) values ($1, 1012, 'st6')`, [U.st6]);
  await as(U.st6, `select * from join_group($1)`, [g1.invite_code]);
  const v6 = (await pv(U.ustaz, cur, 'A', true, null, U.st6)).rows[0];
  ok('сдача у вступившего позже — по странице группы', v6.a_passed === true && v6.page_a === 64);
  await expectCode('сдача без назначенной страницы (у группы 2 страницы нет)', 'no_page', pv(U.owner2, cur, 'A', true, null, U.st4, g2.id));
  await expectCode('сдача: часть C', 'invalid_part', pv(U.ustaz, prev, 'C', true));
  await expectCode('сдача: комментарий 301 символ', 'comment_too_long', pv(U.ustaz, prev, 'A', true, 'я'.repeat(301)));
  ok('сдача: комментарий 300 символов принят', (await pv(U.ustaz, prev, 'A', true, 'я'.repeat(300))).rows[0].a_comment.length === 300);
  await expectCode('AC-42: ученик ставит себе «Сдал»', 'forbidden', pv(U.st5, prev, 'A', true));
  await expectCode('AC-42: ученик ставит отметку одногруппнику', 'forbidden', pv(U.st1, prev, 'A', true));
  await expectCode('AC-44: сдача от постороннего', 'forbidden', pv(U.out, prev, 'A', true));
  await expectCode('AC-20: сдача от владельца группы 2', 'forbidden', pv(U.owner2, prev, 'A', true));
  await expectCode('AC-20: устаз — сдача ученика группы 2', 'forbidden', pv(U.ustaz, prev, 'A', true, null, U.st4));
  await expectDenied('AC-44: сдача от анонима', asAnon(`select set_part_verdict($1, $2, $3::date, 'A', true, null)`, [g1.id, U.st5, prev]));
  await expectCode('сдача устаза (решение 8)', 'not_a_student', pv(U.owner, prev, 'A', true, null, U.ustaz));
  const upd = await as(U.st5, `update week_pages set a_passed = true, page_a = 1 where user_id = auth.uid()`).catch((e) => e);
  ok('week_pages: ученик не правит отметку и страницу в обход RPC', upd instanceof Error || upd.affectedRows === 0);

  // ----- AC-19, AC-43: устаз не читает за ученика -----
  const op = { id: 'cccccccc-0000-4000-8000-000000000002', op: 'add', kind: 'page', week: cur, part: 'A', at: Date.now() };
  await expectCode('AC-19/43: sync_reps от устаза (параметра ученика нет)', 'forbidden', as(U.ustaz, `select sync_reps($1::jsonb)`, [JSON.stringify([op])]));
  await expectCode('AC-43: устаз не меняет роли', 'forbidden', as(U.ustaz, `select set_member_role($1, $2, 'ustaz')`, [g1.id, U.st5]));
  await expectErr('AC-19: устаз не пишет прочтения в обход RPC',
    as(U.ustaz, `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, gen_random_uuid(), $2, 'page', $3, 'A', now())`, [U.st5, g1.id, cur]));

  // Метрика 4 спеки: открытие карточки ученика — событие от своего имени
  await as(U.ustaz, `insert into analytics_events (user_id, name, props) values (auth.uid(), 'student_card_open', $1::jsonb)`, [JSON.stringify({ student: U.st5 })]);
  ok('analytics: устаз пишет student_card_open', (await one(`select count(*)::int c from analytics_events where name = 'student_card_open' and user_id = $1`, [U.ustaz])).c === 1);
  await expectErr('analytics: от чужого имени запрещено', as(U.ustaz, `insert into analytics_events (user_id, name) values ($1, 'student_card_open')`, [U.st1]));
}

// ===== Этап 3 =====
console.log('\n===== Этап 3: ошибки и замечания на словах =====');
{
  for (const f of ['mark_word', 'set_mark_fixed', 'delete_mark', 'notify_student']) {
    const sd = await one(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  ok('RLS включена на word_marks', (await one(`select relrowsecurity r from pg_class where oid = 'public.word_marks'::regclass`)).r === true);
  await expectDenied('notify_student недоступна устазу', as(U.ustaz, `select notify_student($1, 'x', null, 'a', 'b')`, [U.st1]));

  const mw = (who, user, key, page, word, note, goal = null) =>
    as(who, `select * from mark_word($1, $2, $3, $4, $5, $6)`, [user, key, page, word, note, goal]);
  const fx = (who, id, v) => as(who, `select * from set_mark_fixed($1, $2)`, [id, v]);
  const dm = (who, id) => as(who, `select delete_mark($1)`, [id]);
  const notes = async (u) => (await db.query(`select text, ref from notifications where user_id = $1 and kind = 'hifz_remark' order by id`, [u])).rows;
  const W = 'كَلِمَة';
  await db.query(`update profiles set lang = 'ru', notify = true where id in ($1, $2)`, [U.st1, U.st2]);  // этап 0 ставил st1 lang = ky

  // ----- Ученик (AC-32) -----
  const s1 = (await mw(U.st1, U.st1, '67:5:2', 562, W, '  путаю огласовку  ')).rows[0];
  ok('AC-32: ученик отметил своё слово (author student, заметка обрезана, открыта)',
    s1.author === 'student' && s1.author_id === U.st1 && s1.note === 'путаю огласовку' && s1.fixed === false && s1.gym_id === g1.id);
  ok('AC-40a: своя отметка ученика — без уведомления', (await notes(U.st1)).length === 0);
  const s1b = (await mw(U.st1, null, '67:5:2', 562, W, 'новая заметка')).rows[0];
  ok('AC-32: ученик правит свою заметку (p_user = null — себе), строка та же', s1b.id === s1.id && s1b.note === 'новая заметка'
    && (await one(`select count(*)::int c from word_marks where user_id = $1`, [U.st1])).c === 1);
  await expectCode('AC-42: ученик отмечает слово одногруппнику', 'forbidden', mw(U.st1, U.st2, '67:5:3', 562, W, ''));
  await expectCode('AC-44: посторонний отмечает слово ученику', 'forbidden', mw(U.out, U.st1, '67:5:3', 562, W, ''));
  await expectCode('посторонний «себе» (не ученик группы)', 'forbidden', mw(U.out, U.out, '67:5:3', 562, W, ''));
  await expectCode('AC-20: устаз группы 1 — ученику группы 2', 'forbidden', mw(U.ustaz, U.st4, '67:5:3', 562, W, ''));
  await expectCode('AC-20: владелец группы 2 — ученику группы 1', 'forbidden', mw(U.owner2, U.st1, '67:5:3', 562, W, ''));
  await expectCode('устаз «себе» (у staff нет ошибок)', 'forbidden', mw(U.ustaz, U.ustaz, '67:5:3', 562, W, ''));
  await expectDenied('AC-44: mark_word от анонима', asAnon(`select mark_word($1, '67:5:3', 562, 'x', '')`, [U.st1]));
  await expectCode('неверный word_key (буквы)', 'invalid_word', mw(U.st1, U.st1, '67:a:1', 562, W, ''));
  await expectCode('неверный word_key (сура 115)', 'invalid_word', mw(U.st1, U.st1, '115:1:1', 562, W, ''));
  await expectCode('неверный word_key (аят 31 в Аль-Мульк)', 'invalid_word', mw(U.st1, U.st1, '67:31:1', 562, W, ''));
  await expectCode('неверный word_key (слово 0 — номер аята)', 'invalid_word', mw(U.st1, U.st1, '67:5:0', 562, W, ''));
  await expectCode('ключ с ведущими нулями (ревью этапа 3, м2)', 'invalid_word', mw(U.st1, U.st1, '067:05:2', 562, W, ''));
  await expectCode('номер слова больше 300', 'invalid_word', mw(U.st1, U.st1, '67:5:301', 562, W, ''));
  await expectCode('пустое слово', 'invalid_word', mw(U.st1, U.st1, '67:5:3', 562, '  ', ''));
  await expectCode('страница не той суры', 'invalid_page', mw(U.st1, U.st1, '67:5:3', 100, W, ''));
  await expectCode('страница 605', 'invalid_page', mw(U.st1, U.st1, '114:1:1', 605, W, ''));
  ok('последняя сура — до стр. 604', (await mw(U.st1, U.st1, '114:1:1', 604, W, '')).rows[0].page === 604);
  await expectCode('заметка 1001 символ', 'note_too_long', mw(U.st1, U.st1, '67:5:3', 562, W, 'я'.repeat(1001)));
  await expectCode('несуществующий фрагмент', 'invalid_goal', mw(U.st1, U.st1, '67:5:3', 562, W, '', '00000000-0000-4000-8000-000000000001'));
  ok('после отказов у st1 две отметки, у st2 ни одной',
    (await one(`select count(*)::int c from word_marks where user_id = $1`, [U.st1])).c === 2
    && (await one(`select count(*)::int c from word_marks where user_id = $1`, [U.st2])).c === 0);

  // ----- Устаз (AC-17, AC-18, AC-40a) -----
  const u1 = (await mw(U.ustaz, U.st1, '67:6:1', 562, W, 'Тафхим буквы ра')).rows[0];
  ok('AC-17: устаз отметил слово ученика (author ustaz)', u1.author === 'ustaz' && u1.author_id === U.ustaz && u1.user_id === U.st1 && !u1.fixed);
  let n1 = await notes(U.st1);
  ok(`AC-40a: 1 уведомление hifz_remark: «${n1[0]?.text}»`, n1.length === 1
    && n1[0].text === '✍️ Устаз оставил замечание: Аль-Мульк 67:6 — «Тафхим буквы ра»' && n1[0].ref === u1.id);
  await mw(U.ustaz, U.st1, '67:6:1', 562, W, 'Тафхим буквы ра, аят 6');
  ok('AC-40a: правка замечания — уведомлений по-прежнему 1', (await notes(U.st1)).length === 1
    && (await one(`select note from word_marks where id = $1`, [u1.id])).note === 'Тафхим буквы ра, аят 6');
  await mw(U.owner, U.st1, '67:7:1', 562, W, '  ');
  n1 = await notes(U.st1);
  ok(`AC-40a: пустая заметка (владелец группы) → «отмечено слово»: «${n1[1]?.text}»`, n1.length === 2
    && n1[1].text === '✍️ Устаз оставил замечание: Аль-Мульк 67:7 — отмечено слово');
  // Поверх отметки ученика: без изменения текста — ничего; с текстом — замечание устаза и сообщение
  const same = (await mw(U.ustaz, U.st1, '67:5:2', 562, W, 'новая заметка')).rows[0];
  ok('AC-18: устаз сохранил отметку ученика без правки — она остаётся отметкой ученика', same.author === 'student' && (await notes(U.st1)).length === 2);
  await fx(U.st1, s1.id, true);
  const over = (await mw(U.ustaz, U.st1, '67:5:2', 562, W, 'Да, мадд 4 счёта')).rows[0];
  ok('AC-18/40a: устаз впервые написал поверх — замечание устаза, снова открыто, +1 уведомление',
    over.id === s1.id && over.author === 'ustaz' && over.fixed === false && over.fixed_at === null && (await notes(U.st1)).length === 3);
  await expectCode('AC-32: ученик правит замечание устаза', 'forbidden', mw(U.st1, U.st1, '67:5:2', 562, W, 'моё'));
  ok('…и заметка устаза не изменилась', (await one(`select note from word_marks where id = $1`, [s1.id])).note === 'Да, мадд 4 счёта');
  // notify = false и язык ky
  await db.query(`update profiles set notify = false where id = $1`, [U.st2]);
  await mw(U.ustaz, U.st2, '1:2:1', 1, 'ٱلۡحَمۡدُ', 'x');
  ok('AC-41: при notify = false уведомления нет', (await notes(U.st2)).length === 0);
  await db.query(`update profiles set notify = true, lang = 'ky' where id = $1`, [U.st2]);
  await mw(U.ustaz, U.st2, '1:2:2', 1, 'لِلَّهِ', '');
  const n2 = await notes(U.st2);
  ok(`AC-37/40a: ученику с lang = ky — текст ky: «${n2[0]?.text}»`, n2.length === 1 && n2[0].text === '✍️ Устаз эскертүү калтырды: Аль-Фатиха 1:2 — сөз белгиленди');
  await db.query(`update profiles set lang = 'ru' where id = $1`, [U.st2]);
  ok('тексты уведомлений без TopTeam и WOD', (await one(`select count(*)::int c from notifications where kind = 'hifz_remark' and (text ilike '%topteam%' or text ilike '%wod%')`)).c === 0);
  await expectCode('AC-20: ustaz группы 2 нет — owner2 правит отметку ученика группы 1', 'forbidden', mw(U.owner2, U.st1, '67:6:1', 562, W, 'x'));

  // ----- «Исправлено» / «Вернуть» (AC-18, AC-32, AC-33) -----
  const f1 = (await fx(U.st1, u1.id, true)).rows[0];
  ok('AC-32: ученик ставит «Исправлено» на замечании устаза', f1.fixed === true && f1.fixed_at !== null && f1.author === 'ustaz');
  const f2 = (await fx(U.ustaz, u1.id, false)).rows[0];
  ok('AC-18: устаз «Вернуть»', f2.fixed === false && f2.fixed_at === null);
  ok('AC-18: владелец группы — «Исправлено»', (await fx(U.owner, u1.id, true)).rows[0].fixed === true);
  await fx(U.st1, u1.id, false);
  await expectCode('AC-42: одногруппник ставит «Исправлено»', 'forbidden', fx(U.st2, u1.id, true));
  await expectCode('AC-44: посторонний ставит «Исправлено»', 'forbidden', fx(U.out, u1.id, true));
  await expectCode('AC-20: владелец группы 2 ставит «Исправлено»', 'forbidden', fx(U.owner2, u1.id, true));
  await expectCode('нет такой отметки', 'forbidden', fx(U.ustaz, '00000000-0000-4000-8000-0000000000ff', true));
  await expectDenied('AC-44: set_mark_fixed от анонима', asAnon(`select set_mark_fixed($1, true)`, [u1.id]));
  ok('после отказов замечание открыто', (await one(`select fixed from word_marks where id = $1`, [u1.id])).fixed === false);

  // ----- group_students: open_marks (AC-10) -----
  const om = async () => Object.fromEntries((await as(U.ustaz, `select group_students($1) r`, [g1.id])).rows[0].r.map((x) => [x.user_id, x.open_marks]));
  let o = await om();
  ok(`AC-10: открытые ошибки в списке учеников (st1 ${o[U.st1]}, st2 ${o[U.st2]}, st3 ${o[U.st3]})`, o[U.st1] === 4 && o[U.st2] === 2 && o[U.st3] === 0);
  await fx(U.st1, u1.id, true);
  o = await om();
  ok('AC-33: «Исправлено» уменьшает число открытых', o[U.st1] === 3);

  // ----- RLS (AC-18, AC-42, AC-44, AC-45) -----
  const vis = async (who, user) => (await as(who, `select count(*)::int c from word_marks where user_id = $1`, [user])).rows[0].c;
  ok('AC-18: устаз видит все ошибки ученика — свои и ученика (4)', await vis(U.ustaz, U.st1) === 4);
  ok('ученик видит свои (4)', await vis(U.st1, U.st1) === 4);
  ok('AC-42: st1 не видит метки st2', await vis(U.st1, U.st2) === 0);
  ok('AC-44: посторонний не видит меток', (await as(U.out, `select count(*)::int c from word_marks`)).rows[0].c === 0);
  ok('AC-20: владелец группы 2 не видит меток группы 1', (await as(U.owner2, `select count(*)::int c from word_marks`)).rows[0].c === 0);
  ok('AC-44: аноним не видит меток', await asAnon(`select count(*)::int c from word_marks`).then(r => r.rows[0].c === 0, e => /permission denied/.test(e.message)));
  await expectErr('word_marks: запись в обход RPC запрещена', as(U.st1, `insert into word_marks (gym_id, user_id, word_key, page, word, author) values ($1, $2, '67:9:1', 562, 'x', 'ustaz')`, [g1.id, U.st1]));
  const up = await as(U.st1, `update word_marks set note = 'взлом', author = 'student' where user_id = auth.uid()`).catch((e) => e);
  ok('word_marks: ученик не правит замечание в обход RPC', up instanceof Error || up.affectedRows === 0);
  ok('уведомления не видны ученику', (await as(U.st1, `select count(*)::int c from notifications`)).rows[0].c === 0);

  // ----- Удаление (AC-18, AC-32) -----
  await expectCode('AC-32: ученик удаляет замечание устаза', 'forbidden', dm(U.st1, u1.id));
  await expectCode('AC-42: одногруппник удаляет чужую отметку', 'forbidden', dm(U.st2, s1.id));
  await expectCode('AC-44: посторонний удаляет отметку', 'forbidden', dm(U.out, u1.id));
  await expectCode('AC-20: владелец группы 2 удаляет отметку', 'forbidden', dm(U.owner2, u1.id));
  await expectDenied('AC-44: delete_mark от анонима', asAnon(`select delete_mark($1)`, [u1.id]));
  const own = (await mw(U.st1, U.st1, '67:8:1', 562, W, '')).rows[0];
  await dm(U.st1, own.id);
  ok('AC-32: ученик удаляет свою отметку', (await one(`select count(*)::int c from word_marks where id = $1`, [own.id])).c === 0);
  const own2 = (await mw(U.st1, U.st1, '67:8:2', 562, W, 'моя')).rows[0];
  await dm(U.ustaz, own2.id);
  ok('AC-18: устаз удаляет отметку ученика', (await one(`select count(*)::int c from word_marks where id = $1`, [own2.id])).c === 0);
  await dm(U.ustaz, u1.id);
  ok('AC-18: устаз удаляет своё замечание', (await one(`select count(*)::int c from word_marks where id = $1`, [u1.id])).c === 0);

  // ----- AC-45: удалённый из группы -----
  await as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.st3]);
  await expectCode('AC-45: устаз отмечает слово удалённому ученику', 'forbidden', mw(U.ustaz, U.st3, '67:5:2', 562, W, ''));
  await expectCode('AC-45: удалённый отмечает себе', 'forbidden', mw(U.st3, U.st3, '67:5:2', 562, W, ''));
  await as(U.st3, `select * from join_group($1)`, [g1.invite_code]);
  ok('AC-45: вернулся — снова может отмечать', (await mw(U.st3, U.st3, '67:5:2', 562, W, '')).rows[0].user_id === U.st3);
  const k = (await one(`select id from word_marks where user_id = $1`, [U.st3])).id;
  await as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.st3]);
  ok('AC-45: метки удалённого не удалены, но не видны ни ему, ни устазу',
    (await one(`select count(*)::int c from word_marks where id = $1`, [k])).c === 1 && await vis(U.ustaz, U.st3) === 0 && await vis(U.st3, U.st3) === 0);
  await expectCode('AC-45: устаз не ставит «Исправлено» удалённому', 'forbidden', fx(U.ustaz, k, true));
  await as(U.st3, `select * from join_group($1)`, [g1.invite_code]);

  // ----- Исправления по ревью этапов 1–2 (миграция 16) -----
  const cur = (await one(`select hifz_week_at($1, now())::text w`, [g1.id])).w;
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  // set_part_verdict: дата не-воскресенья → bad_week (ревью этапа 2, м1)
  await expectCode('set_part_verdict: неделя со вторника → bad_week', 'bad_week',
    as(U.ustaz, `select * from set_part_verdict($1, $2, $3::date, 'A', true, null)`, [g1.id, U.st5, addDays(cur, 2)]));
  ok('set_part_verdict: воскресенье по-прежнему принимается',
    (await as(U.ustaz, `select * from set_part_verdict($1, $2, $3::date, 'A', true, null)`, [g1.id, U.st5, cur])).rows[0].a_passed === true);
  await expectCode('set_part_verdict: bad_week и у ученика — сначала права', 'forbidden',
    as(U.st5, `select * from set_part_verdict($1, $2, $3::date, 'A', true, null)`, [g1.id, U.st5, addDays(cur, 2)]));
  // sync_reps: 5 проигранных попыток отмены → error, а не ok (ревью этапа 1, м1).
  // Гонку имитирует триггер: update readings не находит строк (как если бы параллельная отмена успела раньше).
  const addOp = { id: 'cccccccc-0000-4000-8000-0000000000a1', op: 'add', kind: 'page', week: cur, part: 'A', at: Date.now() - 60_000 };
  const r1 = (await as(U.st1, `select sync_reps($1::jsonb) r`, [JSON.stringify([addOp])])).rows[0].r;
  ok(`sync_reps: прочтение добавлено (${r1.results[0].status})`, r1.results[0].status === 'ok');
  await db.exec(`create function test_skip_upd() returns trigger language plpgsql as $$ begin return null; end $$;
                 create trigger test_skip before update on readings for each row execute function test_skip_upd();`);
  const undoOp = { id: 'cccccccc-0000-4000-8000-0000000000a2', op: 'undo', kind: 'page', week: cur, part: 'A', at: Date.now() };
  const r2 = (await as(U.st1, `select sync_reps($1::jsonb) r`, [JSON.stringify([undoOp])])).rows[0].r;
  await db.exec(`drop trigger test_skip on readings; drop function test_skip_upd();`);
  ok(`sync_reps: отмена проиграла все 5 попыток → ${r2.results[0].status}`, r2.results[0].status === 'error'
    && r2.counts.A === r1.counts.A);
  const r3 = (await as(U.st1, `select sync_reps($1::jsonb) r`, [JSON.stringify([undoOp])])).rows[0].r;
  ok(`sync_reps: повтор той же отмены без гонки → ${r3.results[0].status}, счётчик −1`, r3.results[0].status === 'ok' && r3.counts.A === r1.counts.A - 1);
}

// ===== Этап 4 =====
console.log('\n===== Этап 4: заучивание — цели хифза =====');
{
  for (const f of ['save_goal', 'delete_goal', 'set_goal_ready', 'set_goal_verdict', 'set_goal_note', 'student_goals', 'goal_detail',
                   'hifz_next_lesson', 'hifz_goal_label', 'hifz_goal_json']) {
    const sd = await one(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  ok('RLS включена на hifz_goals', (await one(`select relrowsecurity r from pg_class where oid = 'public.hifz_goals'::regclass`)).r === true);
  await expectDenied('hifz_next_lesson недоступна ученику', as(U.st1, `select hifz_next_lesson($1, now())`, [g1.id]));
  await expectDenied('hifz_goal_json недоступна ученику', as(U.st1, `select hifz_goal_json(g) from hifz_goals g`));

  // st7 — ученик для заучивания, st8 — для итогов (AC-61)
  U.st7 = 'bbbbbbbb-0000-4000-8000-000000000007'; U.st8 = 'bbbbbbbb-0000-4000-8000-000000000008';
  for (const [k, id, tg] of [['st7', U.st7, 1013], ['st8', U.st8, 1014]]) {
    await db.query(`insert into auth.users values ($1)`, [id]);
    await db.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, tg, k]);
    await as(id, `select * from join_group($1)`, [g1.invite_code]);
  }
  const today = (await one(`select bishkek_today()::text d`)).d;
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const due = addDays(today, 3);
  const sg = (who, id, user, surah, from, to, d = due, reps = null) =>
    as(who, `select * from save_goal($1, $2, $3, $4, $5, $6::date, $7)`, [id, user, surah, from, to, d, reps]);
  const goals = async (u) => (await one(`select count(*)::int c from hifz_goals where user_id = $1`, [u])).c;
  const notes = async (u, kind) => (await db.query(`select text, ref from notifications where user_id = $1 and kind = $2 order by id`, [u, kind])).rows;

  // ----- AC-50, AC-51: создание и проверки -----
  const g7 = (await sg(U.st7, null, null, 67, 10, 20, due, 20)).rows[0];
  ok('AC-50: ученик создал фрагмент Аль-Мульк 10–20 себе — «В работе», не от устаза',
    g7.user_id === U.st7 && g7.gym_id === g1.id && g7.status === 'active' && g7.by_ustaz === false && g7.reps_target === 20 && g7.created_by === U.st7);
  const nl = (await one(`select hifz_next_lesson($1, now())::text d`, [g1.id])).d;
  const gDef = (await sg(U.st7, null, U.st7, 67, 1, 5, null)).rows[0];
  ok(`AC-50: срок по умолчанию — ближайший урок (${nl})`, (await one(`select due_date::text d from hifz_goals where id = $1`, [gDef.id])).d === nl);
  const n0 = await goals(U.st7);
  try { await sg(U.st7, null, null, 67, 10, 31); ok('AC-51: 10–31 → invalid_ayah', false); }
  catch (e) { ok(`AC-51: Аль-Мульк 10–31 → ${e.message}, detail ${e.detail}`, e.message === 'invalid_ayah' && e.detail === '30'); }
  await expectCode('AC-51: 20–10', 'invalid_range', sg(U.st7, null, null, 67, 20, 10));
  await expectCode('AC-51: «с» = 0', 'invalid_ayah', sg(U.st7, null, null, 67, 0, 5));
  await expectCode('AC-51: срок вчера', 'invalid_due', sg(U.st7, null, null, 67, 1, 3, addDays(today, -1)));
  await expectCode('срок дальше 60 дней', 'invalid_due', sg(U.st7, null, null, 67, 1, 3, addDays(today, 61)));
  ok('срок ровно +60 дней принимается', (await sg(U.st7, null, null, 1, 1, 7, addDays(today, 60))).rows[0].surah === 1);
  await expectCode('сура 115', 'invalid_surah', sg(U.st7, null, null, 115, 1, 3));
  await expectCode('повторений 0', 'invalid_reps', sg(U.st7, null, null, 67, 1, 3, due, 0));
  await expectCode('повторений 201', 'invalid_reps', sg(U.st7, null, null, 67, 1, 3, due, 201));
  ok('AC-51: при ошибках строк не прибавилось', await goals(U.st7) === n0 + 1);

  // ----- AC-57, AC-60: запреты -----
  await expectCode('AC-57: ученик создаёт фрагмент одногруппнику', 'forbidden', sg(U.st1, null, U.st7, 67, 1, 3));
  await expectCode('AC-44: посторонний создаёт фрагмент ученику', 'forbidden', sg(U.out, null, U.st7, 67, 1, 3));
  await expectCode('посторонний «себе»', 'forbidden', sg(U.out, null, null, 67, 1, 3));
  await expectCode('AC-60: владелец группы 2 — ученику группы 1', 'forbidden', sg(U.owner2, null, U.st7, 67, 1, 3));
  await expectCode('AC-60: устаз группы 1 — ученику группы 2', 'forbidden', sg(U.ustaz, null, U.st4, 67, 1, 3));
  await expectCode('устаз «себе» (у staff нет фрагментов)', 'forbidden', sg(U.ustaz, null, null, 67, 1, 3));
  await expectCode('права раньше проверок: посторонний с неверными аятами', 'forbidden', sg(U.out, null, U.st7, 67, 20, 10));
  await expectDenied('AC-44/60: save_goal от анонима', asAnon(`select save_goal(null, $1, 67, 1, 3, null, null)`, [U.st7]));
  await expectErr('hifz_goals: запись в обход RPC запрещена',
    as(U.st7, `insert into hifz_goals (gym_id, user_id, surah, ayah_from, ayah_to, due_date, by_ustaz) values ($1, $2, 67, 1, 2, current_date, false)`, [g1.id, U.st7]));
  const hack = await as(U.st7, `update hifz_goals set status = 'passed' where user_id = auth.uid()`).catch((e) => e);
  ok('hifz_goals: ученик не ставит себе «Сдал» в обход RPC', hack instanceof Error || hack.affectedRows === 0);

  // ----- AC-58: устаз задаёт, правит, удаляет -----
  const gu = (await sg(U.ustaz, null, U.st7, 78, 1, 16, due)).rows[0];
  ok('AC-58: устаз задал фрагмент — «Поставил устаз»', gu.by_ustaz === true && gu.user_id === U.st7 && gu.created_by === U.ustaz);
  const gu2 = (await sg(U.ustaz, gu.id, null, 78, 1, 20, due, 10)).rows[0];
  ok('AC-58: устаз правит несданный фрагмент', gu2.id === gu.id && gu2.ayah_to === 20 && gu2.reps_target === 10 && gu2.by_ustaz === true);
  const go = (await sg(U.owner, null, U.st7, 112, 1, 4)).rows[0];
  ok('AC-58: владелец группы тоже задаёт фрагмент', go.by_ustaz === true);
  await as(U.owner, `select delete_goal($1)`, [go.id]);
  ok('AC-58: staff удаляет несданный фрагмент', (await one(`select count(*)::int c from hifz_goals where id = $1`, [go.id])).c === 0);

  // ----- AC-56: правка учеником -----
  const e1 = (await sg(U.st7, g7.id, null, 67, 10, 22, due, 25)).rows[0];
  ok('AC-56: ученик правит свой фрагмент (аяты, повторения)', e1.ayah_to === 22 && e1.reps_target === 25 && e1.status === 'active');
  await expectCode('AC-56: ученик правит фрагмент устаза', 'forbidden', sg(U.st7, gu.id, null, 78, 1, 5));
  await expectCode('AC-56: ученик удаляет фрагмент устаза', 'forbidden', as(U.st7, `select delete_goal($1)`, [gu.id]));
  await expectCode('AC-57: одногруппник правит чужой фрагмент', 'forbidden', sg(U.st1, g7.id, null, 67, 1, 3));
  await expectCode('AC-57: одногруппник удаляет чужой фрагмент', 'forbidden', as(U.st1, `select delete_goal($1)`, [g7.id]));
  await expectCode('AC-60: владелец группы 2 удаляет фрагмент', 'forbidden', as(U.owner2, `select delete_goal($1)`, [g7.id]));
  await expectCode('правка: чужой p_user у своего фрагмента', 'forbidden', sg(U.st7, g7.id, U.st1, 67, 1, 3));
  await expectCode('нет такого фрагмента', 'forbidden', sg(U.st7, '00000000-0000-4000-8000-0000000000ee', null, 67, 1, 3));

  // ----- AC-57: чтение -----
  const vis = async (who, user) => (await as(who, `select count(*)::int c from hifz_goals where user_id = $1`, [user])).rows[0].c;
  ok('AC-57: ученик видит свои фрагменты', await vis(U.st7, U.st7) === 4);
  ok('AC-57: одногруппник не видит чужие фрагменты (0 строк)', await vis(U.st1, U.st7) === 0);
  ok('AC-58: устаз видит фрагменты ученика', await vis(U.ustaz, U.st7) === 4);
  ok('AC-60: владелец группы 2 не видит (0 строк)', await vis(U.owner2, U.st7) === 0);
  ok('AC-44: посторонний не видит', (await as(U.out, `select count(*)::int c from hifz_goals`)).rows[0].c === 0);
  ok('AC-44: аноним не видит', await asAnon(`select count(*)::int c from hifz_goals`).then(r => r.rows[0].c === 0, e => /permission denied/.test(e.message)));
  const lst = (await as(U.st7, `select student_goals() r`)).rows[0].r;
  ok(`student_goals: свои фрагменты по сроку (${lst.length}), с названием суры и счётчиками`,
    lst.length === 4 && lst[0].due_date <= lst[1].due_date && lst.find((x) => x.id === g7.id)?.surah_name === 'Аль-Мульк' && lst[0].count === 0);
  ok('student_goals: устаз — своего ученика', (await as(U.ustaz, `select student_goals($1) r`, [U.st7])).rows[0].r.length === 4);
  await expectCode('AC-57: student_goals одногруппника', 'forbidden', as(U.st1, `select student_goals($1)`, [U.st7]));
  await expectCode('AC-60: student_goals от владельца группы 2', 'forbidden', as(U.owner2, `select student_goals($1)`, [U.st7]));
  await expectCode('student_goals устаза', 'not_a_student', as(U.owner, `select student_goals($1)`, [U.ustaz]));
  await expectDenied('student_goals от анонима', asAnon(`select student_goals()`));
  ok('goal_detail: ученик — свой', (await as(U.st7, `select goal_detail($1) r`, [g7.id])).rows[0].r.id === g7.id);
  ok('goal_detail: устаз — фрагмент ученика', (await as(U.ustaz, `select goal_detail($1) r`, [g7.id])).rows[0].r.ayah_to === 22);
  await expectCode('AC-57: goal_detail чужого фрагмента', 'forbidden', as(U.st1, `select goal_detail($1)`, [g7.id]));
  await expectCode('AC-60: goal_detail от постороннего', 'forbidden', as(U.out, `select goal_detail($1)`, [g7.id]));

  // ----- AC-53, AC-54, AC-25: повторения через sync_reps -----
  const gop = (id, op, goal, at = Date.now() - 60_000) => ({ id, op, kind: 'goal', goal, at });
  const sync = (who, ops) => as(who, `select sync_reps($1::jsonb) r`, [JSON.stringify(ops)]).then((r) => r.rows[0].r);
  const wk0 = (await as(U.st7, `select student_week() r`)).rows[0].r;
  const st0 = (await as(U.st7, `select student_stats() r`)).rows[0].r;
  const s1 = await sync(U.st7, [gop('dddddddd-0000-4000-8000-000000000001', 'add', g7.id, Date.now() - 120_000),
                                gop('dddddddd-0000-4000-8000-000000000002', 'add', g7.id, Date.now() - 60_000),
                                gop('dddddddd-0000-4000-8000-000000000003', 'add', g7.id, Date.now() - 60_100)]);
  ok(`AC-53: +1 фрагмента: ok, ok, too_fast (${s1.results.map((x) => x.status)}), counts.goals = ${s1.counts.goals[g7.id]}`,
    s1.results[0].status === 'ok' && s1.results[1].status === 'ok' && s1.results[2].status === 'too_fast' && s1.counts.goals[g7.id] === 2);
  const s2 = await sync(U.st7, [gop('dddddddd-0000-4000-8000-000000000001', 'add', g7.id)]);
  ok('AC-25: повтор той же операции → dup', s2.results[0].status === 'dup' && s2.counts.goals[g7.id] === 2);
  const s3 = await sync(U.st7, [gop('dddddddd-0000-4000-8000-000000000004', 'add', g7.id, Date.now() - 15 * 86_400_000)]);
  ok('AC-26: повторение старше 14 дней → invalid_time', s3.results[0].status === 'invalid_time');
  const wk1 = (await as(U.st7, `select student_week() r`)).rows[0].r;
  const st1s = (await as(U.st7, `select student_stats() r`)).rows[0].r;
  ok('AC-54: повторения фрагмента не входят в счётчики A/B', wk1.parts.A.count === wk0.parts.A.count && wk1.parts.B.count === wk0.parts.B.count);
  ok(`AC-54: …но входят в «Всего повторений» (${st0.total} → ${st1s.total}) и серию (${st1s.streak})`, st1s.total === st0.total + 2 && st1s.streak >= 1);
  const s4 = await sync(U.st7, [gop('dddddddd-0000-4000-8000-000000000005', 'undo', g7.id, Date.now())]);
  ok(`AC-53: отмена повторения фрагмента → ${s4.results[0].status}, осталось ${s4.counts.goals[g7.id]}`, s4.results[0].status === 'ok' && s4.counts.goals[g7.id] === 1);
  ok('goal_detail: count = 1, today = 1', await as(U.st7, `select goal_detail($1) r`, [g7.id]).then((r) => r.rows[0].r.count === 1 && r.rows[0].r.today === 1));
  const s5 = await sync(U.st7, [gop('dddddddd-0000-4000-8000-000000000006', 'add', gu.id)]);
  ok('повторение во фрагменте от устаза — можно', s5.results[0].status === 'ok');
  const s6 = await sync(U.st1, [gop('dddddddd-0000-4000-8000-000000000007', 'add', g7.id)]);
  ok(`AC-57: повторение в чужом фрагменте → ${s6.results[0].status}`, s6.results[0].status === 'forbidden');
  const s7 = await sync(U.st7, [{ id: 'dddddddd-0000-4000-8000-000000000008', op: 'add', kind: 'goal', at: Date.now() }]);
  ok('повторение без фрагмента → invalid_op', s7.results[0].status === 'invalid_op');
  await expectCode('AC-60: sync_reps фрагмента от устаза', 'forbidden', as(U.ustaz, `select sync_reps($1::jsonb)`, [JSON.stringify([gop('dddddddd-0000-4000-8000-000000000009', 'add', g7.id)])]));
  await expectCode('AC-60: sync_reps от постороннего', 'forbidden', as(U.out, `select sync_reps($1::jsonb)`, [JSON.stringify([gop('dddddddd-0000-4000-8000-00000000000a', 'add', g7.id)])]));

  // ----- AC-55: «Готов к сдаче» / «Ещё не готов» -----
  ok('AC-55: «Готов к сдаче»', (await as(U.st7, `select * from set_goal_ready($1, true)`, [g7.id])).rows[0].status === 'ready');
  const rg = async () => (await as(U.ustaz, `select group_students($1) r`, [g1.id])).rows[0].r.find((x) => x.user_id === U.st7).ready_goals;
  ok('AC-55/AC-10: устаз видит «К сдаче: 1»', await rg() === 1);
  ok('AC-55: «Ещё не готов» → «В работе»', (await as(U.st7, `select * from set_goal_ready($1, false)`, [g7.id])).rows[0].status === 'active');
  ok('…и «К сдаче» = 0', await rg() === 0);
  await as(U.st7, `select * from set_goal_ready($1, true)`, [g7.id]);
  await expectCode('AC-55: устаз не ставит «Готов к сдаче» за ученика', 'forbidden', as(U.ustaz, `select * from set_goal_ready($1, true)`, [g7.id]));
  await expectCode('AC-57: одногруппник ставит «Готов к сдаче»', 'forbidden', as(U.st1, `select * from set_goal_ready($1, true)`, [g7.id]));
  await expectDenied('set_goal_ready от анонима', asAnon(`select set_goal_ready($1, true)`, [g7.id]));

  // ----- AC-59: вердикт и замечание; уведомления (решение 2, AC-40a) -----
  await db.query(`update profiles set lang = 'ru', notify = true where id = $1`, [U.st7]);
  await expectCode('AC-57: ученик ставит себе «Сдал»', 'forbidden', as(U.st7, `select * from set_goal_verdict($1, true)`, [g7.id]));
  await expectCode('AC-60: владелец группы 2 ставит вердикт', 'forbidden', as(U.owner2, `select * from set_goal_verdict($1, true)`, [g7.id]));
  await expectCode('AC-44: посторонний ставит вердикт', 'forbidden', as(U.out, `select * from set_goal_verdict($1, true)`, [g7.id]));
  await expectDenied('set_goal_verdict от анонима', asAnon(`select set_goal_verdict($1, true)`, [g7.id]));
  const vf = (await as(U.ustaz, `select * from set_goal_verdict($1, false)`, [g7.id])).rows[0];
  let nv = await notes(U.st7, 'hifz_verdict');
  ok(`AC-59: «Не сдал» + уведомление: «${nv[0]?.text}»`, vf.status === 'failed' && vf.verdict === 'failed' && vf.verdict_by === U.ustaz
    && nv.length === 1 && nv[0].text === '❌ Заучивание не сдано: Аль-Мульк 10–22. Повтори и сдай снова' && nv[0].ref === g7.id);
  await as(U.ustaz, `select * from set_goal_verdict($1, false)`, [g7.id]);
  ok('повторный «Не сдал» — без второго сообщения', (await notes(U.st7, 'hifz_verdict')).length === 1);
  const e2 = (await sg(U.st7, g7.id, null, 67, 10, 20, due, 25)).rows[0];
  ok('AC-56: после «Не сдал» ученик правит, статус остаётся «Не сдал»', e2.ayah_to === 20 && e2.status === 'failed');
  ok('AC-55: «Готов к сдаче» после «Не сдал»', (await as(U.st7, `select * from set_goal_ready($1, true)`, [g7.id])).rows[0].status === 'ready');
  ok('AC-55: «Ещё не готов» возвращает «Не сдал»', (await as(U.st7, `select * from set_goal_ready($1, false)`, [g7.id])).rows[0].status === 'failed');
  const vp = (await as(U.ustaz, `select * from set_goal_verdict($1, true)`, [g7.id])).rows[0];
  nv = await notes(U.st7, 'hifz_verdict');
  ok(`AC-59: «Сдал» из «Не сдал» + уведомление: «${nv[1]?.text}»`, vp.status === 'passed' && nv.length === 2 && nv[1].text === '✅ Устаз принял заучивание: Аль-Мульк 10–20');
  await expectCode('AC-56: ученик правит сданный', 'goal_closed', sg(U.st7, g7.id, null, 67, 10, 21));
  await expectCode('AC-56: ученик удаляет сданный', 'goal_closed', as(U.st7, `select delete_goal($1)`, [g7.id]));
  await expectCode('устаз правит сданный', 'goal_closed', sg(U.ustaz, g7.id, null, 67, 10, 21));
  await expectCode('устаз удаляет сданный', 'goal_closed', as(U.ustaz, `select delete_goal($1)`, [g7.id]));
  await expectCode('«Готов к сдаче» на сданном', 'goal_closed', as(U.st7, `select * from set_goal_ready($1, false)`, [g7.id]));
  const s8 = await sync(U.st7, [gop('dddddddd-0000-4000-8000-00000000000b', 'add', g7.id), gop('dddddddd-0000-4000-8000-00000000000c', 'undo', g7.id, Date.now())]);
  ok(`повторение и отмена в сданном → goal_closed (${s8.results.map((x) => x.status)})`, s8.results.every((x) => x.status === 'goal_closed'));
  ok('AC-59: смена «Сдал» → «Не сдал» в течение 7 дней', (await as(U.ustaz, `select * from set_goal_verdict($1, false)`, [g7.id])).rows[0].status === 'failed');
  await as(U.ustaz, `select * from set_goal_verdict($1, true)`, [g7.id]);
  await db.query(`update hifz_goals set verdict_at = now() - interval '8 days' where id = $1`, [g7.id]);
  await expectCode('AC-59: через 8 дней «Сдал» не меняется', 'goal_closed', as(U.ustaz, `select * from set_goal_verdict($1, false)`, [g7.id]));
  await db.query(`update profiles set notify = false where id = $1`, [U.st7]);
  const nBefore = (await notes(U.st7, 'hifz_verdict')).length;
  await as(U.ustaz, `select * from set_goal_verdict($1, false)`, [gu.id]);
  ok('AC-41: при notify = false сообщения о вердикте нет', (await notes(U.st7, 'hifz_verdict')).length === nBefore);
  await db.query(`update profiles set notify = true where id = $1`, [U.st7]);

  // Замечание к фрагменту (AC-59, AC-40a)
  await expectCode('AC-57: ученик пишет замечание к фрагменту', 'forbidden', as(U.st7, `select * from set_goal_note($1, 'x')`, [gu.id]));
  await expectCode('AC-60: владелец группы 2 — замечание', 'forbidden', as(U.owner2, `select * from set_goal_note($1, 'x')`, [gu.id]));
  await expectCode('замечание 1001 символ', 'note_too_long', as(U.ustaz, `select * from set_goal_note($1, $2)`, [gu.id, 'я'.repeat(1001)]));
  const gn = (await as(U.ustaz, `select * from set_goal_note($1, $2)`, [gu.id, '  Не путай 5 и 6 аяты  '])).rows[0];
  let nr = (await notes(U.st7, 'hifz_remark')).filter((x) => x.ref === gu.id);
  ok(`AC-40a: первое замечание к фрагменту → уведомление: «${nr[0]?.text}»`, gn.ustaz_note === 'Не путай 5 и 6 аяты' && nr.length === 1
    && nr[0].text === '✍️ Устаз оставил замечание: Ан-Наба 78:1–20 — «Не путай 5 и 6 аяты»');
  await as(U.ustaz, `select * from set_goal_note($1, 'Не путай 5 и 6 аяты, и 7')`, [gu.id]);
  nr = (await notes(U.st7, 'hifz_remark')).filter((x) => x.ref === gu.id);
  ok('AC-40a: правка замечания — без нового уведомления', nr.length === 1);
  await db.query(`update profiles set lang = 'ky' where id = $1`, [U.st7]);
  await as(U.ustaz, `select * from set_goal_note($1, '')`, [gu.id]);
  await as(U.ustaz, `select * from set_goal_note($1, 'Жакшы')`, [gu.id]);
  nr = (await notes(U.st7, 'hifz_remark')).filter((x) => x.ref === gu.id);
  ok(`AC-37: ky — «${nr[1]?.text}»`, nr.length === 2 && nr[1].text.startsWith('✍️ Устаз эскертүү калтырды: Ан-Наба 78:1–20'));
  await db.query(`update profiles set lang = 'ru' where id = $1`, [U.st7]);

  // ----- AC-59: замечания на словах фрагмента (mark_word с p_goal) -----
  const W = 'كَلِمَة';
  const mw = (who, user, key, page, goal) => as(who, `select * from mark_word($1, $2, $3, $4, '', $5)`, [user, key, page, W, goal]);
  const wm = (await mw(U.ustaz, U.st7, '78:3:1', 582, gu.id)).rows[0];
  ok('AC-59: замечание устаза на слове фрагмента привязано к фрагменту', wm.goal_id === gu.id && wm.author === 'ustaz');
  ok('student_goals: открытые ошибки фрагмента = 1', (await as(U.ustaz, `select goal_detail($1) r`, [gu.id])).rows[0].r.open_marks === 1);
  const wmS = (await mw(U.st7, U.st7, '78:4:1', 582, gu.id)).rows[0];
  ok('ученик отмечает слово своего фрагмента', wmS.goal_id === gu.id && wmS.author === 'student');
  await expectCode('слово вне аятов фрагмента', 'invalid_goal', mw(U.ustaz, U.st7, '78:30:1', 583, gu.id));
  await expectCode('слово другой суры', 'invalid_goal', mw(U.ustaz, U.st7, '67:12:1', 563, gu.id));
  await expectCode('фрагмент другого ученика', 'invalid_goal', mw(U.st1, U.st1, '78:3:1', 582, gu.id));
  await expectCode('права раньше фрагмента: одногруппник', 'forbidden', mw(U.st1, U.st7, '78:3:1', 582, gu.id));

  // ----- AC-56: удаление — повторения каскадом, ошибки остаются -----
  ok('у фрагмента устаза есть повторение', (await one(`select count(*)::int c from readings where goal_id = $1`, [gu.id])).c === 1);
  const gd = (await sg(U.st7, null, null, 78, 1, 10)).rows[0];
  await sync(U.st7, [gop('dddddddd-0000-4000-8000-00000000000d', 'add', gd.id)]);
  const wmD = (await mw(U.st7, U.st7, '78:5:1', 582, gd.id)).rows[0];
  await as(U.st7, `select delete_goal($1)`, [gd.id]);
  ok('AC-56: удаление своего фрагмента удаляет его повторения',
    (await one(`select count(*)::int c from hifz_goals where id = $1`, [gd.id])).c === 0
    && (await one(`select count(*)::int c from readings where id = 'dddddddd-0000-4000-8000-00000000000d'`)).c === 0);
  ok('AC-56: …а ошибка на слове осталась без привязки', (await one(`select goal_id from word_marks where id = $1`, [wmD.id])).goal_id === null);
  await as(U.ustaz, `select delete_goal($1)`, [gu.id]);
  ok('AC-58: устаз удалил «Не сдал» фрагмент; замечание на слове осталось', (await one(`select goal_id from word_marks where id = $1`, [wm.id])).goal_id === null);

  // ----- AC-52: не больше 10 открытых -----
  const open7 = (await one(`select count(*)::int c from hifz_goals where user_id = $1 and status in ('active','ready','failed')`, [U.st7])).c;
  for (let i = open7; i < 10; i++) await sg(U.st7, null, null, 2, i + 1, i + 1);
  ok('AC-52: 10 открытых (сданный не считается)', (await one(`select count(*)::int c from hifz_goals where user_id = $1 and status <> 'passed'`, [U.st7])).c === 10);
  await expectCode('AC-52: одиннадцатый открытый', 'too_many_goals', sg(U.st7, null, null, 2, 50, 51));
  await expectCode('AC-52: и от устаза тоже', 'too_many_goals', sg(U.ustaz, null, U.st7, 2, 50, 51));
  const one10 = (await one(`select id from hifz_goals where user_id = $1 and status = 'active' limit 1`, [U.st7])).id;
  await as(U.ustaz, `select * from set_goal_verdict($1, true)`, [one10]);
  ok('AC-52: после «Сдал» место освободилось', (await sg(U.st7, null, null, 2, 50, 51)).rows[0].status === 'active');

  // ----- AC-61: выученные аяты и суры -----
  const a = (await sg(U.st8, null, null, 67, 1, 15)).rows[0];
  const b = (await sg(U.st8, null, null, 67, 10, 30)).rows[0];
  const c = (await sg(U.st8, null, null, 112, 1, 2)).rows[0];
  let s8s = (await as(U.st8, `select student_stats() r`)).rows[0].r;
  ok('AC-61: без сданных — 0 аятов, 0 сур', s8s.learned_ayahs === 0 && s8s.learned_surahs === 0 && s8s.passed_goals.length === 0);
  await as(U.ustaz, `select * from set_goal_verdict($1, true)`, [a.id]);
  await db.query(`update hifz_goals set verdict_at = now() - interval '1 day' where id = $1`, [a.id]);
  await as(U.ustaz, `select * from set_goal_verdict($1, true)`, [b.id]);
  await as(U.ustaz, `select * from set_goal_verdict($1, false)`, [c.id]);
  s8s = (await as(U.st8, `select student_stats() r`)).rows[0].r;
  ok(`AC-61: Аль-Мульк 1–15 и 10–30 → аятов ${s8s.learned_ayahs}, сур ${s8s.learned_surahs}`, s8s.learned_ayahs === 30 && s8s.learned_surahs === 1);
  ok('AC-61: сданные фрагменты — новые сверху, «Не сдал» не входит', s8s.passed_goals.length === 2 && s8s.passed_goals[0].id === b.id
    && s8s.passed_goals[1].id === a.id && s8s.passed_goals[0].surah_name === 'Аль-Мульк');
  ok('AC-61: устаз видит итоги ученика', (await as(U.ustaz, `select student_stats($1) r`, [U.st8])).rows[0].r.learned_ayahs === 30);

  // ----- AC-45: удалённый из группы -----
  await as(U.ustaz, `select remove_member($1, $2)`, [g1.id, U.st8]);
  await expectCode('AC-45: устаз задаёт фрагмент удалённому', 'forbidden', sg(U.ustaz, null, U.st8, 67, 1, 3));
  await expectCode('AC-45: удалённый создаёт себе', 'forbidden', sg(U.st8, null, null, 67, 1, 3));
  await expectCode('AC-45: устаз ставит вердикт удалённому', 'forbidden', as(U.ustaz, `select * from set_goal_verdict($1, true)`, [c.id]));
  ok('AC-45: фрагменты удалённого не удалены, но не видны', (await one(`select count(*)::int c from hifz_goals where user_id = $1`, [U.st8])).c === 3
    && await vis(U.ustaz, U.st8) === 0 && await vis(U.st8, U.st8) === 0);
  await as(U.st8, `select * from join_group($1)`, [g1.invite_code]);
  ok('AC-45: вернулся — фрагменты снова видны', await vis(U.st8, U.st8) === 3);
  ok('тексты уведомлений без TopTeam и WOD', (await one(`select count(*)::int c from notifications where kind in ('hifz_verdict','hifz_remark') and (text ilike '%topteam%' or text ilike '%wod%')`)).c === 0);
}

// ===== Этап 5 =====
console.log('\n===== Этап 5: напоминания и бот =====');
{
  // Отдельная БД: фиксированные даты (неделя с Вс 2026-03-01, уроки по умолчанию Вс 18:00 и Чт 21:00), без влияния прошлых этапов.
  const d5 = await freshDb();
  await applyMigrations(d5);
  const q = (sql, params = []) => d5.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asRole = async (role, sql, params = []) => {
    await d5.exec(`reset role; select set_config('request.jwt.claim.sub', '${U.st1}', false); set role ${role};`);
    try { return await d5.query(sql, params); } finally { await d5.exec('reset role'); }
  };
  const names = ['own', 'ust', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 'off', 'gone'];
  const V = Object.fromEntries(names.map((n, i) => [n, `5${String(i).padStart(7, '0')}-0000-4000-8000-000000000005`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name, lang, notify) values ($1, $2, $3, $4, $5)`,
      [V[n], 5000 + i, n, n === 's2' ? 'ky' : 'ru', n !== 'off']);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 5', 'RMD555') returning id`)).id;
  for (const n of names) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`,
      [gid, V[n], n === 'own' ? 'owner' : n === 'ust' ? 'ustaz' : 'student']);
  }
  const W = '2026-03-01';
  // Страница назначена всем, кроме s4; у устаза и владельца — тоже (проверка, что роль отсекает)
  for (const n of names.filter(n => n !== 's4')) {
    await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 64, 65, 30)`, [gid, V[n], W]);
  }
  let rid = 0;
  const read = async (n, cnt, at, part = 'A') => {
    for (let i = 0; i < cnt; i++) {
      rid++;
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, $2, $3, 'page', $4, $5, $6)`,
        [V[n], `00000000-0000-4000-8000-${String(rid).padStart(12, '0')}`, gid, W, part, at]);
    }
  };
  const goal = async (n, from, to, due, status = 'active') =>
    (await row(`insert into hifz_goals (gym_id, user_id, surah, ayah_from, ayah_to, due_date, status, by_ustaz)
                values ($1, $2, 67, $3, $4, $5, $6, false) returning id`, [gid, V[n], from, to, due, status])).id;
  await read('s3', 30, '2026-03-02T04:00:00Z');                 // s3: часть A выполнена в понедельник
  await goal('s5', 1, 10, '2026-03-05');                          // s5: фрагмент «В работе»
  await q(`delete from gym_members where user_id = $1`, [V.gone]); // удалён из группы (AC-45)
  const rem = async (iso) => (await row(`select hifz_reminders($1::timestamptz) n`, [iso])).n;
  const note = async (n, kind) => (await row(`select text from notifications where user_id = $1 and kind = $2 order by id desc limit 1`, [V[n], kind]))?.text;
  const cnt = async (kind) => (await row(`select count(*)::int c from notifications where kind = $1`, [kind])).c;

  // ----- pace / норма (м5 ревью этапа 1) -----
  const pt = async (goal, c, before, now, from, to) => (await row(`select hifz_pace_target($1, $2, $3, $4, $5, $6) n`, [goal, c, before, now, from, to])).n;
  ok('норма как pace(): Вт, урок в Чт, 0 → 10', await pt(30, 0, 0, '2026-03-03T02:05:00Z', '2026-03-01T12:00:00Z', '2026-03-05T15:00:00Z') === 10);
  ok('норма как pace(): после урока — остаток goal − count (а не goal − before_today)',
    await pt(30, 25, 20, '2026-03-05T16:00:00Z', '2026-03-01T12:00:00Z', '2026-03-05T15:00:00Z') === 5);
  ok('норма как pace(): в день урока до урока — остаток goal − before_today',
    await pt(30, 25, 20, '2026-03-05T10:00:00Z', '2026-03-01T12:00:00Z', '2026-03-05T15:00:00Z') === 10);

  // ----- AC-39: утро -----
  ok('AC-39: 07:55 по Бишкеку — ничего', await rem('2026-03-03T01:55:00Z') === 0);
  const m1 = await rem('2026-03-03T02:05:00Z');
  ok(`AC-39: 08:05 — утренние: s1, s2, s5, s6, s7 (${m1})`, m1 === 5 && await cnt('hifz_morning') === 5);
  ok('AC-39: «Сегодня: стр. 64 — 10 раз. До урока 3 дн., прочитано 0/30»',
    await note('s1', 'hifz_morning') === '☀️ Сегодня: стр. 64 — 10 раз. До урока 3 дн., прочитано 0/30');
  ok('AC-39: фрагмент «В работе» — строка «Заучивание: Аль-Мульк 1–10»',
    (await note('s5', 'hifz_morning')).endsWith('\nЗаучивание: Аль-Мульк 1–10'));
  ok('AC-37: ученик с ky получает текст на кыргызском', (await note('s2', 'hifz_morning')).startsWith('☀️ Бүгүн: 64-бет — 10 жолу'));
  ok('AC-39: часть выполнена — сообщения нет', await note('s3', 'hifz_morning') === undefined);
  ok('AC-39: страница не назначена — сообщения нет', await note('s4', 'hifz_morning') === undefined);
  ok('AC-41: notify = false — ничего', await note('off', 'hifz_morning') === undefined);
  ok('AC-41: устаз и владелец не получают', await note('ust', 'hifz_morning') === undefined && await note('own', 'hifz_morning') === undefined);
  ok('AC-45: удалённый из группы не получает', await note('gone', 'hifz_morning') === undefined);
  ok('AC-41: повторный запуск в тот же день — 0 новых', await rem('2026-03-03T02:10:00Z') === 0 && await rem('2026-03-03T09:00:00Z') === 0);
  await expectErr('AC-41: повтор в обход функции упирается в уникальный индекс',
    q(`insert into notifications (user_id, kind, text, ref) values ($1, 'hifz_morning', 'x', '2026-03-03')`, [V.s1]));
  // Время утреннего напоминания — из настроек группы
  await q(`update gyms set morning_at = '09:00' where id = $1`, [gid]);
  ok('AC-39: «Утреннее напоминание» 09:00 — в 08:30 ничего', await rem('2026-03-04T02:30:00Z') === 0);
  ok('AC-39: …в 09:05 — утренние следующего дня', await rem('2026-03-04T03:05:00Z') === 5);
  ok('AC-39: в среду норма 30/2 = 15', (await note('s1', 'hifz_morning')).includes('стр. 64 — 15 раз. До урока 2 дн.'));
  await q(`update gyms set morning_at = '08:00' where id = $1`, [gid]);

  // ----- AC-39a: вечер (среда, 20:05) -----
  await read('s1', 3, '2026-03-04T04:00:00Z');   // s1: 3 из 15
  await read('s6', 15, '2026-03-04T05:00:00Z');  // s6: норма дня выполнена
  const e1 = await rem('2026-03-04T14:05:00Z');
  ok('AC-39a: «Сегодня прочитано 3 из 15. Стр. 64, осталось 27 до урока»',
    await note('s1', 'hifz_evening') === '📖 Сегодня прочитано 3 из 15. Стр. 64, осталось 27 до урока');
  ok('AC-39a: норма выполнена — сообщения нет', await note('s6', 'hifz_evening') === undefined);
  ok('AC-39a: часть выполнена — нет', await note('s3', 'hifz_evening') === undefined);
  ok(`AC-39a: вечерние — s1, s2, s5, s7 (${e1})`, e1 === 4);
  ok('AC-41: вечер повторно — 0', await rem('2026-03-04T14:30:00Z') === 0);
  ok('AC-39a: Пн 22:05 — ни утреннего, ни вечернего (окна закрыты)', await rem('2026-03-02T16:05:00Z') === 0);
  ok('AC-39a: Пн 19:55 — вечернего ещё нет', (await rem('2026-03-02T13:55:00Z'), await row(`select count(*)::int c from notifications where kind = 'hifz_evening' and ref = '2026-03-02'`)).c === 0);

  // ----- AC-40: за 2 ч до урока (Чт 19:05, урок 21:00) -----
  await read('s7', 30, '2026-03-02T04:00:00Z');
  await goal('s7', 11, 20, '2026-03-05', 'ready');   // «Готов к сдаче» — не повод
  await read('s6', 15, '2026-03-04T06:00:00Z');      // s6: 30/30
  await goal('s6', 21, 30, '2026-03-05');            // …но фрагмент «В работе» на этот урок
  await goal('s6', 1, 5, '2026-03-12');              // фрагмент на другой урок — не в напоминании
  ok('AC-40: 18:55 — сообщений о уроке нет', (await rem('2026-03-05T12:55:00Z'), await cnt('hifz_lesson')) === 0);
  await rem('2026-03-05T13:05:00Z');
  ok('AC-40: «⏰ До урока 2 ч. Стр. 64: 3/30»', await note('s1', 'hifz_lesson') === '⏰ До урока 2 ч. Стр. 64: 3/30');
  ok('AC-40: s5 — страница и «Заучивание» на этот урок', await note('s5', 'hifz_lesson') === '⏰ До урока 2 ч. Стр. 64: 0/30\nЗаучивание: Аль-Мульк 1–10');
  ok('AC-40: цель набрана, но есть фрагмент «В работе» к уроку — только строка заучивания',
    await note('s6', 'hifz_lesson') === '⏰ До урока 2 ч.\nЗаучивание: Аль-Мульк 21–30');
  ok('AC-40: цель набрана и фрагмент только «Готов к сдаче» — нет', await note('s7', 'hifz_lesson') === undefined);
  ok('AC-40: цель набрана, фрагментов нет — нет', await note('s3', 'hifz_lesson') === undefined);
  ok('AC-40: ky — «Сабакка 2 саат калды»', (await note('s2', 'hifz_lesson')).startsWith('⏰ Сабакка 2 саат калды. 64-бет: 0/30'));
  ok('AC-40: ref = неделя:часть', (await row(`select ref from notifications where user_id = $1 and kind = 'hifz_lesson'`, [V.s1])).ref === `${W}:A`);
  ok('AC-41: урок — 1 раз', await cnt('hifz_lesson') === 4 && (await rem('2026-03-05T14:00:00Z'), await cnt('hifz_lesson')) === 4);
  ok('AC-41: устаз, владелец, notify = false, удалённый — ни одного напоминания',
    (await row(`select count(*)::int c from notifications where user_id = any($1::uuid[])`, [[V.ust, V.own, V.off, V.gone]])).c === 0);
  ok('AC-41: тексты без TopTeam, WOD и «зал»',
    (await row(`select count(*)::int c from notifications where text ilike '%topteam%' or text ilike '%wod%' or text ilike '%зал%'`)).c === 0);
  ok('перед уроком в Чт после 21:00 — уже часть B, по A ничего', (await rem('2026-03-05T15:30:00Z'), await cnt('hifz_lesson')) === 4);

  // ----- Права -----
  await expectDenied('hifz_reminders недоступна ученику', asRole('authenticated', `select hifz_reminders()`));
  await expectDenied('hifz_reminders недоступна анониму', asRole('anon', `select hifz_reminders()`));
  await expectDenied('hifz_pace_target недоступна ученику', asRole('authenticated', `select hifz_pace_target(1, 0, 0, now(), now(), now())`));
  await expectDenied('claim_notifications недоступна ученику', asRole('authenticated', `select * from claim_notifications(5)`));
  await expectDenied('claim_notifications недоступна анониму', asRole('anon', `select * from claim_notifications(5)`));

  // ----- claim_notifications: язык, /stop между постановкой и отправкой, старые напоминания -----
  await q(`update notifications set sent_at = now()`);
  await q(`insert into notifications (user_id, kind, text, ref) values ($1, 'hifz_remark', 'r1', 'x1'), ($2, 'hifz_verdict', 'v2', 'x2'),
           ($3, 'hifz_remark', 'r3', 'x3')`, [V.s1, V.s2, V.s3]);
  await q(`insert into notifications (user_id, kind, text, ref, created_at) values ($1, 'hifz_morning', 'old', '2026-01-01', now() - interval '3 hours')`, [V.s1]);
  await q(`update profiles set notify = false where id = $1`, [V.s3]);
  const claimed = (await asRole('service_role', `select * from claim_notifications(10)`)).rows;
  ok('claim_notifications: возвращает lang', claimed.length === 2 && claimed.find(c => c.text === 'v2')?.lang === 'ky'
    && claimed.find(c => c.text === 'r1')?.lang === 'ru' && Number(claimed.find(c => c.text === 'r1')?.tg_id) === 5002);
  ok('AC-41: после /stop не отправляется (notify_off)', (await row(`select sent_at is not null s, error from notifications where text = 'r3'`)).error === 'notify_off');
  ok('напоминание старше 2 ч не отправляется', (await row(`select sent_at from notifications where text = 'old'`)).sent_at === null);
  ok('claim_notifications: повторно — пусто', (await asRole('service_role', `select * from claim_notifications(10)`)).rows.length === 0);
  await d5.close();
}

// ===== Этап 6 =====
console.log('\n===== Этап 6: импорт старого приложения, окна напоминаний =====');
{
  // Отдельная БД: импорт считает «текущую неделю» от now(), напоминания — от фиксированного p_now.
  const d6 = await freshDb();
  await applyMigrations(d6);
  const q = (sql, params = []) => d6.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asU = async (uid, sql, params = []) => {
    await d6.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'};`);
    try { return await d6.query(sql, params); } finally { await d6.exec('reset role'); }
  };
  const names = ['own', 'ust', 'st', 'st2', 'out', 'own2', 'gone', 'ev1', 'ev2', 'ev3', 'ev4', 'st3'];
  const V = Object.fromEntries(names.map((n, i) => [n, `6${String(i).padStart(7, '0')}-0000-4000-8000-000000000006`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [V[n], 6000 + i, n]);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 6', 'RMD666') returning id`)).id;
  const gid2 = (await row(`insert into gyms (name, invite_code) values ('Группа 6б', 'RMD667') returning id`)).id;
  for (const [n, role, g] of [['own', 'owner', gid], ['ust', 'ustaz', gid], ['st', 'student', gid], ['st2', 'student', gid],
    ['own2', 'owner', gid2], ['ev1', 'student', gid], ['ev2', 'student', gid2], ['ev3', 'student', gid2], ['ev4', 'student', gid], ['st3', 'student', gid]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }

  // ----- AC-38: импорт файла qt.v1 -----
  const cur = (await row(`select hifz_week_at($1, now())::text w`, [gid])).w;
  const addD = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const P1 = addD(cur, -7), P2 = addD(cur, -14);
  const ms = (date, hh) => Date.parse(`${date}T${hh}:00+06:00`);   // время по Бишкеку
  const curA = Number((await row(`select (extract(epoch from hifz_part_start($1, $2::date, 'A')) * 1000)::bigint t`, [gid, cur])).t) + 60000;
  const file = {
    lang: 'ru', reps: 30, lh: 18, lm: 0, th: 21, tm: 0, sound: true, haptic: false, awake: true, onboarded: true,
    events: [
      { t: ms(addD(P1, 1), '10:00'), g: 'A', w: P1 },              // Пн — вовремя
      { t: ms(addD(P1, 1), '10:00'), g: 'A', w: P1 },              // дубль в файле — одна строка
      { t: ms(addD(P1, 2), '11:00'), g: 'A', w: P1 },
      { t: ms(addD(P1, 5), '10:00'), g: 'A', w: P1 },              // Пт — после урока Чт 21:00: не вовремя
      { t: curA, g: 'A', w: cur },                                 // текущая неделя — пропуск (только прошлые, м1)
      { t: ms(addD(P1, 1), '12:00'), g: 'A', w: addD(P1, 1) },     // неделя не воскресенье — пропуск
      { t: ms(addD(P1, 1), '13:00'), g: 'C', w: P1 },              // часть не A/B — пропуск
      { t: Date.now() + 864e5, g: 'B', w: cur },                   // из будущего — пропуск
      { t: ms(addD(P2, 1), '10:00'), g: 'B', w: P1 },              // далеко от своей недели — пропуск
      { t: 'x', g: 'A', w: P1 }, null, 5,
    ],
    marks: {
      '1:2:1': { p: 1, w: 'ٱلْحَمْدُ', note: 'харакат', ok: false, t: ms(P1, '19:00') },
      '2:255:1': { p: 42, w: 'ٱللَّهُ', note: '', ok: true, t: ms(P2, '19:00') },
      '2:255:2': { p: 100, w: 'لَآ', note: '' },                    // страница вне суры — пропуск
      '1:0:1': { p: 1, w: 'x' },                                   // аят 0 — пропуск
      '01:2:2': { p: 1, w: 'x' },                                  // не канонический ключ — пропуск
      '1:3:1': { p: 1, w: '' },                                    // пустое слово — пропуск
      '1:5:1': { p: 1, w: 5 },                                     // слово не строка — пропуск (м3)
      '1:4:1': { p: 1, w: 'مَٰلِكِ', note: 'сервер не перезаписывается' },
    },
    pw: { [P1]: { a: 10, b: 11 }, [P2]: { a: 8, b: 9 }, [cur]: { a: 100, b: 101 }, [addD(P1, 1)]: { a: 1, b: 2 }, '2026-02-30': { a: 1, b: 2 },
      [addD(cur, -21)]: { a: 0, b: 9999 }, [addD(cur, -28)]: { a: 5, b: 9 } },             // вне 1–604 и B ≠ A + 1 — пропуск (м4)
  };
  // До импорта: устаз назначил страницу текущей недели, а слово 1:4:1 уже отмечено на сервере
  await asU(V.ust, `select * from assign_page($1, $2, 64)`, [gid, V.st]);
  await asU(V.st, `select * from mark_word(null, '1:4:1', 1, 'مَٰلِكِ', 'с сервера')`);
  const imp = async (who, data) => (await asU(who, `select import_legacy($1::jsonb) r`, [JSON.stringify(data)])).rows[0].r;
  const r1 = await imp(V.st, file);
  ok(`AC-38: вставлено ${JSON.stringify(r1)} — 3 прочтения, 2 ошибки, 2 прошлые недели`, r1.readings === 3 && r1.marks === 2 && r1.weeks === 2);
  const rs = (await q(`select week_start::text w, part, on_time from readings where user_id = $1 order by read_at`, [V.st])).rows;
  ok('AC-38: прочтения прошлой недели: 2 вовремя, 1 после урока', rs.filter(r => r.w === P1).length === 3
    && rs.filter(r => r.w === P1 && r.on_time).length === 2);
  ok('ревью 6, м1: прочтения текущей недели из файла не импортируются', (await asU(V.st, `select student_week() r`)).rows[0].r.parts.A.count === 0);
  const cw = await row(`select page_a, auto from week_pages where user_id = $1 and week_start = $2`, [V.st, cur]);
  ok('AC-38: страница текущей недели, назначенная устазом, не изменилась', cw.page_a === 64 && cw.auto === false);
  ok('AC-38: прошлые недели из pw — auto, imported, цель группы', (await row(`select count(*)::int c from week_pages where user_id = $1 and week_start in ($2, $3)
      and auto and imported and reps = 30 and ((week_start = $2 and page_a = 10 and page_b = 11) or (week_start = $3 and page_a = 8))`, [V.st, P1, P2])).c === 2);
  const mk = (await q(`select word_key, note, fixed, fixed_at is not null fa, author, author_id from word_marks where user_id = $1 order by word_key`, [V.st])).rows;
  ok('AC-38: ошибки — автор ученик, «исправлено» перенесено', mk.length === 3 && mk.find(m => m.word_key === '2:255:1')?.fixed === true
    && mk.find(m => m.word_key === '2:255:1')?.fa === true && mk.find(m => m.word_key === '1:2:1')?.note === 'харакат'
    && mk.every(m => m.author === 'student' && m.author_id === V.st));
  ok('AC-38: отметка, уже бывшая на сервере, не перезаписана', mk.find(m => m.word_key === '1:4:1')?.note === 'с сервера');
  ok('AC-38: ошибки видны в «Ошибках» ученика', (await asU(V.st, `select count(*)::int c from word_marks`)).rows[0].c === 3);
  const before = await row(`select (select count(*) from readings)::int r, (select count(*) from word_marks)::int m, (select count(*) from week_pages)::int w`);
  const r2 = await imp(V.st, file);
  const after = await row(`select (select count(*) from readings)::int r, (select count(*) from word_marks)::int m, (select count(*) from week_pages)::int w`);
  ok(`AC-38: повторная загрузка — 0 новых ${JSON.stringify(r2)}`, r2.readings === 0 && r2.marks === 0 && r2.weeks === 0
    && JSON.stringify(before) === JSON.stringify(after));

  // ----- AC-38: неверный файл — ничего не сохраняется -----
  for (const [label, data] of [['{}', {}], ['events = 1', { events: 1, marks: {} }], ['массив', []], ['marks — массив', { events: [], marks: [] }],
    ['строка', 'qt.v1'], ['нет marks', { events: [] }]]) {
    await expectCode(`AC-38: «Неверный файл» — ${label}`, 'invalid_file', imp(V.st2, data));
  }
  ok('AC-38: после неверных файлов у ученика нет строк', (await row(`select ((select count(*) from readings where user_id = $1)
      + (select count(*) from word_marks where user_id = $1) + (select count(*) from week_pages where user_id = $1))::int c`, [V.st2])).c === 0);
  await expectCode('AC-38: больше 100 000 событий', 'file_too_large', asU(V.st2, `select import_legacy(jsonb_build_object('marks', '{}'::jsonb,
      'events', (select jsonb_agg(jsonb_build_object('t', 1)) from generate_series(1, 100001)))) r`));
  await expectCode('AC-38: больше 5 МБ', 'file_too_large', imp(V.st2, { events: [], marks: {}, pad: 'x'.repeat(5 * 1024 * 1024 + 10) }));
  const r0 = await imp(V.st2, { events: [], marks: {} });
  ok('AC-38: пустой файл (events [], marks {}) — 0 строк', r0.readings === 0 && r0.marks === 0 && r0.weeks === 0);

  // ----- Ревью 6, №1: импорт ученику без назначенной страницы — страница недели не появляется (AC-11, AC-22) -----
  const old21 = addD(cur, -21);
  const r21 = await imp(V.st2, { events: [{ t: ms(addD(old21, 1), '10:00'), g: 'A', w: old21 }], marks: {}, pw: { [old21]: { a: 100, b: 101 } } });
  ok('№1: история импортирована (1 неделя, 1 прочтение)', r21.weeks === 1 && r21.readings === 1);
  const sw2 = (await asU(V.st2, `select student_week() r`)).rows[0].r;
  ok('№1: «Страница не назначена» — текущая неделя без страницы', sw2.assigned === false && sw2.page_a === null);
  ok('№1: от импортированной недели ничего не выведено', (await row(`select count(*)::int c from week_pages where user_id = $1`, [V.st2])).c === 1);
  const gs2 = (await asU(V.ust, `select group_students($1) r`, [gid])).rows[0].r.find((x) => x.user_id === V.st2);
  ok('№1: у устаза ученик — «Страница не назначена»', gs2 && gs2.assigned === false);
  ok('№1: итоги видят импортированную неделю как историю', (await asU(V.st2, `select student_stats() r`)).rows[0].r.past_weeks.length === 1);
  await asU(V.ust, `select * from assign_page($1, $2, 300)`, [gid, V.st2]);
  ok('№1: после назначения устазом — его страница', (await asU(V.st2, `select student_week() r`)).rows[0].r.page_a === 300);

  // ----- Ревью 6, м9: недели из файла — только раньше первой недели устаза -----
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, auto, set_by) values ($1, $2, $3, 50, 51, 30, false, $4)`,
    [gid, V.st3, addD(cur, -14), V.ust]);   // устаз назначил 50/51 две недели назад; дальше — его цепочка
  const r9 = await imp(V.st3, { events: [], marks: {}, pw: { [addD(cur, -7)]: { a: 500, b: 501 }, [addD(cur, -21)]: { a: 10, b: 11 } } });
  ok(`м9: импортирована только неделя раньше устаза ${JSON.stringify(r9)}`, r9.weeks === 1
    && (await row(`select count(*)::int c from week_pages where user_id = $1 and week_start = $2`, [V.st3, addD(cur, -21)])).c === 1);
  const w9 = await row(`select page_a, imported from week_pages where user_id = $1 and week_start = $2`, [V.st3, addD(cur, -7)]);
  ok('м9: неделя cur−7 (500/501) из файла не импортирована', !w9 || (w9.page_a !== 500 && w9.imported === false));
  // Миграция 23: своя цепочка ученика больше не продолжается — у группы нет страницы, значит и у ученика нет;
  // после «Изменить для всех» — страница группы, прошлые недели из файла не трогаются
  ok('group-page: без страницы группы своя цепочка не продолжается', (await asU(V.st3, `select student_week() r`)).rows[0].r.assigned === false);
  await asU(V.ust, `select set_group_page($1, 70)`, [gid]);
  ok('group-page: после страницы группы — 70; личные исключения st (64) и st2 (300) не тронуты',
    (await asU(V.st3, `select student_week() r`)).rows[0].r.page_a === 70
    && (await asU(V.st, `select student_week() r`)).rows[0].r.page_a === 64 && (await asU(V.st2, `select student_week() r`)).rows[0].r.page_a === 300
    && (await row(`select count(*)::int c from week_pages where user_id = $1 and imported`, [V.st3])).c === 1);

  // ----- Права: только ученик и только себе -----
  for (const n of ['ust', 'own', 'out', 'own2']) await expectCode(`AC-42–44: import_legacy от ${n}`, 'forbidden', imp(V[n], file));
  await expectDenied('AC-44: import_legacy от анонима', asU(null, `select import_legacy('{}'::jsonb)`));
  await expectCode('AC-45: удалённый из группы', 'forbidden', imp(V.gone, file));
  ok('после отказов у устаза, владельцев и постороннего строк нет', (await row(`select count(*)::int c from readings where user_id not in ($1, $2)`, [V.st, V.st2])).c === 0
    && (await row(`select count(*)::int c from word_marks where user_id not in ($1, $2)`, [V.st, V.st2])).c === 0);
  ok('прочтения импорта — только в группе ученика', (await row(`select count(*)::int c from readings where gym_id <> $1`, [gid])).c === 0);
  ok('import_legacy: security definer, search_path = public', await row(`select prosecdef s, proconfig c from pg_proc where proname = 'import_legacy'`)
    .then(r => r.s === true && String(r.c).includes('search_path=public')));
  await expectDenied('hifz_safe_date недоступна ученику', asU(V.st, `select hifz_safe_date('2026-01-04')`));

  // ----- Окна напоминаний (ревью этапа 5, замечание 1; м2–м5) -----
  // Группа 1: уроки Вс 18:00 и Чт 21:00, утро 08:00. Группа 2: урок в Чт 19:00, утро 16:00 (прямо в таблице — в обход м4).
  await q(`update gyms set lesson_thu = '19:00', morning_at = '16:00' where id = $1`, [gid2]);
  const W1 = '2026-03-01';
  // Обе недели окна (до и после урока 08.03) — своими строками: страницы группы в марте нет (миграция 23 не выводит
  // неделю от своей прошлой строки ученика)
  for (const n of ['ev1', 'ev2', 'ev3', 'ev4']) {
    await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 64, 65, 30), ($1, $2, $4, 66, 67, 30)`,
      [['ev2', 'ev3'].includes(n) ? gid2 : gid, V[n], W1, '2026-03-08']);
  }
  let rid6 = 0;
  const read6 = async (n, cnt, w, part, at) => {
    for (let i = 0; i < cnt; i++) {
      rid6++;
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, $2, $3, 'page', $4, $5, $6)`,
        [V[n], `00000000-0000-4000-8006-${String(rid6).padStart(12, '0')}`, ['ev2', 'ev3'].includes(n) ? gid2 : gid, w, part, at]);
    }
  };
  await read6('ev1', 30, W1, 'B', '2026-03-06T04:00:00Z');   // ev1, ev2: часть B прошлой недели набрана в пятницу
  await read6('ev2', 30, W1, 'B', '2026-03-06T04:00:00Z');
  const rem = async (iso) => (await row(`select hifz_reminders($1::timestamptz) n`, [iso])).n;
  const nt = async (n, kind, date) => (await row(`select count(*)::int c from notifications where user_id = $1 and kind = $2 and ref = $3`, [V[n], kind, date])).c;
  // (а) воскресенье 2026-03-08
  await rem('2026-03-08T02:05:00Z');   // Вс 08:05: часть B набрана
  ok('AC-39: Вс 08:05, часть B набрана — утреннего нет', await nt('ev1', 'hifz_morning', '2026-03-08') === 0);
  ok('AC-39: Вс 08:05, B не набрана — утреннее есть', await nt('ev4', 'hifz_morning', '2026-03-08') === 1);
  await rem('2026-03-08T10:05:00Z');   // Вс 16:05: утро группы 2, урок ещё не был
  ok('AC-39: утро 16:00, B не набрана — утреннее есть', await nt('ev3', 'hifz_morning', '2026-03-08') === 1);
  ok('AC-39: утро 16:00, B набрана — нет', await nt('ev2', 'hifz_morning', '2026-03-08') === 0);
  await rem('2026-03-08T12:05:00Z');   // Вс 18:05: урок прошёл, новая часть A с 0
  ok('ревью 5 №1 (а): Вс 18:05 после урока — утреннего нет (утро 08:00 — окно 3 ч закрыто)', await nt('ev1', 'hifz_morning', '2026-03-08') === 0);
  ok('ревью 5 №1 (а): Вс 18:05, утро 16:00 — новая часть началась после утра, утреннего нет', await nt('ev2', 'hifz_morning', '2026-03-08') === 0);
  await rem('2026-03-08T14:05:00Z');   // Вс 20:05
  ok('AC-39a: Вс 20:05 после урока — вечернего нет ни у кого',
    (await row(`select count(*)::int c from notifications where kind = 'hifz_evening' and ref = '2026-03-08'`)).c === 0);
  // м3: утреннее досылается не дольше 3 ч после morning_at
  await rem('2026-03-09T05:05:00Z');   // Пн 11:05 — окно 08:00–11:00 закрыто
  ok('м3: Пн 11:05 — утреннее уже не досылается', await nt('ev4', 'hifz_morning', '2026-03-09') === 0);
  await rem('2026-03-10T04:55:00Z');   // Вт 10:55 — ещё можно
  const m10 = await row(`select expires_at from notifications where user_id = $1 and kind = 'hifz_morning' and ref = '2026-03-10'`, [V.ev4]);
  ok('м2: утреннее — expires_at = morning_at + 3 ч', m10 && new Date(m10.expires_at).toISOString() === '2026-03-10T05:00:00.000Z');
  // (б) четверг 2026-03-12: ev1 набрал часть A
  await read6('ev1', 30, '2026-03-08', 'A', '2026-03-09T04:00:00Z');
  await rem('2026-03-12T14:05:00Z');   // Чт 20:05: группа 1 — до урока 21:00; группа 2 — урок в 19:00 уже был
  ok('AC-39a: Чт 20:05, A набрана — вечернего нет', await nt('ev1', 'hifz_evening', '2026-03-12') === 0);
  ok('AC-39a: Чт 20:05 до урока 21:00, A не набрана — вечернее есть', await nt('ev4', 'hifz_evening', '2026-03-12') === 1);
  ok('AC-39a: Чт 20:05 после урока 19:00 — вечернего нет', await nt('ev3', 'hifz_evening', '2026-03-12') === 0);
  const e12 = await row(`select expires_at from notifications where user_id = $1 and kind = 'hifz_evening' and ref = '2026-03-12'`, [V.ev4]);
  ok('м2: вечернее — expires_at = 22:00', new Date(e12.expires_at).toISOString() === '2026-03-12T16:00:00.000Z');
  await rem('2026-03-12T15:05:00Z');   // Чт 21:05: урок прошёл 5 минут назад
  ok('ревью 5 №1 (б): Чт 21:05 — вечернего по новой части нет', await nt('ev1', 'hifz_evening', '2026-03-12') === 0);
  const l12 = await row(`select expires_at from notifications where user_id = $1 and kind = 'hifz_lesson' and ref = '2026-03-08:A'`, [V.ev4]);
  ok('м2: урочное — expires_at = начало урока', l12 && new Date(l12.expires_at).toISOString() === '2026-03-12T15:00:00.000Z');
  await rem('2026-03-10T14:05:00Z');   // Вт 20:05 — обычный день
  ok('AC-39a: Вт 20:05 — вечернее приходит', await nt('ev4', 'hifz_evening', '2026-03-10') === 1 && await nt('ev3', 'hifz_evening', '2026-03-10') === 1);
  ok('м1: ученик без страниц недели — ничего', (await row(`select count(*)::int c from notifications where user_id = $1`, [V.st2])).c === 0);

  // claim_notifications: просроченное и удалённый из группы не отправляются (м2, м5)
  await q(`update notifications set sent_at = now()`);
  await q(`insert into notifications (user_id, kind, text, ref, expires_at) values ($1, 'hifz_evening', 'exp', 'e1', now() - interval '1 minute'),
           ($1, 'hifz_lesson', 'live', 'e2', now() + interval '1 hour'), ($2, 'hifz_remark', 'gone', 'e3', null)`, [V.ev4, V.ev3]);
  await q(`delete from gym_members where user_id = $1`, [V.ev3]);
  await d6.exec(`set role service_role`);
  const cl = (await d6.query(`select * from claim_notifications(10)`)).rows;
  await d6.exec('reset role');
  ok('м2: просроченное не отправляется, живое — да', cl.length === 1 && cl[0].text === 'live'
    && (await row(`select sent_at from notifications where text = 'exp'`)).sent_at === null);
  ok('м5: удалённому из группы — not_member, не отправляется', (await row(`select error from notifications where text = 'gone'`)).error === 'not_member');

  // м4: «Утреннее напоминание» — с 05:00 до 12:00
  const ugs = (who, morning) => asU(who, `select * from update_group_settings($1, null, null, $2::time, null)`, [gid, morning]);
  await expectCode('м4: утро 04:30', 'invalid_morning', ugs(V.ust, '04:30'));
  await expectCode('м4: утро 12:30', 'invalid_morning', ugs(V.ust, '12:30'));
  ok('м4: утро 06:00 — сохраняется', (await ugs(V.ust, '06:00')).rows[0].morning_at === '06:00:00');
  await expectCode('update_group_settings от ученика — forbidden', 'forbidden', ugs(V.st, '06:00'));
  await d6.close();
}

// ===== Этап 7 (group-page) =====
console.log('\n===== Этап 7: страница группы (group-page) =====');
{
  // Отдельная БД: права на новые RPC, страница группы и исключения, напоминания и перенос данных прода (миграция 23).
  const d7 = await freshDb();
  await applyMigrations(d7);
  const q = (sql, params = []) => d7.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asU = async (uid, sql, params = []) => {
    await d7.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'};`);
    try { return await d7.query(sql, params); } finally { await d7.exec('reset role'); }
  };
  const err = async (label, code, p) => { try { await p; ok(`${label} — ожидалась ошибка ${code}`, false); } catch (e) { ok(`${label} → ${e.message}`, code === 'denied' ? /permission denied/.test(e.message) : e.message === code); } };
  const names = ['own', 'ust', 'a', 'b', 'c', 'out', 'own2', 'ust2', 'z', 'late'];
  const V = Object.fromEntries(names.map((n, i) => [n, `7${String(i).padStart(7, '0')}-0000-4000-8000-000000000007`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [V[n], 7000 + i, n]);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 7', 'RMD777') returning id`)).id;
  const gid2 = (await row(`insert into gyms (name, invite_code) values ('Группа 7б', 'RMD778') returning id`)).id;
  for (const [n, role, g] of [['own', 'owner', gid], ['ust', 'ustaz', gid], ['a', 'student', gid], ['b', 'student', gid], ['c', 'student', gid],
    ['own2', 'owner', gid2], ['ust2', 'ustaz', gid2], ['z', 'student', gid2]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }
  const cur = (await row(`select hifz_week_at($1, now())::text w`, [gid])).w;
  const addD = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const sw = async (n) => (await asU(V[n], `select student_week() r`)).rows[0].r;
  const gp = (who, g = gid) => asU(who, `select group_page($1) r`, [g]);
  const sgp = (who, page, g = gid) => asU(who, `select set_group_page($1, $2) r`, [g, page]);
  const csp = (who, user, g = gid) => asU(who, `select * from clear_student_page($1, $2)`, [g, user]);

  for (const f of ['group_page', 'set_group_page', 'clear_student_page', 'ensure_group_week', 'hifz_group_page_json']) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  ok('RLS включена на group_week_pages', (await row(`select relrowsecurity r from pg_class where oid = 'public.group_week_pages'::regclass`)).r === true);

  // ----- Пока у группы нет страницы -----
  const g0 = (await gp(V.ust)).rows[0].r;
  ok('group_page: у новой группы страницы нет', g0.assigned === false && g0.page_a === null && g0.week_start === cur);
  ok('ученик без страницы группы — «Страница не назначена»', (await sw('a')).assigned === false && (await sw('a')).group_page_a === null);
  await err('clear_student_page без страницы группы', 'no_group_page', csp(V.ust, V.a));

  // ----- Права: set_group_page -----
  await err('ученик ставит страницу группы', 'forbidden', sgp(V.a, 10));
  await err('устаз чужой группы ставит странице группы 1', 'forbidden', sgp(V.ust2, 10));
  await err('владелец чужой группы ставит странице группы 1', 'forbidden', sgp(V.own2, 10));
  await err('посторонний ставит страницу группы', 'forbidden', sgp(V.out, 10));
  await err('аноним ставит страницу группы', 'denied', sgp(null, 10));
  await err('устаз группы 1 — странице группы 2', 'forbidden', sgp(V.ust, 10, gid2));
  await err('страница 0', 'invalid_page', sgp(V.ust, 0));
  await err('страница 605', 'invalid_page', sgp(V.ust, 605));
  await err('страница null', 'invalid_page', sgp(V.ust, null));
  ok('после отказов у группы страницы нет', (await row(`select count(*)::int c from group_week_pages`)).c === 0);
  // ----- Права: group_page, clear_student_page -----
  await err('group_page от ученика', 'forbidden', gp(V.a));
  await err('group_page от устаза чужой группы', 'forbidden', gp(V.ust2));
  await err('group_page от постороннего', 'forbidden', gp(V.out));
  await err('group_page от анонима', 'denied', gp(null));
  await err('clear_student_page от ученика (себе)', 'forbidden', csp(V.a, V.a));
  await err('clear_student_page от устаза чужой группы', 'forbidden', csp(V.ust2, V.a));
  await err('clear_student_page: устаз группы 1 — ученику группы 2', 'forbidden', csp(V.ust, V.z));
  await err('clear_student_page от постороннего', 'forbidden', csp(V.out, V.a));
  await err('clear_student_page от анонима', 'denied', csp(null, V.a));
  await err('clear_student_page: устазу (у staff нет страниц)', 'not_a_student', csp(V.own, V.ust));

  // ----- Устаз ставит страницу группы: сразу у всех -----
  const s1 = (await sgp(V.ust, 64)).rows[0].r;
  ok('set_group_page: A 64 · B 65, неделя текущая', s1.assigned && s1.page_a === 64 && s1.page_b === 65 && s1.week_start === cur && s1.auto === false);
  const ga = await sw('a');
  ok('ученик сразу видит страницу группы (Чтение/Неделя)', ga.assigned && ga.page_a === 64 && ga.page_b === 65 && ga.personal === false && ga.group_page_a === 64);
  const part = (await row(`select hifz_current_part($1, now()) p`, [gid])).p;
  const op = (n, k) => ({ id: `0000000${k}-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, op: 'add', kind: 'page', week: cur, part, at: Date.now() - 60_000 + n * 1000 });
  const r1 = (await asU(V.a, `select sync_reps($1::jsonb) r`, [JSON.stringify([op(1, 7), op(2, 7)])])).rows[0].r;
  ok('ученик читает по странице группы (sync_reps → ok)', r1.results.every((x) => x.status === 'ok'));
  const list = (await asU(V.ust, `select group_students($1) r`, [gid])).rows[0].r;
  ok('group_students: у всех учеников страница группы, без исключений', list.length === 3 && list.every((x) => x.assigned && x.page_a === 64 && x.personal === false));
  ok('владелец тоже ставит странице группы и читает её', (await sgp(V.own, 64)).rows[0].r.page_a === 64 && (await gp(V.own)).rows[0].r.page_a === 64);

  // ----- Исключение: личная страница ученику на эту неделю -----
  const ex = (await asU(V.ust, `select * from assign_page($1, $2, 300)`, [gid, V.b])).rows[0];
  ok('assign_page: личная страница 300 — исключение недели', ex.page_a === 300 && ex.page_b === 301 && ex.personal === true);
  ok('ученик с исключением видит свою страницу и страницу группы', (await sw('b')).page_a === 300 && (await sw('b')).personal === true && (await sw('b')).group_page_a === 64);
  ok('group_page: исключений 1', (await gp(V.ust)).rows[0].r.personal === 1);
  const same = (await asU(V.ust, `select * from assign_page($1, $2, 64)`, [gid, V.c])).rows[0];
  ok('assign_page: страница, равная странице группы, — не исключение', same.page_a === 64 && same.personal === false);
  // ----- «Изменить для всех»: исключение остаётся, остальные — на новой странице, прочтения на месте -----
  const s2 = (await sgp(V.ust, 604)).rows[0].r;
  ok('set_group_page 604 → B = 1', s2.page_a === 604 && s2.page_b === 1);
  const a2 = await sw('a');
  ok('после смены — у ученика 604·1, прочтения недели на месте', a2.page_a === 604 && a2.page_b === 1 && a2.parts[part].count === 2);
  ok('исключение (300) не тронуто сменой страницы группы', (await sw('b')).page_a === 300 && (await sw('b')).personal === true);
  ok('следующая неделя группы — +2 с переносом 604 → 2·3', (await row(`select (ensure_group_week($1, $2::date)).page_a a`, [gid, addD(cur, 7)])).a === 2
    && (await row(`select (ensure_week($1, $2, $3::date)).page_b b`, [gid, V.a, addD(cur, 7)])).b === 3);
  ok('следующая неделя ученика с исключением — снова по группе (2)', (await row(`select (ensure_week($1, $2, $3::date)).page_a a`, [gid, V.b, addD(cur, 7)])).a === 2);
  ok('будущие недели не записаны', (await row(`select count(*)::int c from group_week_pages where week_start > $1`, [cur])).c === 0
    && (await row(`select count(*)::int c from week_pages where week_start > $1`, [cur])).c === 0);
  // ----- «Как у группы» -----
  const cl = (await csp(V.ust, V.b)).rows[0];
  ok('clear_student_page: снова страница группы 604·1', cl.page_a === 604 && cl.page_b === 1 && cl.personal === false);
  ok('group_page: исключений 0', (await gp(V.ust)).rows[0].r.personal === 0);
  ok('владелец снимает исключение', (await asU(V.ust, `select * from assign_page($1, $2, 5)`, [gid, V.b])).rows[0].personal === true
    && (await csp(V.own, V.b)).rows[0].page_a === 604);
  // ----- «Сдал / Не сдал» не меняют страницу группы -----
  await asU(V.ust, `select * from set_part_verdict($1, $2, $3::date, 'A', false, 'повтори')`, [gid, V.a, cur]);
  ok('«Не сдал» — страница ученика и группы прежние, следующая неделя +2',
    (await sw('a')).page_a === 604 && (await gp(V.ust)).rows[0].r.page_a === 604
    && (await row(`select (ensure_week($1, $2, $3::date)).page_a a`, [gid, V.a, addD(cur, 7)])).a === 2);
  // ----- Вступивший позже -----
  await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'student')`, [gid, V.late]);
  ok('вступивший позже сразу на странице группы', (await sw('late')).page_a === 604);
  // ----- RLS group_week_pages -----
  const seenG = async (who) => (await asU(who, `select count(*)::int c from group_week_pages where gym_id = $1`, [gid])).rows[0].c;
  ok('RLS group_week_pages: ученик и устаз своей группы видят', await seenG(V.a) === 1 && await seenG(V.ust) === 1);
  ok('RLS group_week_pages: чужая группа и посторонний — пусто', await seenG(V.ust2) === 0 && await seenG(V.z) === 0 && await seenG(V.out) === 0);
  await err('RLS group_week_pages: аноним не читает', 'denied', asU(null, `select count(*) from group_week_pages`));
  const upd = await asU(V.ust, `update group_week_pages set page_a = 1 where gym_id = $1`, [gid]).catch((e) => e);
  ok('group_week_pages: устаз не правит в обход RPC', upd instanceof Error || upd.affectedRows === 0);
  await err('group_week_pages: ученик не вставляет в обход RPC', 'denied', asU(V.a, `insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, $2, 1, 2)`, [gid2, cur]));
  const upw = await asU(V.a, `update week_pages set personal = true, page_a = 1 where user_id = auth.uid()`).catch((e) => e);
  ok('week_pages: ученик не ставит себе исключение в обход RPC', upw instanceof Error || upw.affectedRows === 0);

  // ----- Импорт: прошлые недели — история, текущая — страница группы -----
  const pw = { [addD(cur, -7)]: { a: 10, b: 11 } };
  const imp = (await asU(V.c, `select import_legacy($1::jsonb) r`, [JSON.stringify({ events: [], marks: {}, pw })])).rows[0].r;
  ok(`импорт: прошлая неделя — история (${JSON.stringify(imp)}), текущая — страница группы`, imp.weeks === 1 && (await sw('c')).page_a === 604
    && (await row(`select imported from week_pages where user_id = $1 and week_start = $2`, [V.c, addD(cur, -7)])).imported === true);

  // ----- Напоминания: ученик без своих строк, но в группе со страницей (март 2026, Вс 01.03) -----
  const gidR = (await row(`insert into gyms (name, invite_code) values ('Медресе 7р', 'RMD779') returning id`)).id;
  const rU = '70000099-0000-4000-8000-000000000007';
  await q(`insert into auth.users values ($1)`, [rU]);
  await q(`insert into profiles (id, tg_id, display_name) values ($1, 7099, 'rem')`, [rU]);
  await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'student')`, [gidR, rU]);
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, '2026-02-22', 62, 63, false)`, [gidR]);
  await row(`select hifz_reminders('2026-03-02T02:05:00Z'::timestamptz) n`);   // Пн 08:05
  const mt = await row(`select text from notifications where user_id = $1 and kind = 'hifz_morning'`, [rU]);
  ok(`напоминание по странице группы (+2 от прошлой недели группы): ${mt?.text}`, Boolean(mt?.text?.includes('стр. 64')));

  // ----- Перенос данных прода (миграция 23 поверх данных миграций 13–22) -----
  const before23 = (f) => f < '20261217000023';
  const lg = await freshDb();
  await applyMigrations(lg, before23);
  const L = Object.fromEntries(['o', 'p1', 'p2', 'p3', 'p4', 'q1', 'e1'].map((n, i) => [n, `9${String(i).padStart(7, '0')}-0000-4000-8000-000000000023`]));
  for (const [n, id] of Object.entries(L)) {
    await lg.query(`insert into auth.users values ($1)`, [id]);
    await lg.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, 9300 + Object.keys(L).indexOf(n), n]);
  }
  const lgA = (await lg.query(`insert into gyms (name, invite_code) values ('Прод А', 'PRODAA') returning id`)).rows[0].id;
  const lgB = (await lg.query(`insert into gyms (name, invite_code) values ('Прод Б', 'PRODBB') returning id`)).rows[0].id;
  const lgE = (await lg.query(`insert into gyms (name, invite_code) values ('Пустая', 'PRODEE') returning id`)).rows[0].id;
  for (const [n, g, role] of [['o', lgA, 'owner'], ['p1', lgA, 'student'], ['p2', lgA, 'student'], ['p3', lgA, 'student'], ['p4', lgA, 'student'],
    ['q1', lgB, 'student'], ['e1', lgE, 'student']]) {
    await lg.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, L[n], role]);
  }
  const lcur = (await lg.query(`select hifz_week_at($1, now())::text w`, [lgA])).rows[0].w;
  // Группа А: p1, p2 — 100 на текущей неделе; p3 — 200; p4 — 98 две недели назад (старая цепочка: 98 → 100 → 102)
  await lg.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, auto) values
    ($1, $2, $6, 100, 101, 30, false), ($1, $3, $6, 100, 101, 30, false), ($1, $4, $6, 200, 201, 30, false), ($1, $5, $7, 98, 99, 30, false)`,
    [lgA, L.p1, L.p2, L.p3, L.p4, lcur, addD(lcur, -14)]);
  // Группа Б: только прошлая неделя у единственного ученика → по старым правилам текущая = 52
  await lg.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 50, 51, 30)`, [lgB, L.q1, addD(lcur, -7)]);
  try { await applyMigrations(lg, (f) => !before23(f)); ok('миграция 23 применяется поверх данных прода', true); }
  catch (e) { ok('миграция 23 применяется поверх данных прода: ' + e.message, false); }
  const gA = (await lg.query(`select page_a, page_b, auto from group_week_pages where gym_id = $1 and week_start = $2`, [lgA, lcur])).rows[0];
  ok(`перенос: страница группы А — самая частая (${gA?.page_a})`, gA?.page_a === 100 && gA.page_b === 101 && gA.auto === false);
  const pers = Object.fromEntries((await lg.query(`select user_id, page_a, personal from week_pages where gym_id = $1 and week_start = $2`, [lgA, lcur])).rows.map(r => [r.user_id, r]));
  ok('перенос: p1, p2 (100) и p4 (98 → 102 по старой цепочке) — p1, p2 на группе, p3 (200) и p4 (102) — исключения',
    pers[L.p1].personal === false && pers[L.p2].personal === false && pers[L.p3].personal === true && pers[L.p3].page_a === 200
    && pers[L.p4].page_a === 102 && pers[L.p4].personal === true);
  ok('перенос: группа Б — страница группы 52 (от старой цепочки ученика)',
    (await lg.query(`select page_a from group_week_pages where gym_id = $1 and week_start = $2`, [lgB, lcur])).rows[0]?.page_a === 52);
  ok('перенос: группа без страниц у учеников — без страницы группы', (await lg.query(`select count(*)::int c from group_week_pages where gym_id = $1`, [lgE])).rows[0].c === 0);
  ok('перенос: строки недель не потеряны', (await lg.query(`select count(*)::int c from week_pages`)).rows[0].c >= 6);
  ok('перенос: следующая неделя — +2 от группы у всех, включая исключения',
    (await lg.query(`select (ensure_week($1, $2, $3::date)).page_a a`, [lgA, L.p1, addD(lcur, 7)])).rows[0].a === 102
    && (await lg.query(`select (ensure_week($1, $2, $3::date)).page_a a`, [lgA, L.p3, addD(lcur, 7)])).rows[0].a === 102);
  await lg.close();
  await d7.close();
}

// ===== Этап 8 (chat-report) =====
console.log('\n===== Этап 8: отчёт по чтению в Telegram-группу (chat-report) =====');
{
  // Отдельная БД: неделя с Вс 2026-03-01 (уроки по умолчанию Вс 18:00 и Чт 21:00, Бишкек = UTC+6).
  const d8 = await freshDb();
  await applyMigrations(d8);
  const q = (sql, params = []) => d8.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  // uid: строка — authenticated с этим sub; '' — authenticated без sub; null — anon; 'service' — service_role
  const asU = async (uid, sql, params = []) => {
    const role = uid === 'service' ? 'service_role' : uid === null ? 'anon' : 'authenticated';
    await d8.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid && uid !== 'service' ? uid : ''}', false); set role ${role};`);
    try { return await d8.query(sql, params); } finally { await d8.exec('reset role'); }
  };
  const err = async (label, code, p) => { try { await p; ok(`${label} — ожидалась ошибка ${code}`, false); } catch (e) { ok(`${label} → ${e.message}`, code === 'denied' ? /permission denied/.test(e.message) : e.message === code); } };
  const names = ['own', 'ust', 's1', 's2', 's3', 's4', 's5', 's6', 'off', 'gone', 'nop', 'own2', 'ust2', 'z', 'out', 'own3'];
  const V = Object.fromEntries(names.map((n, i) => [n, `8${String(i).padStart(7, '0')}-0000-4000-8000-000000000008`]));
  const TGc = Object.fromEntries(names.map((n, i) => [n, 8000 + i]));
  for (const n of names) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name, notify) values ($1, $2, $3, $4)`, [V[n], TGc[n], n, n !== 'off']);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 8', 'RMD888') returning id`)).id;
  const gid2 = (await row(`insert into gyms (name, invite_code) values ('Группа 8б', 'RMD889') returning id`)).id;
  const gid3 = (await row(`insert into gyms (name, invite_code) values ('Пустая 8', 'RMD880') returning id`)).id;
  for (const [n, role, g] of [['own', 'owner', gid], ['ust', 'ustaz', gid], ['s1', 'student', gid], ['s2', 'student', gid], ['s3', 'student', gid],
    ['s4', 'student', gid], ['s5', 'student', gid], ['s6', 'student', gid], ['off', 'student', gid], ['gone', 'student', gid], ['nop', 'student', gid],
    ['own2', 'owner', gid2], ['ust2', 'ustaz', gid2], ['z', 'student', gid2], ['own3', 'owner', gid3]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }
  const W = '2026-03-01';
  const C1 = -1001000000001, C2 = -1001000000002, C3 = -1001000000003;
  const code = (who, g = gid) => asU(who, `select chat_link_code($1) r`, [g]);
  const st = (who, g = gid) => asU(who, `select group_chat_status($1) r`, [g]);
  const sw8 = (who, on, g = gid) => asU(who, `select set_chat_report($1, $2) r`, [g, on]);
  const unl = (who, g = gid) => asU(who, `select unlink_group_chat($1) r`, [g]);
  const link = async (c, tg, chat, type = 'supergroup', title = 'Шакирттер') =>
    (await asU('service', `select link_group_chat($1, $2, $3, $4, $5) r`, [c, tg, chat, type, title])).rows[0].r;
  const chatOf = async (g = gid) => row(`select * from group_chats where gym_id = $1`, [g]);

  // ----- Безопасность -----
  const FUNCS = ['chat_link_code', 'group_chat_status', 'set_chat_report', 'unlink_group_chat', 'link_group_chat',
    'hifz_chat_status_json', 'hifz_chat_new_code'];
  for (const f of FUNCS) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  for (const t of ['group_chats', 'chat_link_codes', 'chat_reports']) {
    ok(`RLS включена на ${t}`, (await row(`select relrowsecurity r from pg_class where oid = $1::regclass`, ['public.' + t])).r === true);
  }

  // ----- Права: 4 RPC экрана «Группа» (CR-21…23) -----
  for (const [label, call] of [['chat_link_code', code], ['group_chat_status', st], ['set_chat_report', (w, g) => sw8(w, false, g)], ['unlink_group_chat', unl]]) {
    await err(`${label}: ученик → forbidden (CR-21)`, 'forbidden', call(V.s1));
    await err(`${label}: устаз чужой группы → forbidden (CR-22)`, 'forbidden', call(V.ust2));
    await err(`${label}: владелец чужой группы → forbidden (CR-22)`, 'forbidden', call(V.own2));
    await err(`${label}: посторонний → forbidden (CR-23)`, 'forbidden', call(V.out));
    await err(`${label}: аноним → отказ прав (CR-23)`, 'denied', call(null));
    await err(`${label}: authenticated без sub → not_authenticated`, 'not_authenticated', call(''));
    await err(`${label}: группа null → forbidden`, 'forbidden', call(V.ust, null));
  }
  await err('chat_link_code: устаз группы 1 — для группы 2 → forbidden', 'forbidden', code(V.ust, gid2));
  ok('после отказов кодов нет', (await row(`select count(*)::int c from chat_link_codes`)).c === 0);

  // ----- Статус до привязки -----
  const s0 = (await st(V.ust)).rows[0].r;
  ok('статус: не привязан, кода нет', s0.linked === false && s0.pending_code === null && s0.title === null && s0.blocked === false);
  ok('статус владельца — тот же', (await st(V.own)).rows[0].r.linked === false);
  await err('set_chat_report без привязки → not_linked', 'not_linked', sw8(V.ust, false));

  // ----- Код (CR-2) -----
  const k1 = (await code(V.ust)).rows[0].r;
  ok(`код: 8 символов A–Z, 2–9 без I и O (${k1.code})`, /^[A-HJ-NP-Z2-9]{8}$/.test(k1.code));
  ok('код: действует 15 минут', Math.abs(k1.expires_at - Date.now() - 15 * 60_000) < 60_000);
  ok('код: команда /link@TopTeam07Bot КОД', k1.command === `/link@TopTeam07Bot ${k1.code}`);
  const s1st = (await st(V.ust)).rows[0].r;
  ok('статус: показан действующий код', s1st.pending_code?.code === k1.code && s1st.pending_code.expires_at === k1.expires_at);
  ok('статус не отдаёт chat_id', !JSON.stringify(s1st).includes('chat_id'));
  const k2 = (await code(V.own)).rows[0].r;
  ok('новый код (владелец) гасит прежний', k2.code !== k1.code
    && (await row(`select expires_at <= now() x from chat_link_codes where code = $1`, [k1.code])).x === true
    && (await st(V.ust)).rows[0].r.pending_code.code === k2.code);
  const codes = new Set();
  for (let i = 0; i < 30; i++) codes.add((await row(`select hifz_chat_new_code() c`)).c);
  ok('коды случайные (30 разных подряд)', codes.size === 30 && [...codes].every((c) => /^[A-HJ-NP-Z2-9]{8}$/.test(c)));

  // ----- Привязка (CR-3…CR-5) -----
  ok('прежний (погашенный) код → bad_code', (await link(k1.code, TGc.ust, C1)).error === 'bad_code');
  ok('private-чат → not_group', (await link(k2.code, TGc.ust, TGc.ust, 'private')).error === 'not_group');
  ok('канал → not_group', (await link(k2.code, TGc.ust, C1, 'channel')).error === 'not_group');
  for (const n of ['s1', 'ust2', 'own2', 'out']) {
    ok(`отправитель ${n} → not_staff`, (await link(k2.code, TGc[n], C1)).error === 'not_staff');
  }
  ok('незарегистрированный tg_id → not_staff', (await link(k2.code, 99999, C1)).error === 'not_staff');
  ok('неверный код → bad_code', (await link('ZZZZZZZZ', TGc.ust, C1)).error === 'bad_code');
  ok('после отказов привязки нет', (await row(`select count(*)::int c from group_chats`)).c === 0);
  const l1 = await link(k2.code.toLowerCase(), TGc.ust, C1, 'group', 'Шакирттер <8>');
  ok(`устаз привязывает кодом владельца, код без учёта регистра (${JSON.stringify(l1)})`, l1.ok === true && l1.gym_name === 'Медресе 8');
  const gc1 = await chatOf();
  ok('привязка: chat_id, тип, название, включено, linked_by = устаз', Number(gc1.chat_id) === C1 && gc1.chat_type === 'group'
    && gc1.title === 'Шакирттер <8>' && gc1.enabled === true && gc1.linked_by === V.ust);
  ok('код погашен: used_at, used_chat_id', (await row(`select used_at is not null u, used_chat_id c from chat_link_codes where code = $1`, [k2.code])).u === true);
  ok('тот же код второй раз → bad_code', (await link(k2.code, TGc.ust, C1)).error === 'bad_code');
  const s2st = (await st(V.ust)).rows[0].r;
  ok('статус: привязан, название, включён, кода нет, отчётов не было', s2st.linked && s2st.title === 'Шакирттер <8>' && s2st.enabled
    && s2st.pending_code === null && s2st.last_report_at === null && !JSON.stringify(s2st).includes(String(C1)));
  // Просроченный код
  const k3 = (await code(V.ust)).rows[0].r;
  await q(`update chat_link_codes set expires_at = now() - interval '1 second' where code = $1`, [k3.code]);
  ok('просроченный код → bad_code', (await link(k3.code, TGc.ust, C1)).error === 'bad_code');
  // Чат группы 2 кодом группы 1 → chat_taken
  const kg2 = (await code(V.ust2, gid2)).rows[0].r;
  ok('устаз группы 2 привязывает свой чат', (await link(kg2.code, TGc.ust2, C2, 'supergroup', 'Топ 2')).ok === true);
  const k4 = (await code(V.own)).rows[0].r;
  ok('чат группы 2 кодом группы 1 → chat_taken', (await link(k4.code, TGc.own, C2)).error === 'chat_taken');
  ok('после chat_taken привязки прежние', Number((await chatOf()).chat_id) === C1 && Number((await chatOf(gid2)).chat_id) === C2
    && (await row(`select used_at from chat_link_codes where code = $1`, [k4.code])).used_at === null);
  // Повтор тем же чатом той же группы — ok; блокировка и выключение сбрасываются
  await q(`update group_chats set enabled = false, blocked_at = now(), blocked_reason = 'kicked', last_report_at = now() where gym_id = $1`, [gid]);
  ok('повторная привязка того же чата — ok', (await link(k4.code, TGc.own, C1, 'supergroup', 'Шакирттер')).ok === true);
  const gc2 = await chatOf();
  ok('после привязки: enabled, blocked сброшен, тот же чат — дата отчёта прежняя', gc2.enabled && gc2.blocked_at === null
    && gc2.blocked_reason === null && gc2.last_report_at !== null && gc2.chat_type === 'supergroup' && gc2.linked_by === V.own);
  // Другой чат заменяет прежний (CR-5)
  const k5 = (await code(V.ust)).rows[0].r;
  ok('привязка другого чата — ok', (await link(k5.code, TGc.ust, C3, 'supergroup', 'Новый чат')).ok === true);
  const gc3 = await chatOf();
  ok('CR-5: одна строка, новый chat_id и название, «Отчётов ещё не было»', (await row(`select count(*)::int c from group_chats where gym_id = $1`, [gid])).c === 1
    && Number(gc3.chat_id) === C3 && gc3.title === 'Новый чат' && gc3.last_report_at === null);
  const k6 = (await code(V.ust)).rows[0].r;
  ok('и обратно на прежний чат', (await link(k6.code, TGc.ust, C1, 'supergroup', 'Шакирттер')).ok === true && Number((await chatOf()).chat_id) === C1);

  // ----- Переключатель и отвязка (CR-6, CR-7) -----
  ok('CR-7: устаз выключает отчёт', (await sw8(V.ust, false)).rows[0].r.enabled === false && (await chatOf()).enabled === false);
  ok('CR-7: владелец включает', (await sw8(V.own, true)).rows[0].r.enabled === true);
  ok('CR-7: null не меняет', (await sw8(V.ust, null)).rows[0].r.enabled === true);
  const kg3 = (await code(V.own3, gid3)).rows[0].r;
  ok('владелец группы 3 привязывает чат', (await link(kg3.code, TGc.own3, -1001000000033, 'group', 'Пустая')).ok === true);
  const kp = (await code(V.own3, gid3)).rows[0].r;
  const u3 = (await unl(V.own3, gid3)).rows[0].r;
  ok('CR-6: отвязка → не привязан, код погашен', u3.linked === false && u3.pending_code === null
    && (await row(`select count(*)::int c from group_chats where gym_id = $1`, [gid3])).c === 0
    && (await row(`select expires_at <= now() x from chat_link_codes where code = $1`, [kp.code])).x === true);
  ok('CR-6: отвязка без привязки — без ошибки', (await unl(V.own3, gid3)).rows[0].r.linked === false);
  const kg3b = (await code(V.own3, gid3)).rows[0].r;
  ok('группа 3 снова привязана (для отчётов ниже)', (await link(kg3b.code, TGc.own3, -1001000000033, 'group', 'Пустая')).ok === true);

  // ----- Таблицы напрямую: никто, кроме RPC (CR-21) -----
  for (const [who, label] of [[V.s1, 'ученик'], [V.ust, 'устаз'], [V.out, 'посторонний'], [null, 'аноним']]) {
    for (const t of ['group_chats', 'chat_link_codes', 'chat_reports']) {
      await err(`${t}: ${label} не читает напрямую`, 'denied', asU(who, `select * from ${t}`));
    }
    await err(`group_chats: ${label} не вставляет`, 'denied', asU(who, `insert into group_chats (gym_id, chat_id, chat_type, title) values ($1, 1, 'group', 'x')`, [gid2]));
    await err(`group_chats: ${label} не правит`, 'denied', asU(who, `update group_chats set enabled = false`));
    await err(`chat_link_codes: ${label} не вставляет`, 'denied', asU(who, `insert into chat_link_codes (code, gym_id, created_by, expires_at) values ('ABCDEFGH', $1, $2, now())`, [gid, V.ust]));
    await err(`chat_reports: ${label} не вставляет`, 'denied', asU(who, `insert into chat_reports (gym_id, kind, ref, payload, expires_at) values ($1, 'daily', 'x', '{}', now())`, [gid]));
    await err(`chat_reports: ${label} не правит`, 'denied', asU(who, `update chat_reports set status = 'sent'`));
  }
  // Служебные функции: только service_role
  for (const [label, sql] of [['link_group_chat', `select link_group_chat('ABCDEFGH', 1, 1, 'group', 'x')`], ['hifz_chat_new_code', `select hifz_chat_new_code()`],
    ['hifz_chat_status_json', `select hifz_chat_status_json('${gid}')`]]) {
    await err(`${label}: ученик → отказ прав`, 'denied', asU(V.s1, sql));
    await err(`${label}: устаз → отказ прав`, 'denied', asU(V.ust, sql));
    await err(`${label}: аноним → отказ прав`, 'denied', asU(null, sql));
  }

  // ===== Отчёты по расписанию: hifz_chat_reports (CR-8…CR-15, CR-25, CR-26, решение 2, поправка о начале урока) =====
  for (const f of ['hifz_chat_roster', 'hifz_chat_reports']) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  // Страницы недели: у группы 1 — свои строки (у nop нет — не в отчёте), у staff тоже (роль отсекает); группа 2 — страница группы
  for (const n of ['own', 'ust', 's1', 's2', 's3', 's4', 's5', 's6', 'off', 'gone']) {
    await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 64, 65, $4)`, [gid, V[n], W, n === 's3' ? 20 : 30]);
  }
  await q(`insert into student_settings (gym_id, user_id, reps) values ($1, $2, 20)`, [gid, V.s3]);
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 10, 11, false)`, [gid2, W]);
  let rid = 0;
  const read = async (n, cnt, at, o = {}) => {
    for (let i = 0; i < cnt; i++) {
      rid++;
      const kind = o.goal ? 'goal' : 'page';
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, goal_id, read_at, created_at, undone_at)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [V[n], `00000000-0000-4000-8000-${String(800000 + rid).padStart(12, '0')}`, o.g ?? gid, kind,
         kind === 'page' ? (o.week ?? W) : null, kind === 'page' ? (o.part ?? 'A') : null, o.goal ?? null, at, o.created ?? at, o.undone ?? null]);
    }
  };
  const SUN_EVE = '2026-03-01T13:00:00Z', MON = '2026-03-02T05:00:00Z';
  for (const n of ['s1', 's2', 'off']) { await read(n, 6, SUN_EVE); await read(n, 6, MON); }
  await read('s3', 20, SUN_EVE);                                                // часть уже набрана (цель 20) — норма 0
  await read('s5', 7, MON); await read('s5', 1, MON, { undone: '2026-03-02T06:00:00Z' });
  const g5 = (await row(`insert into hifz_goals (gym_id, user_id, surah, ayah_from, ayah_to, due_date, by_ustaz) values ($1, $2, 67, 1, 10, '2026-03-05', false) returning id`, [gid, V.s5])).id;
  await read('s5', 3, MON, { goal: g5 });                                       // повторения фрагмента — не чтение страницы
  await read('s6', 8, '2026-03-02T17:00:00Z', { created: '2026-03-02T18:02:00Z' }); // офлайн: пришли после 23:59
  await read('gone', 12, MON);
  await read('z', 8, MON, { g: gid2 });
  await q(`delete from gym_members where user_id = $1`, [V.gone]);
  const rep = async (iso) => (await row(`select hifz_chat_reports($1::timestamptz) n`, [iso])).n;
  const rp = async (kind, ref, g = gid) => row(`select * from chat_reports where gym_id = $1 and kind = $2 and ref = $3`, [g, kind, ref]);
  const nm = (arr) => arr.map((x) => x.name).join(',');
  const countKind = async (kind) => (await row(`select count(*)::int c from chat_reports where kind = $1`, [kind])).c;

  ok('решение 2: Вс 23:59 (день урока) — отчёта нет', await rep('2026-03-01T17:59:00Z') === 0 && await countKind('daily') === 0);
  ok('Пн 23:58 — ещё нет', await rep('2026-03-02T17:58:00Z') === 0);
  ok('CR-8: Пн 23:59 — два отчёта в очереди (группы 1 и 2)', await rep('2026-03-02T17:59:00Z') === 2);
  const d1 = await rp('daily', '2026-03-02');
  const p1 = d1.payload;
  ok(`CR-9: Пн — выполнили off, s1, s2, s3 (${nm(p1.done)}); не выполнили s4, s5, s6 (${nm(p1.missed)})`,
    nm(p1.done) === 'off,s1,s2,s3' && nm(p1.missed) === 's4,s5,s6' && p1.total === 7 && p1.kind === 'daily' && p1.date === '2026-03-02' && p1.dow === 1);
  ok('CR-9: Пн — после урока 6 + сегодня 6 → норма 6, выполнил', p1.done.find((x) => x.name === 's1').target === 6 && p1.done.find((x) => x.name === 's1').read === 6);
  ok('CR-8: часть набрана → норма 0 → выполнил', p1.done.find((x) => x.name === 's3').target === 0);
  ok('CR-8: отменённое и повторения фрагмента не считаются (7 из 8)', p1.missed.find((x) => x.name === 's5').read === 7 && p1.missed.find((x) => x.name === 's5').target === 8);
  ok('CR-12: прочтения, пришедшие после 23:59, не считаются', p1.missed.find((x) => x.name === 's6').read === 0);
  // Миграция 032 (решение 2026-12-24): рядом с нормой дня — прочитано за всю часть и цель части
  const pt = (n) => [...p1.done, ...p1.missed].find((x) => x.name === n);
  ok(`032: за часть — s1 12/30 (${pt('s1').part_read}/${pt('s1').part_target}), s3 20/20, s5 7/30 без отменённого, s6 0/30 без пришедших после 23:59`,
    pt('s1').part_read === 12 && pt('s1').part_target === 30 && pt('s3').part_read === 20 && pt('s3').part_target === 20
    && pt('s5').part_read === 7 && pt('s5').part_target === 30 && pt('s6').part_read === 0);
  ok('CR-13: у не выполнивших есть tg_id для упоминания', Number(p1.missed.find((x) => x.name === 's4').tg_id) === TGc.s4 && p1.done.every((x) => !('tg_id' in x)));
  ok('CR-25, CR-26, решение 10: off (без напоминаний) есть; own, ust, gone, nop — нет',
    [...p1.done, ...p1.missed].every((x) => !['own', 'ust', 'gone', 'nop'].includes(x.name)) && p1.done.some((x) => x.name === 'off'));
  ok('очередь: pending, годен до 00:30', d1.status === 'pending' && new Date(d1.expires_at).toISOString() === '2026-03-02T18:30:00.000Z');
  const d2 = (await rp('daily', '2026-03-02', gid2)).payload;
  ok(`CR-11: группа 2 (страница группы) — выполнили все, missed пуст (${nm(d2.done)})`, nm(d2.done) === 'z' && d2.missed.length === 0 && d2.total === 1);
  const d3 = await rp('daily', '2026-03-02', gid3);
  ok('CR-12: группа без учеников отчёта → skipped / no_students', d3?.status === 'skipped' && d3.error === 'no_students' && d3.payload.total === 0);
  ok('CR-15: повтор в 00:05 — 0 новых, снимок прежний', await rep('2026-03-02T18:05:00Z') === 0
    && await countKind('daily') === 3 && (await rp('daily', '2026-03-02')).payload.missed.find((x) => x.name === 's6').read === 0);
  const dup = await q(`insert into chat_reports (gym_id, kind, ref, payload, expires_at) values ($1, 'daily', '2026-03-02', '{}', now())`, [gid]).then(() => null, (e) => e);
  ok('CR-15: дубль упирается в unique (gym_id, kind, ref)', dup instanceof Error && /unique|duplicate/.test(dup.message));
  // progress-catchup AC-22: + caught_up (дочитавшие прошлые недели), здесь пустой
  const KEYS_D = ['kind', 'date', 'dow', 'total', 'done', 'missed', 'caught_up'];
  const ITEM = ['user_id', 'name', 'tg_id', 'read', 'target', 'part_read', 'part_target']; // + за часть (миграция 032)
  ok('CR-16: payload daily — только нужные ключи, без фрагментов',
    Object.keys(p1).sort().join() === [...KEYS_D].sort().join() && [...p1.done, ...p1.missed].every((x) => Object.keys(x).every((k) => ITEM.includes(k))));

  // Вторник: группа 2 выключена, группа 3 отвязана
  await read('s2', 5, '2026-03-03T05:00:00Z');
  await sw8(V.ust2, false, gid2);
  await unl(V.own3, gid3);
  ok('Вт 23:59 — только группа 1', await rep('2026-03-03T17:59:00Z') === 1);
  const t1 = (await rp('daily', '2026-03-03')).payload;
  const s2t = t1.missed.find((x) => x.name === 's2');
  ok(`CR-9: Вт — до сегодня 12, сегодня 5 → норма 6 → не выполнил (${JSON.stringify(s2t)})`, s2t?.read === 5 && s2t.target === 6 && Number(s2t.tg_id) === TGc.s2);
  ok('CR-7: выключенный отчёт — строки нет', !(await rp('daily', '2026-03-03', gid2)));
  ok('CR-6: отвязанная группа — строки нет', !(await rp('daily', '2026-03-03', gid3)));
  // Среда: cron пропустил 23:59 — отчёт создаётся в 00:10 со снимком на 23:59
  await read('s4', 30, '2026-03-04T05:00:00Z');
  await read('s1', 1, '2026-03-04T18:05:00Z');
  ok('CR-12: Ср — пропущенная минута, отчёт в 00:10', await rep('2026-03-04T18:10:00Z') === 1 && (await rp('daily', '2026-03-04'))?.status === 'pending');
  ok('Чт 23:59 (день урока) — отчёта нет', await rep('2026-03-05T17:59:00Z') === 0 && !(await rp('daily', '2026-03-05')));
  ok('CR-12: Пт — после 00:30 отчёт за прошедший день не создаётся', await rep('2026-03-06T18:31:00Z') === 0 && !(await rp('daily', '2026-03-06')));

  // ----- Урочное (Чт 21:00, сдаваемая часть A недели 01.03) -----
  await read('s6', 30, '2026-03-05T15:00:30Z');                                // после начала урока — не в сдаваемую часть
  ok('CR-14: Чт 20:59 — нет', await rep('2026-03-05T14:59:00Z') === 0 && await countKind('lesson') === 0);
  ok('CR-14: Чт 21:00 — урочное группы 1', await rep('2026-03-05T15:00:00Z') === 1);
  const ls = await rp('lesson', `${W}:A`);
  const lp = ls?.payload;
  ok(`CR-14: дошли s3 (личная цель 20) и s4 (${nm(lp.done)}); не дошли off, s1, s2, s5, s6 (${nm(lp.missed)})`,
    nm(lp.done) === 's3,s4' && nm(lp.missed) === 'off,s1,s2,s5,s6' && lp.total === 7);
  ok('CR-14: личная цель — target 20; прочтения после начала урока не входят', lp.done.find((x) => x.name === 's3').target === 20
    && lp.missed.find((x) => x.name === 's6').read === 8);
  ok('урочное: время урока, день, цель группы', lp.time === '21:00' && lp.dow === 4 && lp.reps === 30 && lp.week === W && lp.part === 'A');
  ok('урочное: годно 30 минут', new Date(ls.expires_at).toISOString() === '2026-03-05T15:30:00.000Z');
  ok('CR-16: payload lesson — только нужные ключи', Object.keys(lp).sort().join() === ['kind', 'week', 'part', 'dow', 'time', 'reps', 'total', 'done', 'missed'].sort().join()
    && [...lp.done, ...lp.missed].every((x) => Object.keys(x).every((k) => ITEM.includes(k))));
  ok('CR-15: 21:05 — 0 новых', await rep('2026-03-05T15:05:00Z') === 0 && await countKind('lesson') === 1);
  await sw8(V.ust2, true, gid2);
  ok('CR-14: 21:11 — окно закрыто, группа 2 (включена снова) урочного не получает', await rep('2026-03-05T15:11:00Z') === 0 && !(await rp('lesson', `${W}:A`, gid2)));
  // Вс 18:00 следующей недели — сдаётся часть B недели 01.03
  await read('s1', 30, '2026-03-06T05:00:00Z', { part: 'B' });
  ok('CR-14: Вс 18:00 — урочные групп 1 и 2', await rep('2026-03-08T12:00:00Z') === 2);
  const lb = (await rp('lesson', `${W}:B`)).payload;
  ok(`CR-14: Вс — часть B недели 01.03, s1 дошёл (${nm(lb.done)})`, lb.part === 'B' && lb.week === W && lb.dow === 0 && lb.time === '18:00' && nm(lb.done) === 's1');
  ok('урочное группы 2 по странице группы', nm((await rp('lesson', `${W}:B`, gid2)).payload.missed) === 'z');
  // Время урока из настроек группы
  await q(`update gyms set lesson_thu = '20:00' where id = $1`, [gid]);
  ok('CR-14: урок в Чт 20:00 — в 19:59 нет', (await rep('2026-03-12T13:59:00Z'), !(await rp('lesson', '2026-03-08:A'))));
  await rep('2026-03-12T14:00:00Z');
  ok('CR-14: …в 20:00 — есть (без страниц недели — skipped)', (await rp('lesson', '2026-03-08:A'))?.error === 'no_students');
  await q(`update gyms set lesson_thu = '21:00' where id = $1`, [gid]);

  for (const [label, sql] of [['hifz_chat_reports', `select hifz_chat_reports()`],
    ['hifz_chat_roster', `select * from hifz_chat_roster('${gid}', '${W}', 'A', now(), null)`]]) {
    await err(`${label}: ученик → отказ прав`, 'denied', asU(V.s1, sql));
    await err(`${label}: устаз → отказ прав`, 'denied', asU(V.ust, sql));
    await err(`${label}: аноним → отказ прав`, 'denied', asU(null, sql));
  }

  // ===== Отправка: claim_chat_reports, chat_report_result, chat_migrate, chat_bot_status (CR-6, CR-7, CR-15, CR-17, CR-18) =====
  for (const f of ['claim_chat_reports', 'chat_report_result', 'chat_migrate', 'chat_bot_status']) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  const svc = async (sql, params = []) => (await asU('service', sql, params)).rows;
  const claim = (n = 5) => svc(`select * from claim_chat_reports($1)`, [n]);
  const result = (id, o = {}) => svc(`select chat_report_result($1, $2, $3, $4, $5, $6)`,
    [id, o.ok ?? false, o.ids ?? null, o.error ?? null, o.blocked ?? false, o.retry ?? false]);
  const idOf = async (kind, ref, g = gid) => (await rp(kind, ref, g)).id;
  const fresh = (id) => q(`update chat_reports set status = 'pending', expires_at = now() + interval '1 hour' where id = $1`, [id]);
  const st8 = async (g = gid) => (await st(V.ust, g)).rows[0].r;
  const C4 = -1001000000004;

  const dGid = await idOf('daily', '2026-03-02');
  await fresh(dGid);
  await fresh(await idOf('daily', '2026-03-02', gid2));
  await sw8(V.ust2, false, gid2);
  const orphan = (await row(`insert into chat_reports (gym_id, kind, ref, payload, expires_at) values ($1, 'daily', '2026-03-09', '{}', now() + interval '1 hour') returning id`, [gid3])).id;
  const c1 = await claim();
  ok(`claim: один отчёт, текущий chat_id (${c1.length})`, c1.length === 1 && Number(c1[0].id) === Number(dGid) && Number(c1[0].chat_id) === C1
    && c1[0].kind === 'daily' && c1[0].payload.date === '2026-03-02');
  ok('claim: sending, попытка 1', (await rp('daily', '2026-03-02')).status === 'sending' && (await rp('daily', '2026-03-02')).attempts === 1);
  ok('CR-15: повторный claim — пусто', (await claim()).length === 0);
  ok('CR-7: выключен → skipped / disabled', (await rp('daily', '2026-03-02', gid2)).status === 'skipped' && (await rp('daily', '2026-03-02', gid2)).error === 'disabled');
  ok('CR-6: отвязан → skipped / unlinked', (await row(`select status, error from chat_reports where id = $1`, [orphan])).error === 'unlinked');
  ok('CR-12: просроченные → skipped / expired', (await rp('daily', '2026-03-03')).status === 'skipped' && (await rp('daily', '2026-03-03')).error === 'expired'
    && (await row(`select count(*)::int c from chat_reports where status = 'pending'`)).c === 0);
  ok('CR-19: до отправки — «Отчётов ещё не было»', (await st8()).last_report_at === null);
  await result(dGid, { ok: true, ids: [101, 102] });
  const sent = await rp('daily', '2026-03-02');
  ok('result ok → sent, message_ids', sent.status === 'sent' && sent.sent_at !== null && sent.message_ids.map(Number).join() === '101,102');
  const afterOk = await st8();
  ok('CR-19: статус — время последнего отчёта', typeof Number(afterOk.last_report_at) === 'number' && Math.abs(Number(afterOk.last_report_at) - Date.now()) < 60_000);
  await result(dGid, { ok: false, blocked: true });
  ok('result по уже отправленному — ничего не меняет', (await rp('daily', '2026-03-02')).status === 'sent' && (await st8()).blocked === false);

  // Повтор: сеть / 5xx до первой доставленной части — до 3 попыток
  const lA = await idOf('lesson', `${W}:A`);
  await fresh(lA);
  for (let i = 1; i <= 3; i++) {
    const c = await claim();
    ok(`повтор: попытка ${i} взята`, c.length === 1 && Number(c[0].id) === Number(lA));
    await result(lA, { retry: true, error: 'network' });
  }
  const lAr = await row(`select status, attempts, error from chat_reports where id = $1`, [lA]);
  ok(`повтор: после 3 попыток — failed (${lAr.status}, ${lAr.attempts})`, lAr.status === 'failed' && lAr.attempts === 3 && lAr.error === 'network');
  ok('ошибка без блокировки — предупреждения нет', (await st8()).blocked === false);

  // CR-17: нет доступа → предупреждение; первая успешная отправка снимает
  const lB = await idOf('lesson', `${W}:B`);
  await fresh(lB);
  await claim();
  await result(lB, { blocked: true, error: 'Forbidden: bot was kicked from the supergroup chat' });
  ok('CR-17: blocked → failed и предупреждение', (await rp('lesson', `${W}:B`)).status === 'failed' && (await st8()).blocked === true
    && (await chatOf()).blocked_reason.startsWith('Forbidden'));
  const d3id = await idOf('daily', '2026-03-03');
  await fresh(d3id);
  await claim();
  await result(d3id, { ok: true, ids: [103] });
  ok('CR-17: успешная отправка снимает предупреждение', (await st8()).blocked === false);

  // CR-18: группа → супергруппа
  await svc(`select chat_migrate($1, $2)`, [C1, C4]);
  ok('CR-18: chat_migrate → новый id, supergroup', Number((await chatOf()).chat_id) === C4 && (await chatOf()).chat_type === 'supergroup');
  const d4id = await idOf('daily', '2026-03-04');
  await fresh(d4id);
  ok('CR-18: следующий отчёт — на новый id', Number((await claim())[0]?.chat_id) === C4);
  await result(d4id, { ok: true, ids: [104] });
  await svc(`select chat_migrate($1, $2)`, [C4, C2]);
  ok('CR-18: новый id занят другой группой → no-op', Number((await chatOf()).chat_id) === C4 && Number((await chatOf(gid2)).chat_id) === C2);
  await svc(`select chat_migrate($1, $2)`, [-5, -6]);
  ok('chat_migrate непривязанного чата — ничего', (await row(`select count(*)::int c from group_chats where chat_id in (-5, -6)`)).c === 0);

  // CR-17: my_chat_member
  await svc(`select chat_bot_status($1, 'member', true, 'Шакирттер 2026')`, [C4]);
  ok('my_chat_member member — название обновлено, без предупреждения', (await chatOf()).title === 'Шакирттер 2026' && (await st8()).blocked === false);
  await svc(`select chat_bot_status($1, 'restricted', true, null)`, [C4]);
  ok('restricted, но писать может — без предупреждения', (await st8()).blocked === false && (await chatOf()).title === 'Шакирттер 2026');
  await svc(`select chat_bot_status($1, 'restricted', false, null)`, [C4]);
  ok('restricted без права писать → предупреждение', (await st8()).blocked === true);
  await q(`update group_chats set blocked_at = null, blocked_reason = null where gym_id = $1`, [gid]);
  await svc(`select chat_bot_status($1, 'kicked', null, null)`, [C4]);
  ok('CR-17: kicked → предупреждение', (await st8()).blocked === true && (await chatOf()).blocked_reason === 'kicked');
  await svc(`select chat_bot_status($1, 'member', true, null)`, [C4]);
  ok('CR-17: бот вернулся — предупреждение до первой успешной отправки', (await st8()).blocked === true);
  await svc(`select chat_bot_status(-777, 'kicked', false, 'чужой')`);
  ok('чужой (непривязанный) чат — no-op', (await row(`select count(*)::int c from group_chats where chat_id = -777 or title = 'чужой'`)).c === 0);
  const k7 = (await code(V.ust)).rows[0].r;
  await link(k7.code, TGc.ust, C4, 'supergroup', 'Шакирттер 2026');
  ok('CR-17: новая привязка снимает предупреждение', (await st8()).blocked === false);

  // CR-6: отвязка снимает с очереди ещё не отправленное
  const pend = (await row(`insert into chat_reports (gym_id, kind, ref, payload, expires_at) values ($1, 'daily', '2026-03-10', '{}', now() + interval '1 hour') returning id`, [gid2])).id;
  const sending = (await row(`insert into chat_reports (gym_id, kind, ref, payload, status, expires_at) values ($1, 'daily', '2026-03-11', '{}', 'sending', now() + interval '1 hour') returning id`, [gid2])).id;
  await unl(V.ust2, gid2);
  ok('CR-6: отвязка → pending и sending группы skipped / unlinked',
    (await row(`select count(*)::int c from chat_reports where id in ($1, $2) and status = 'skipped' and error = 'unlinked'`, [pend, sending])).c === 2);

  // Права: служебные RPC — только service_role
  for (const [label, sql] of [['claim_chat_reports', `select * from claim_chat_reports(5)`],
    ['chat_report_result', `select chat_report_result(1, true, null, null, false, false)`],
    ['chat_migrate', `select chat_migrate(1, 2)`], ['chat_bot_status', `select chat_bot_status(1, 'kicked', false, 'x')`]]) {
    await err(`${label}: ученик → отказ прав`, 'denied', asU(V.s1, sql));
    await err(`${label}: устаз → отказ прав`, 'denied', asU(V.ust, sql));
    await err(`${label}: посторонний → отказ прав`, 'denied', asU(V.out, sql));
    await err(`${label}: аноним → отказ прав`, 'denied', asU(null, sql));
  }

  // ----- Миграция 24 поверх данных прода (миграции 1–23 + группы, недели, прочтения) -----
  const before24 = (f) => f < '20261217000024';
  const lg8 = await freshDb();
  await applyMigrations(lg8, before24);
  const P = ['po', 'pa', 'pb'].map((n, i) => `9${String(i).padStart(7, '0')}-0000-4000-8000-000000000024`);
  for (const [i, id] of P.entries()) {
    await lg8.query(`insert into auth.users values ($1)`, [id]);
    await lg8.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, 92400 + i, 'p' + i]);
  }
  const pg = (await lg8.query(`insert into gyms (name, invite_code) values ('Прод 24', 'PROD24') returning id`)).rows[0].id;
  await lg8.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'student'), ($1, $4, 'student')`, [pg, ...P]);
  await lg8.query(`insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, $2, 20, 21)`, [pg, W]);
  await lg8.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 20, 21, 30)`, [pg, P[1], W]);
  await lg8.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, gen_random_uuid(), $2, 'page', $3, 'A', '2026-03-02T05:00:00Z'), ($1, gen_random_uuid(), $2, 'page', $3, 'A', '2026-03-02T06:00:00Z')`, [P[1], pg, W]);
  const cnt24 = async () => (await lg8.query(`select (select count(*) from readings)::int r, (select count(*) from week_pages)::int w, (select count(*) from group_week_pages)::int g, (select count(*) from gym_members)::int m`)).rows[0];
  const b24 = await cnt24();
  try { await applyMigrations(lg8, (f) => !before24(f)); ok('миграция 24 применяется поверх данных прода', true); }
  catch (e) { ok('миграция 24 применяется поверх данных прода: ' + e.message, false); }
  ok('миграция 24: readings, week_pages, group_week_pages, gym_members целы', JSON.stringify(await cnt24()) === JSON.stringify(b24));
  ok('миграция 24: без привязанных чатов cron ничего не создаёт', (await lg8.query(`select hifz_chat_reports('2026-03-02T17:59:00Z') n`)).rows[0].n === 0
    && (await lg8.query(`select count(*)::int c from chat_reports`)).rows[0].c === 0);
  await lg8.close();
  await d8.close();
}

// ===== Этап 9 (group-progress) =====
console.log('\n===== Этап 9: прогресс группы (group-progress) =====');
{
  // Отдельная БД: неделя W = Вс 2026-03-01, уроки Вс 18:00 / Чт 21:00 (Бишкек = UTC+6).
  // Часть A: 01.03 12:00Z … 05.03 15:00Z; часть B: … 08.03 12:00Z.
  const d9 = await freshDb();
  await applyMigrations(d9);
  const q = (sql, params = []) => d9.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asU = async (uid, sql, params = []) => {
    const role = uid === null ? 'anon' : 'authenticated';
    await d9.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
    try { return await d9.query(sql, params); } finally { await d9.exec('reset role'); }
  };
  const err = async (label, code, p) => { try { await p; ok(`${label} — ожидалась ошибка ${code}`, false); } catch (e) { ok(`${label} → ${e.message}`, code === 'denied' ? /permission denied/.test(e.message) : e.message === code); } };
  const names = ['own', 'ust', 's1', 's2', 's3', 's4', 'sp', 'gone', 'late', 'own2', 'ust2', 'z', 'out', 'own3', 'z3'];
  const V = Object.fromEntries(names.map((n, i) => [n, `9${String(i).padStart(7, '0')}-0000-4000-8000-000000000009`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [V[n], 9000 + i, n]);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 9', 'GPR999') returning id`)).id;
  const gid2 = (await row(`insert into gyms (name, invite_code) values ('Группа 9б', 'GPR998') returning id`)).id;
  const gid3 = (await row(`insert into gyms (name, invite_code) values ('Без страницы 9', 'GPR997') returning id`)).id;
  for (const [n, role, g] of [['own', 'owner', gid], ['ust', 'ustaz', gid], ['s1', 'student', gid], ['s2', 'student', gid], ['s3', 'student', gid],
    ['s4', 'student', gid], ['sp', 'student', gid], ['gone', 'student', gid],
    ['own2', 'owner', gid2], ['ust2', 'ustaz', gid2], ['z', 'student', gid2], ['own3', 'owner', gid3], ['z3', 'student', gid3]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }
  const W = '2026-03-01', WP = '2026-02-22';
  // Страница группы на прошлую и эту неделю; строки недель учеников (как после ensure_week), у sp — своя страница и цель 20
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 62, 63, false), ($1, $3, 64, 65, false)`, [gid, WP, W]);
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 10, 11, false)`, [gid2, W]);
  for (const n of ['s1', 's2', 's3', 's4', 'gone']) {
    await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 62, 63, 30), ($1, $2, $4, 64, 65, 30)`, [gid, V[n], WP, W]);
  }
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 62, 63, 30)`, [gid, V.sp, WP]);
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, personal, auto) values ($1, $2, $3, 100, 101, 20, true, false)`, [gid, V.sp, W]);
  await q(`insert into student_settings (gym_id, user_id, reps) values ($1, $2, 20)`, [gid, V.sp]);
  let rid = 0;
  const read = async (n, cnt, at, o = {}) => {
    for (let i = 0; i < cnt; i++) {
      rid++;
      const kind = o.goal ? 'goal' : 'page';
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, goal_id, read_at, created_at, undone_at)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [V[n], `00000000-0000-4000-9000-${String(900000 + rid).padStart(12, '0')}`, o.g ?? gid, kind,
         kind === 'page' ? (o.week ?? W) : null, kind === 'page' ? (o.part ?? 'A') : null, o.goal ?? null, at, o.created ?? at, o.undone ?? null]);
    }
  };
  // Пример GP-10: s1 читал Вс 6 (после урока), Пн 6, Вт 5; плюс отменённое и повторения фрагмента — не считаются
  await read('s1', 6, '2026-03-01T13:00:00Z'); await read('s1', 6, '2026-03-02T05:00:00Z'); await read('s1', 5, '2026-03-03T05:00:00Z');
  await read('s1', 2, '2026-03-03T06:00:00Z', { undone: '2026-03-03T07:00:00Z' });
  const gl = (await row(`insert into hifz_goals (gym_id, user_id, surah, ayah_from, ayah_to, due_date, by_ustaz) values ($1, $2, 67, 1, 10, '2026-03-05', false) returning id`, [gid, V.s1])).id;
  await read('s1', 4, '2026-03-03T05:00:00Z', { goal: gl });
  await read('sp', 10, '2026-03-01T13:00:00Z'); await read('sp', 10, '2026-03-02T05:00:00Z');   // личная цель 20 набрана к Вт
  await read('s3', 4, '2026-03-03T04:00:00Z', { created: '2026-03-03T15:00:00Z' });            // офлайн: пришли позже Вт 20:00
  await read('s4', 25, '2026-03-04T05:00:00Z');
  await read('s4', 3, '2026-03-05T14:00:00Z', { undone: '2026-03-05T15:10:00Z' });                // отменены после начала урока
  await read('s4', 7, '2026-03-05T15:20:00Z');                                                     // после начала урока, часть A
  await read('gone', 9, '2026-03-02T05:00:00Z');
  await read('z', 8, '2026-03-02T05:00:00Z', { g: gid2 });
  await read('s1', 3, '2026-02-23T05:00:00Z', { week: WP, part: 'B' });                           // в прошлой части
  await q(`delete from gym_members where user_id = $1`, [V.gone]);
  // late вступил в эту неделю: строки прошлой недели у него нет
  await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'student')`, [gid, V.late]);

  const gp = async (iso, week = null, part = null, viewer = V.s1, staff = false, g = gid) =>
    (await row(`select hifz_group_progress($1, $2::date, $3, $4::timestamptz, $5, $6) r`, [g, week, part, iso, viewer, staff])).r;
  const pub = (who, g = gid, week = null, part = null) => asU(who, `select group_progress($1, $2::date, $3) r`, [g, week, part]);
  const byName = (r, n) => r.students.find((s) => s.name === n);
  const dayOf = (s, d) => s.days.find((x) => x.date === d);
  const TUE = '2026-03-03T14:00:00Z';                 // Вт 20:00

  // ----- Безопасность -----
  for (const f of ['group_progress', 'hifz_group_progress', 'hifz_progress_roster']) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  ok('RLS включена на progress_views', (await row(`select relrowsecurity r from pg_class where oid = 'public.progress_views'::regclass`)).r === true);
  ok('индекс readings_gym_part_idx есть', !!(await row(`select 1 x from pg_indexes where indexname = 'readings_gym_part_idx'`)));

  // ----- Права group_progress (GP-20…GP-23) -----
  const wpCount = async () => (await row(`select count(*)::int c from week_pages`)).c;
  const pvCount = async () => (await row(`select count(*)::int c from progress_views`)).c;
  const wp0 = await wpCount(), pv0 = await pvCount();
  await err('GP-22: устаз группы 2 → forbidden', 'forbidden', pub(V.ust2));
  await err('GP-22: владелец группы 2 → forbidden', 'forbidden', pub(V.own2));
  await err('GP-20: ученик группы 2 → forbidden', 'forbidden', pub(V.z));
  await err('GP-20: ученик группы 2 с явной частью → forbidden', 'forbidden', pub(V.z, gid, W, 'A'));
  await err('GP-23: посторонний → forbidden', 'forbidden', pub(V.out));
  await err('GP-23: удалённый из группы → forbidden', 'forbidden', pub(V.gone));
  await err('группа null → forbidden', 'forbidden', pub(V.s1, null));
  await err('несуществующая группа → forbidden', 'forbidden', pub(V.s1, '00000000-0000-4000-8000-000000000000'));
  await err('authenticated без sub → not_authenticated', 'not_authenticated', pub(''));
  await err('GP-23: аноним → отказ прав', 'denied', pub(null));
  ok('после отказов: ни week_pages, ни progress_views не появилось', await wpCount() === wp0 && await pvCount() === pv0);
  const rSt = (await pub(V.s1)).rows[0].r;
  ok('ученик своей группы — ok', Array.isArray(rSt.students) && rSt.staff === false);
  const rUs = (await pub(V.ust)).rows[0].r;
  const rOw = (await pub(V.own)).rows[0].r;
  ok('GP-21: устаз и владелец своей группы — ok, staff', rUs.staff === true && rOw.staff === true);
  ok('устаз группы 2 видит свою группу', (await pub(V.ust2, gid2)).rows[0].r.staff === true);
  for (const [label, sql] of [['hifz_group_progress', `select hifz_group_progress('${gid}', null, null, now(), null, true)`],
    ['hifz_progress_roster', `select * from hifz_progress_roster('${gid}', '${W}', 'A', now())`]]) {
    await err(`${label}: ученик → отказ прав`, 'denied', asU(V.s1, sql));
    await err(`${label}: устаз → отказ прав`, 'denied', asU(V.ust, sql));
    await err(`${label}: посторонний → отказ прав`, 'denied', asU(V.out, sql));
    await err(`${label}: аноним → отказ прав`, 'denied', asU(null, sql));
  }
  for (const [who, label] of [[V.s1, 'ученик'], [V.ust, 'устаз'], [V.out, 'посторонний'], [null, 'аноним']]) {
    await err(`progress_views: ${label} не читает`, 'denied', asU(who, `select * from progress_views`));
    await err(`progress_views: ${label} не вставляет`, 'denied', asU(who, `insert into progress_views (user_id, gym_id, day) values ($1, $2, '2026-01-01')`, [V.s1, gid]));
    await err(`progress_views: ${label} не правит`, 'denied', asU(who, `update progress_views set day = '2026-01-02'`));
    await err(`progress_views: ${label} не удаляет`, 'denied', asU(who, `delete from progress_views`));
  }

  // ----- GP-17: точный набор ключей для ученика; user_id — у всех ролей (student-progress AC-2) -----
  const ROW_KEYS = ['days', 'lesson', 'me', 'name', 'reps', 'total', 'user_id'];
  const DAY_KEYS = ['date', 'done', 'goal', 'norm', 'read', 'total'];
  const TOP_KEYS = ['days', 'focus', 'from', 'group_assigned', 'lesson_at', 'lesson_done', 'next', 'part', 'prev', 'server_now', 'staff', 'students', 'to', 'today', 'week_start'];
  const FORBIDDEN = ['tg_id', 'username', 'page_a', 'page_b', 'personal', 'a_passed', 'b_passed', 'comment', 'read_at', 'avatar', '64', '100'];
  const keysOk = (r, rowKeys) => Object.keys(r).sort().join() === TOP_KEYS.join()
    && r.students.every((s) => Object.keys(s).sort().join() === rowKeys.join() && s.days.every((d) => Object.keys(d).sort().join() === DAY_KEYS.join())
      && (s.lesson === null || Object.keys(s.lesson).sort().join() === 'reached,reached_on,read,status'));
  const rT = await gp(TUE);
  const rL = await gp('2026-03-05T15:30:00Z');
  for (const [label, r] of [['ответ RPC ученику (now)', rSt], ['часть на Вт', rT], ['итог к уроку', rL]]) {
    const js = JSON.stringify(r);
    ok(`GP-17: ${label} — только разрешённые ключи (${r.students.length} уч.)`, r.students.length > 0 && keysOk(r, ROW_KEYS));
    ok(`GP-17: ${label} — нет tg_id, страниц, сдачи, времени прочтений`, FORBIDDEN.every((k) => !js.includes(`"${k}"`) && !js.includes(`:${k},`)));
  }
  ok('AC-2 (student-progress): у устаза и ученика один набор ключей, user_id — uuid', keysOk(rUs, ROW_KEYS)
    && rUs.students.every((s) => /^[0-9a-f-]{36}$/.test(s.user_id)) && rSt.students.every((s) => /^[0-9a-f-]{36}$/.test(s.user_id)));
  ok('GP-5: me = true ровно у вызывающего ученика', rSt.students.filter((s) => s.me).map((s) => s.name).join() === 's1');
  ok('GP-5: у устаза me у всех false', rUs.students.every((s) => s.me === false) && rOw.students.every((s) => s.me === false));

  // ----- GP-15: состав -----
  ok(`GP-15: состав части — ученики со страницей, без own, ust, gone (${rT.students.map((s) => s.name)})`,
    rT.students.map((s) => s.name).join() === 'late,s1,s2,s3,s4,sp');
  ok('GP-7: группа 2 — по странице группы', (await gp(TUE, null, null, V.z, false, gid2)).students.map((s) => s.name).join() === 'z');

  // ----- GP-10, GP-11: дни и норма -----
  const s1 = byName(rT, 's1');
  ok(`GP-11: в Вт дни только Вс…Вт (${rT.days})`, rT.days.join() === '2026-03-01,2026-03-02,2026-03-03' && s1.days.length === 3);
  ok(`GP-10: Вс — 6/6 ✓, за часть 6 (${JSON.stringify(dayOf(s1, '2026-03-01'))})`,
    JSON.stringify(dayOf(s1, '2026-03-01')) === JSON.stringify({ date: '2026-03-01', done: true, goal: false, norm: 6, read: 6, total: 6 }));
  ok(`GP-10: Пн — за часть 12, за день 6/6 ✓ (${JSON.stringify(dayOf(s1, '2026-03-02'))})`,
    JSON.stringify(dayOf(s1, '2026-03-02')) === JSON.stringify({ date: '2026-03-02', done: true, goal: false, norm: 6, read: 6, total: 12 }));
  ok(`GP-10: Вт — за часть 17, за день 5/6 без ✓ (${JSON.stringify(dayOf(s1, '2026-03-03'))})`,
    JSON.stringify(dayOf(s1, '2026-03-03')) === JSON.stringify({ date: '2026-03-03', done: false, goal: false, norm: 6, read: 5, total: 17 }));
  ok('GP-10: отменённые и повторения фрагмента не считаются; итог 17/30', s1.total === 17 && s1.reps === 30);
  const sp = byName(rT, 'sp');
  ok(`GP-4: личная цель 20 набрана к Вт → норма 0, ✓ цель (${JSON.stringify(dayOf(sp, '2026-03-03'))})`,
    sp.reps === 20 && sp.total === 20 && dayOf(sp, '2026-03-03').norm === 0 && dayOf(sp, '2026-03-03').done === true && dayOf(sp, '2026-03-03').goal === true);
  ok('GP-10: личная цель 20 — Пн норма ceil(10/4) = 3', dayOf(sp, '2026-03-02').norm === 3 && dayOf(sp, '2026-03-02').goal === false);
  const s2 = byName(rT, 's2');
  ok('GP-7: никто не читал — 0/норма, не выполнил', s2.total === 0 && s2.days.every((d) => d.read === 0 && d.norm > 0 && !d.done));
  ok('GP-16: офлайн-нажатия, пришедшие позже момента, не учитываются', byName(rT, 's3').total === 0);
  ok('до урока: lesson = null, lesson_done = false, focus today', rT.lesson_done === false && rT.students.every((s) => s.lesson === null) && rT.focus === 'today');
  ok('время в мс эпохи: from/to/lesson_at/server_now', rT.from === Date.parse('2026-03-01T12:00:00Z') && rT.to === Date.parse('2026-03-05T15:00:00Z')
    && rT.lesson_at === rT.to && rT.server_now === Date.parse(TUE) && rT.today === '2026-03-03');
  ok('группа с назначенной страницей — group_assigned', rT.group_assigned === true);
  // Части в прошлом — все дни: A — Вс…Чт (5), B — Чт…Вс (4)
  const rPastA = await gp('2026-03-09T05:00:00Z', W, 'A');
  const rPastB = await gp('2026-03-09T05:00:00Z', W, 'B');
  ok(`GP-11: прошлая часть A — 5 дней (${rPastA.days})`, rPastA.days.join() === '2026-03-01,2026-03-02,2026-03-03,2026-03-04,2026-03-05');
  ok(`GP-11: прошлая часть B — 4 дня (${rPastB.days})`, rPastB.days.join() === '2026-03-05,2026-03-06,2026-03-07,2026-03-08');
  ok('прошлая часть: день урока — норма считается внутри части', dayOf(byName(rPastA, 's1'), '2026-03-05').norm === 13);

  // ----- GP-12: итог части = все неотменённые прочтения части на момент запроса (как student_week; поправка 2026-12-17) -----
  const before = await gp('2026-03-05T14:59:00Z', W, 'A');
  ok('GP-13: Чт 20:59 — итога ещё нет', before.lesson_done === false && before.students.every((s) => s.lesson === null));
  const roster = (await q(`select name, reps, cnt from hifz_chat_roster($1, $2, 'A', hifz_part_end($1, $2, 'A'), null)`, [gid, W])).rows;
  ok(`GP-12: состав итога = ростер бота (${roster.map((x) => x.name)})`, rL.students.map((s) => s.name).join() === roster.map((x) => x.name).join());
  // Формула student_week (parts.X.count): undone_at is null — здесь на момент p_now; плюс офлайн-нажатия, пришедшие позже, не видны
  const swCount = async (n, at) => (await row(`select count(*)::int c from readings where user_id = $1 and gym_id = $2 and kind = 'page'
      and week_start = $3 and part = 'A' and (undone_at is null or undone_at > $4) and created_at <= $4`, [V[n], gid, W, at])).c;
  const lessonOk = [];
  for (const s of rL.students) lessonOk.push(s.lesson.read === await swCount(s.name, '2026-03-05T15:30:00Z') && s.lesson.reached === (s.lesson.read >= s.reps));
  ok('GP-12: итог каждого = все прочтения части на момент запроса (формула student_week), reached = итог ≥ цель', lessonOk.every(Boolean));
  ok('GP-12: итог части = «за часть» в строке', rL.students.every((s) => s.lesson.read === s.total));
  const s4L = byName(rL, 's4');
  ok(`GP-12: дочитанные на уроке входят, отменённые до запроса — нет (s4 ${JSON.stringify(s4L.lesson)}, живой ${s4L.total})`,
    s4L.lesson.read === 32 && s4L.lesson.reached === true && s4L.total === 32);
  const s4Early = byName(await gp('2026-03-05T15:05:00Z', W, 'A'), 's4');
  ok(`GP-12: в 21:05 — 28 (отменённые в 21:10 ещё считаются, дочитанные в 21:20 — ещё нет) (${JSON.stringify(s4Early.lesson)})`,
    s4Early.lesson.read === 28 && s4Early.lesson.reached === false);
  const rotL = roster.find((x) => x.name === 's4');
  ok(`урочное сообщение бота по-прежнему снимок на начало урока (s4 ${rotL.cnt})`, rotL.cnt === 28);
  ok('GP-12: s1 17/30 не дошёл, sp 20/20 дошёл', byName(rL, 's1').lesson.read === 17 && !byName(rL, 's1').lesson.reached && byName(rL, 'sp').lesson.reached);

  // ----- GP-9: часть по умолчанию -----
  ok(`GP-9: Чт 21:30 — сданная часть A и «итог к уроку» (${rL.week_start} ${rL.part} ${rL.focus})`,
    rL.week_start === W && rL.part === 'A' && rL.focus === 'lesson' && rL.lesson_done === true);
  const rFri = await gp('2026-03-06T04:00:00Z');
  ok(`GP-9: Пт 10:00 — текущая часть B, сегодня (${rFri.part} ${rFri.focus})`, rFri.week_start === W && rFri.part === 'B' && rFri.focus === 'today'
    && rFri.days.join() === '2026-03-05,2026-03-06');
  ok('GP-9: Вт — текущая A, сегодня', rT.part === 'A' && rT.week_start === W && rT.focus === 'today');
  const rThuEarly = await gp('2026-03-05T10:00:00Z');
  ok('GP-9: Чт 16:00 (до урока) — текущая A, сегодня', rThuEarly.part === 'A' && rThuEarly.focus === 'today');
  const rSunL = await gp('2026-03-08T12:30:00Z');
  ok(`GP-9: Вс 18:30 — сданная часть B прошлой недели (${rSunL.week_start} ${rSunL.part} ${rSunL.focus})`,
    rSunL.week_start === W && rSunL.part === 'B' && rSunL.focus === 'lesson' && rSunL.prev?.part === 'A' && rSunL.next?.week === '2026-03-08');
  const rSunNight = await gp('2026-03-08T18:30:00Z');
  ok('GP-9: Пн 00:30 после урока — уже текущая часть', rSunNight.week_start === '2026-03-08' && rSunNight.part === 'A' && rSunNight.focus === 'today');
  // Метрика охвата: одна строка на (человек, день)
  await q(`delete from progress_views`);
  await gp(TUE); await gp('2026-03-03T15:00:00Z'); await gp(TUE, W, 'A');
  ok('метрика: два открытия в день + явная часть → одна строка', (await row(`select count(*)::int c from progress_views where user_id = $1`, [V.s1])).c === 1
    && (await row(`select day::text d, gym_id from progress_views where user_id = $1`, [V.s1])).d === '2026-03-03');
  await gp('2026-03-06T04:00:00Z');
  ok('метрика: другой день — вторая строка', (await row(`select count(*)::int c from progress_views where user_id = $1`, [V.s1])).c === 2);
  await pub(V.s2);
  ok('метрика: открытие через group_progress пишет строку вызывающего', (await row(`select count(*)::int c from progress_views where user_id = $1`, [V.s2])).c === 1);

  // ----- GP-14: переключение частей -----
  ok('GP-14: Вт — prev = B прошлой недели, next = null', rT.prev?.week === WP && rT.prev.part === 'B' && rT.next === null);
  ok('GP-14: B → prev A той же недели, next null на текущей', rFri.prev?.week === W && rFri.prev.part === 'A' && rFri.next === null);
  ok('GP-14: прошлая A → next B той же недели', rPastA.next?.week === W && rPastA.next.part === 'B');
  await err('GP-14: будущая часть → out_of_range', 'out_of_range', gp(TUE, W, 'B'));
  await err('GP-14: следующая неделя → out_of_range', 'out_of_range', gp(TUE, '2026-03-08', 'A'));
  // student-progress AC-51 меняет GP-14: 16 частей (8 недель) вместо 8
  const r8 = await gp(TUE, '2026-02-01', 'A');
  ok('GP-14/AC-51: 8 частей назад — ok, prev уже есть', r8.prev?.week === '2026-01-25' && r8.prev.part === 'B' && r8.next?.part === 'B');
  const r16 = await gp(TUE, '2026-01-04', 'A');
  ok('AC-51: 16 частей назад — ok, prev = null', r16.prev === null && r16.next?.week === '2026-01-04' && r16.next.part === 'B');
  await err('AC-51: 17 частей назад → out_of_range', 'out_of_range', gp(TUE, '2025-12-28', 'B'));
  await err('bad_part', 'bad_part', gp(TUE, W, 'C'));
  await err('часть null при явной неделе → bad_part', 'bad_part', gp(TUE, W, null));
  await err('bad_week (не воскресенье)', 'bad_week', gp(TUE, '2026-03-02', 'A'));
  await err('ученик через group_progress: будущая часть → out_of_range', 'out_of_range', pub(V.s1, gid, '2030-01-06', 'A'));

  // ----- GP-15: прошлая часть — цель той недели, вступившие позже не появляются, лишних строк недель нет -----
  await q(`insert into student_settings (gym_id, user_id, reps) values ($1, $2, 25)`, [gid, V.s2]);
  const wpBefore = (await q(`select gym_id, user_id, week_start, page_a, reps from week_pages order by 1, 2, 3`)).rows;
  const rPrev = await gp(TUE, WP, 'B');
  ok(`GP-15: прошлая часть — late (вступил позже) и gone не показаны (${rPrev.students.map((s) => s.name)})`,
    rPrev.students.map((s) => s.name).join() === 's1,s2,s3,s4,sp');
  ok('GP-15: цель прошлой недели — из week_pages той недели (s2: 30, а не новая 25)', byName(rPrev, 's2').reps === 30);
  ok('прошлая часть: прочтения прошлой недели', byName(rPrev, 's1').total === 3 && byName(rPrev, 's1').lesson.read === 3);
  const wpAfter = (await q(`select gym_id, user_id, week_start, page_a, reps from week_pages order by 1, 2, 3`)).rows;
  ok('ensure_week: просмотр прошлой части не создаёт и не меняет строк недель', JSON.stringify(wpAfter) === JSON.stringify(wpBefore));
  ok('ensure_week: у late нет строки прошлой недели', !(await row(`select 1 x from week_pages where user_id = $1 and week_start = $2`, [V.late, WP])));
  ok('ensure_week: строки недель — только у учеников (не у own, ust, посторонних)',
    !(await row(`select 1 x from week_pages wp join gym_members gm on gm.user_id = wp.user_id and gm.gym_id = wp.gym_id where gm.role <> 'student'`))
    && !(await row(`select 1 x from week_pages where user_id = any($1)`, [[V.own, V.ust, V.out, V.own2, V.ust2]])));
  // Ученик без строк прошлых недель, но с историей: бэкфилл от последней своей строки (как ensure_week текущей недели)
  await q(`delete from week_pages where user_id = $1 and week_start = $2`, [V.s3, WP]);
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, '2026-02-15', 60, 61, 30)`, [gid, V.s3]);
  await q(`delete from week_pages where user_id = $1 and week_start = $2`, [V.s3, W]);
  const rPrev2 = await gp(TUE, WP, 'B');
  ok('ensure_week: пропущенная прошлая неделя дописывается бэкфиллом текущей — ученик в прошлой части есть', !!byName(rPrev2, 's3')
    && !!(await row(`select 1 x from week_pages where user_id = $1 and week_start = $2`, [V.s3, W])));

  // ----- GP-7: группа без страницы -----
  const r3 = await gp(TUE, null, null, V.z3, false, gid3);
  ok('GP-7: группа без страницы → students = [], group_assigned = false', r3.students.length === 0 && r3.group_assigned === false && r3.days.length === 3);
  ok('GP-7: и строк недель не появилось', !(await row(`select 1 x from week_pages where gym_id = $1`, [gid3])));

  // ----- GP-8: на реальном now() — те же числа, что на «Чтении» (student_week) -----
  const names8 = ['o8', 'a8', 'b8', 'c8'];
  const V8 = Object.fromEntries(names8.map((n, i) => [n, `9${String(i).padStart(7, '0')}-0000-4000-8000-000000000098`]));
  for (const [i, n] of names8.entries()) {
    await q(`insert into auth.users values ($1)`, [V8[n]]);
    await q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [V8[n], 9800 + i, n]);
  }
  const g8 = (await row(`insert into gyms (name, invite_code) values ('Сейчас 9', 'GPR996') returning id`)).id;
  for (const n of names8) await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g8, V8[n], n === 'o8' ? 'owner' : 'student']);
  await asU(V8.o8, `select set_group_page($1, 200)`, [g8]);
  await asU(V8.o8, `select set_student_reps($1, $2, 20)`, [g8, V8.b8]);
  await asU(V8.o8, `select * from assign_page($1, $2, 300)`, [g8, V8.c8]);
  const cur = await row(`select hifz_week_at($1, now())::text w, hifz_current_part($1, now()) pt,
                                hifz_part_start($1, hifz_week_at($1, now()), hifz_current_part($1, now())) f`, [g8]);
  let rid8 = 0;
  const read8 = async (n, cnt, atSql) => {
    for (let i = 0; i < cnt; i++) {
      rid8++;
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at)
               values ($1, $2, $3, 'page', $4, $5, ${atSql})`,
        [V8[n], `00000000-0000-4000-9800-${String(rid8).padStart(12, '0')}`, g8, cur.w, cur.pt]);
    }
  };
  await read8('a8', 4, `least(now(), hifz_part_start('${g8}', '${cur.w}', '${cur.pt}') + interval '1 minute')`);
  await read8('a8', 3, `greatest(hifz_part_start('${g8}', '${cur.w}', '${cur.pt}'), now() - interval '1 minute')`);
  await read8('b8', 2, `greatest(hifz_part_start('${g8}', '${cur.w}', '${cur.pt}'), now() - interval '1 minute')`);
  await read8('c8', 5, `least(now(), hifz_part_start('${g8}', '${cur.w}', '${cur.pt}') + interval '1 minute')`);
  const pr8 = (await pub(V8.a8, g8, cur.w, cur.pt)).rows[0].r;
  for (const n of ['a8', 'b8', 'c8']) {
    const sw = (await asU(V8[n], `select student_week() r`)).rows[0].r;
    const p = sw.parts[cur.pt];
    const s = byName(pr8, n);
    const today = s?.days[s.days.length - 1];
    const norm = (await row(`select hifz_pace_target($1, $2, $3, now(), to_timestamp($4 / 1000.0), to_timestamp($5 / 1000.0)) n`,
      [sw.reps, p.count, p.before_today, p.from, p.to])).n;
    ok(`GP-8: ${n} — за часть ${s?.total}/${s?.reps} = «Чтение» ${p.count}/${sw.reps}; сегодня ${today?.read}/${today?.norm} = ${p.today}/${norm}`,
      s && s.total === p.count && s.reps === sw.reps && today.read === p.today && today.norm === norm && today.total === p.count
      && today.date === pr8.today && pr8.from === p.from && pr8.to === p.to);
  }
  // GP-12 на реальном now(): итог части A = «Чтение» parts.A.count (включая прочитанное после начала урока)
  const t8 = await row(`select hifz_part_end($1, $2::date, 'A') e, now() >= hifz_part_end($1, $2::date, 'A') done`, [g8, cur.w]);
  for (let i = 0; i < 2; i++) {
    rid8++;
    await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, $2, $3, 'page', $4, 'A', now())`,
      [V8.b8, `00000000-0000-4000-9800-${String(rid8).padStart(12, '0')}`, g8, cur.w]);
  }
  const prA = (await pub(V8.b8, g8, cur.w, 'A')).rows[0].r;
  const swB = (await asU(V8.b8, `select student_week() r`)).rows[0].r;
  ok(`GP-12: на now() итог части A совпадает со student_week (часть ${t8.done ? 'сдана' : 'идёт'})`,
    t8.done ? byName(prA, 'b8').lesson.read === swB.parts.A.count && byName(prA, 'b8').lesson.reached === (swB.parts.A.count >= swB.reps)
      && prA.students.every((s) => s.lesson !== null)
      : prA.lesson_done === false && prA.students.every((s) => s.lesson === null) && byName(prA, 'b8').total === swB.parts.A.count);
  ok('GP-8: личная страница у c8, цель 20 у b8 — в списке без страниц', byName(pr8, 'b8').reps === 20 && !JSON.stringify(pr8).includes('300'));

  // ----- GP-19: RLS и RPC устаза не изменились -----
  for (const t of ['readings', 'week_pages', 'student_settings', 'word_marks', 'hifz_goals']) {
    const n = (await asU(V.s1, `select count(*)::int c from ${t} where user_id <> $1`, [V.s1])).rows[0].c;
    ok(`GP-19: ученик не читает чужие строки ${t} напрямую (${n})`, n === 0);
  }
  ok('GP-19: но чужие строки есть (проверка не пустая)', (await row(`select count(*)::int c from readings where user_id <> $1 and gym_id = $2`, [V.s1, gid])).c > 0);
  await err('GP-19: ученик → assign_page forbidden', 'forbidden', asU(V.s1, `select * from assign_page($1, $2, 5)`, [gid, V.s2]));
  await err('GP-19: ученик → set_group_page forbidden', 'forbidden', asU(V.s1, `select set_group_page($1, 5)`, [gid]));
  await err('GP-19: ученик → set_part_verdict forbidden', 'forbidden', asU(V.s1, `select * from set_part_verdict($1, $2, $3::date, 'A', true, null)`, [gid, V.s2, W]));
  await err('GP-19: ученик → set_student_reps forbidden', 'forbidden', asU(V.s1, `select set_student_reps($1, $2, 5)`, [gid, V.s2]));
  await err('GP-19: ученик → group_students forbidden', 'forbidden', asU(V.s1, `select group_students($1)`, [gid]));
  await err('GP-18: ученик → student_week чужого forbidden', 'forbidden', asU(V.s1, `select student_week($1)`, [V.s2]));

  // ----- Миграция 25 поверх данных прода -----
  const before25 = (f) => f < '20261217000025';
  const lg9 = await freshDb();
  await applyMigrations(lg9, before25);
  const P = ['po', 'pa'].map((n, i) => `9${String(i).padStart(7, '0')}-0000-4000-8000-000000000025`);
  for (const [i, id] of P.entries()) {
    await lg9.query(`insert into auth.users values ($1)`, [id]);
    await lg9.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, 92500 + i, 'p' + i]);
  }
  const pgx = (await lg9.query(`insert into gyms (name, invite_code) values ('Прод 25', 'PROD25') returning id`)).rows[0].id;
  await lg9.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'student')`, [pgx, ...P]);
  await lg9.query(`insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, $2, 20, 21)`, [pgx, W]);
  await lg9.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 20, 21, 30)`, [pgx, P[1], W]);
  await lg9.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, gen_random_uuid(), $2, 'page', $3, 'A', '2026-03-02T05:00:00Z')`, [P[1], pgx, W]);
  const cnt25 = async () => (await lg9.query(`select (select count(*) from readings)::int r, (select count(*) from week_pages)::int w, (select count(*) from group_week_pages)::int g, (select count(*) from gym_members)::int m`)).rows[0];
  const b25 = await cnt25();
  try { await applyMigrations(lg9, (f) => !before25(f)); ok('миграция 25 применяется поверх данных прода', true); }
  catch (e) { ok('миграция 25 применяется поверх данных прода: ' + e.message, false); }
  ok('миграция 25: readings, week_pages, group_week_pages, gym_members целы', JSON.stringify(await cnt25()) === JSON.stringify(b25));
  ok('миграция 25: progress_views пуста', (await lg9.query(`select count(*)::int c from progress_views`)).rows[0].c === 0);
  await lg9.close();
  await d9.close();
}

// ===== Этап 10 (student-progress, этап 1) =====
console.log('\n===== Этап 10: прогресс ученика за период (student-progress) =====');
{
  // Отдельная БД. Неделя W = Вс 2026-03-01, прошлая WP = 2026-02-22; уроки Вс 18:00 / Чт 21:00 (Бишкек = UTC+6).
  // Внутренняя функция вызывается с p_now = Чт 05.03 11:00 (до урока части A недели W).
  const d10 = await freshDb();
  await applyMigrations(d10);
  const q = (sql, params = []) => d10.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asU = async (uid, sql, params = []) => {
    const role = uid === null ? 'anon' : 'authenticated';
    await d10.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
    try { return await d10.query(sql, params); } finally { await d10.exec('reset role'); }
  };
  const err = async (label, code, p) => { try { await p; ok(`${label} — ожидалась ошибка ${code}`, false); } catch (e) { ok(`${label} → ${e.message}`, code === 'denied' ? /permission denied/.test(e.message) : e.message === code); } };
  const names = ['own', 'ust', 's1', 's2', 'sp', 'gone', 'own2', 'ust2', 'z', 'out'];
  const V = Object.fromEntries(names.map((n, i) => [n, `a${String(i).padStart(7, '0')}-0000-4000-8000-000000000010`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name, tg_username) values ($1, $2, $3, $4)`, [V[n], 10000 + i, n, 'u_' + n]);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 10', 'SPR101') returning id`)).id;
  const gid2 = (await row(`insert into gyms (name, invite_code) values ('Группа 10б', 'SPR102') returning id`)).id;
  for (const [n, role, g] of [['own', 'owner', gid], ['ust', 'ustaz', gid], ['s1', 'student', gid], ['s2', 'student', gid],
    ['sp', 'student', gid], ['gone', 'student', gid], ['own2', 'owner', gid2], ['ust2', 'ustaz', gid2], ['z', 'student', gid2]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }
  const W = '2026-03-01', WP = '2026-02-22';
  const NOW = '2026-03-05T05:00:00Z';
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 62, 63, false), ($1, $3, 64, 65, false)`, [gid, WP, W]);
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, a_passed, a_comment, b_passed, b_comment)
           values ($1, $2, $3, 62, 63, 30, true, 'хорошо', false, 'повторить'), ($1, $2, $4, 64, 65, 30, null, null, null, null)`, [gid, V.s1, WP, W]);
  let rid = 0;
  const read = async (n, cnt, at, o = {}) => {
    for (let i = 0; i < cnt; i++) {
      rid++;
      const kind = o.goal ? 'goal' : 'page';
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, goal_id, read_at, on_time, undone_at)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [V[n], `00000000-0000-4000-a000-${String(rid).padStart(12, '0')}`, o.g ?? gid, kind,
         kind === 'page' ? (o.week ?? W) : null, kind === 'page' ? (o.part ?? 'A') : null, o.goal ?? null, at, o.onTime ?? false, o.undone ?? null]);
    }
  };
  // Прошлая неделя: A — 30 вовремя и «Сдал»; B — 30 после урока (Вс 19:00), «Не сдал»
  await read('s1', 30, '2026-02-23T05:00:00Z', { week: WP, part: 'A', onTime: true });
  await read('s1', 30, '2026-03-01T13:00:00Z', { week: WP, part: 'B' });
  // AC-9: страница Пн 6, Вт 5, Ср 0, Чт 10; во Вт ещё 3 повторения фрагмента
  await read('s1', 6, '2026-03-02T05:00:00Z', { onTime: true }); await read('s1', 5, '2026-03-03T05:00:00Z', { onTime: true });
  await read('s1', 10, '2026-03-05T04:00:00Z', { onTime: true });
  const ins = async (surah, a, b, due, status, verdictAt) => (await row(`insert into hifz_goals (gym_id, user_id, surah, ayah_from, ayah_to, due_date, by_ustaz, status, verdict, verdict_at)
      values ($1, $2, $3, $4, $5, $6, true, $7, $8, $9) returning id`, [gid, V.s1, surah, a, b, due, status, status === 'passed' || status === 'failed' ? status : null, verdictAt])).id;
  const gOld = await ins(67, 1, 15, '2026-02-20', 'passed', '2026-02-20T10:00:00Z');
  const gNew = await ins(67, 10, 30, '2026-03-03', 'passed', '2026-03-03T10:00:00Z');
  const gFail = await ins(68, 1, 5, '2026-03-04', 'failed', '2026-03-04T10:00:00Z');
  await read('s1', 3, '2026-03-03T06:00:00Z', { goal: gNew });
  void gOld; void gFail;
  // Не считаются: отменённое прочтение и прочтение того же пользователя с чужой группой
  await read('s1', 4, '2026-03-02T06:00:00Z', { undone: '2026-03-02T07:00:00Z' });
  await read('s1', 7, '2026-03-02T06:00:00Z', { g: gid2 });
  // Ошибки: создана в период; создана и исправлена в период; создана до, исправлена в период; создана до, не исправлена
  for (const [k, created, fixedAt] of [['1:1:1', '2026-03-02T05:00:00Z', null], ['1:1:2', '2026-03-02T05:00:00Z', '2026-03-04T05:00:00Z'],
    ['1:1:3', '2026-02-10T05:00:00Z', '2026-03-03T05:00:00Z'], ['1:1:4', '2026-02-10T05:00:00Z', null]]) {
    await q(`insert into word_marks (gym_id, user_id, word_key, page, word, author, fixed, fixed_at, created_at) values ($1, $2, $3, 1, 'слово', 'ustaz', $4, $5, $6)`,
      [gid, V.s1, k, fixedAt !== null, fixedAt, created]);
  }
  const sp = async (u, from, to, now = NOW, full = true, me = true, g = gid) =>
    (await row(`select hifz_student_progress($1, $2, $3::date, $4::date, $5::timestamptz, $6, $7) r`, [g, u, from, to, now, full, me])).r;
  const pub = (who, u, from, to) => asU(who, `select student_progress($1, $2::date, $3::date) r`, [u, from, to]);

  // ----- Безопасность -----
  for (const f of ['student_progress', 'hifz_student_progress', 'hifz_group_progress']) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  ok('RLS включена на student_progress_views', (await row(`select relrowsecurity r from pg_class where oid = 'public.student_progress_views'::regclass`)).r === true);

  // ----- AC-9: пример Пн–Чт -----
  const r9 = await sp(V.s1, '2026-03-02', '2026-03-05');
  ok(`AC-9: Пн–Чт — страниц 21, заучивания 3, дни 3 из 4 (${r9.page_reads}/${r9.goal_reads}/${r9.days_read}/${r9.days_total})`,
    r9.page_reads === 21 && r9.goal_reads === 3 && r9.days_read === 3 && r9.days_total === 4);
  ok('AC-10: ряд по дням — Вт: страница 5, заучивание 3; Ср — 0', r9.chart.length === 4
    && JSON.stringify(r9.chart[1]) === JSON.stringify({ date: '2026-03-03', goal: 3, page: 5 }) && r9.chart[2].page === 0 && r9.chart[2].goal === 0);
  ok('отменённые и прочтения с чужой группой не считаются', r9.page_reads === 21);

  // ----- AC-8, AC-12: части, новые аяты, ошибки -----
  const rP = await sp(V.s1, '2026-02-22', '2026-03-05');
  ok(`AC-8: частей 2 (текущая A до урока не входит, AC-12), вовремя 1, сдано 1 (${rP.parts_total}/${rP.parts_on_time}/${rP.parts_passed})`,
    rP.parts_total === 2 && rP.parts_on_time === 1 && rP.parts_passed === 1);
  ok(`AC-8: новые аяты — 15 (1–15 сдано до периода, 10–30 в период; «Не сдал» не считается) (${rP.new_ayahs})`, rP.new_ayahs === 15);
  ok(`AC-8: ошибки — отмечено 2, исправлено 2 (${rP.marks_new}/${rP.marks_fixed})`, rP.marks_new === 2 && rP.marks_fixed === 2);
  ok(`AC-8: страниц за 22.02–05.03 — 81, дни 5 из 12 (${rP.page_reads}, ${rP.days_read})`, rP.page_reads === 81 && rP.days_read === 5 && rP.days_total === 12);
  const parts = rP.tasks.parts;
  ok(`AC-11: задания — новые сверху: B прошлой недели «не успел», «Не сдал» (${JSON.stringify(parts.map((p) => p.part + p.page))})`,
    parts.length === 2 && parts[0].part === 'B' && parts[0].page === 63 && parts[0].on_time === false && parts[0].passed === false
    && parts[0].count === 30 && parts[0].comment === 'повторить' && parts[1].part === 'A' && parts[1].on_time === true && parts[1].passed === true
    && parts[0].lesson_at === Date.parse('2026-03-01T12:00:00Z'));
  ok(`AC-11: фрагменты со сроком в периоде — 2, новые сверху, count (${rP.tasks.goals.map((x) => x.ayah_from + '-' + x.due_date)})`,
    rP.tasks.goals.length === 2 && rP.tasks.goals[0].status === 'failed' && rP.tasks.goals[1].count === 3 && rP.tasks.goals[1].surah === 67);
  const rAfter = await sp(V.s1, '2026-03-01', '2026-03-05', '2026-03-05T15:30:00Z');
  ok('AC-12: после начала урока часть A текущей недели входит в период', rAfter.parts_total === 2 && rAfter.tasks.parts[0].page === 64);
  const rS2 = await sp(V.s2, '2026-02-22', '2026-03-05');
  ok('AC-8: часть, где у ученика нет строки недели, не входит; пусто — нули', rS2.parts_total === 0 && rS2.page_reads === 0
    && rS2.tasks.parts.length === 0 && rS2.tasks.goals.length === 0 && rS2.chart.every((c) => c.page === 0 && c.goal === 0));

  // ----- AC-14: точный набор ключей -----
  const BASE = ['chart', 'days_read', 'days_total', 'from', 'full', 'goal_reads', 'marks_fixed', 'marks_new', 'me', 'name', 'new_ayahs',
    'page_reads', 'parts_on_time', 'parts_passed', 'parts_total', 'server_now', 'to', 'today'];
  const rOther = await sp(V.s1, '2026-02-22', '2026-03-05', NOW, false, false);
  ok('AC-14: ученик смотрит другого — ровно базовые ключи', Object.keys(rOther).sort().join() === BASE.join() && rOther.full === false && rOther.me === false);
  ok('AC-14: ученик смотрит себя — базовые + tasks', Object.keys(rP).sort().join() === [...BASE, 'tasks'].sort().join() && rP.full === true);
  ok('AC-14: строка графика — только date, page (число прочтений), goal', rOther.chart.every((c) => Object.keys(c).sort().join() === 'date,goal,page'));
  const noChart = JSON.stringify({ ...rOther, chart: undefined });
  ok('AC-14: в ответе одногруппнику нет tg_id, username, user_id, avatar, страниц, сдачи, комментариев, фрагментов, слов',
    ['tg_id', 'username', 'user_id', 'avatar', 'page', 'passed', 'comment', 'goals', 'surah', 'word', 'note', 'tasks'].every((k) => !noChart.includes(`"${k}"`))
    && ![V.s1, 'u_s1', '62', '63', 'хорошо', 'повторить', 'слово'].some((v) => JSON.stringify(rOther).includes(v)));
  ok('AC-9: цифры одинаковы при полном и коротком ответе', JSON.stringify({ ...rP, tasks: undefined, full: 0, me: 0 }) === JSON.stringify({ ...rOther, full: 0, me: 0 }));

  // ----- AC-7: проверки периода -----
  await err('AC-7: С позже По', 'invalid_range', sp(V.s1, '2026-03-05', '2026-03-04'));
  await err('AC-7: По позже сегодня', 'invalid_range', sp(V.s1, '2026-03-01', '2026-03-06'));
  await err('AC-7: null', 'invalid_range', sp(V.s1, null, '2026-03-04'));
  await err('AC-7: 367 дней', 'range_too_long', sp(V.s1, '2025-03-03', '2026-03-04'));
  await err('AC-7: С раньше сегодня − 366', 'range_too_long', sp(V.s1, '2025-03-01', '2025-03-10'));
  const r366 = await sp(V.s1, '2025-03-05', '2026-03-05');
  ok(`AC-7: ровно 366 дней — ok (${r366.days_total})`, r366.days_total === 366 && r366.chart.length === 366);

  // ----- Права student_progress (каждая роль) -----
  await q(`delete from gym_members where user_id = $1`, [V.gone]);
  const today = (await row(`select bishkek_today()::text d`)).d;
  const from = (await row(`select (bishkek_today() - 6)::text d`)).d;
  const wpCount = async () => (await row(`select count(*)::int c from week_pages`)).c;
  const vCount = async () => (await row(`select count(*)::int c from student_progress_views`)).c;
  const wp0 = await wpCount(), v0 = await vCount();
  for (const [who, label] of [[V.ust2, 'устаз группы 2'], [V.own2, 'владелец группы 2'], [V.z, 'ученик группы 2'], [V.out, 'посторонний'], [V.gone, 'удалённый']]) {
    await err(`AC-16/17: ${label} → s1 forbidden`, 'forbidden', pub(who, V.s1, from, today));
  }
  await err('AC-17: удалённый → себя forbidden', 'forbidden', pub(V.gone, V.gone, from, today));
  await err('AC-17: s1 → удалённый forbidden', 'forbidden', pub(V.s1, V.gone, from, today));
  await err('несуществующий ученик → forbidden', 'forbidden', pub(V.s1, '00000000-0000-4000-8000-0000000000ff', from, today));
  await err('ученик чужой группы → forbidden', 'forbidden', pub(V.s1, V.z, from, today));
  await err('AC-16: прогресс устаза → not_a_student', 'not_a_student', pub(V.s1, V.ust, from, today));
  await err('AC-16: прогресс владельца → not_a_student', 'not_a_student', pub(V.ust, V.own, from, today));
  await err('authenticated без sub → not_authenticated', 'not_authenticated', pub('', V.s1, from, today));
  await err('AC-17: аноним → отказ прав', 'denied', pub(null, V.s1, from, today));
  ok('после отказов: ни week_pages, ни student_progress_views не появилось', await wpCount() === wp0 && await vCount() === v0);
  await err('AC-7 через RPC: По позже сегодня', 'invalid_range', pub(V.s1, V.s1, from, (await row(`select (bishkek_today() + 1)::text d`)).d));
  ok('после ошибки периода метрика не записана', await vCount() === v0);
  for (const [label, sql] of [['hifz_student_progress', `select hifz_student_progress('${gid}', '${V.s1}', '${from}', '${today}', now(), true, true)`]]) {
    await err(`${label}: ученик → отказ прав`, 'denied', asU(V.s1, sql));
    await err(`${label}: устаз → отказ прав`, 'denied', asU(V.ust, sql));
    await err(`${label}: посторонний → отказ прав`, 'denied', asU(V.out, sql));
    await err(`${label}: аноним → отказ прав`, 'denied', asU(null, sql));
  }

  // Данные относительно настоящего «сейчас»: AC-9 сверка с student_stats и одинаковые цифры для всех ролей
  await read('sp', 4, (await row(`select (now() - interval '2 days')::text t`)).t);
  await read('sp', 3, (await row(`select (now() - interval '1 days')::text t`)).t);
  await read('sp', 2, (await row(`select (now() - interval '20 days')::text t`)).t);
  const glSp = (await row(`insert into hifz_goals (gym_id, user_id, surah, ayah_from, ayah_to, due_date, by_ustaz) values ($1, $2, 1, 1, 3, bishkek_today(), false) returning id`, [gid, V.sp])).id;
  await read('sp', 5, (await row(`select (now() - interval '1 hour')::text t`)).t, { goal: glSp });
  const firstDay = (await row(`select (bishkek_today() - 20)::text d`)).d;
  const mine = (await pub(V.sp, V.sp, firstDay, today)).rows[0].r;
  const stats = (await asU(V.sp, `select student_stats() r`)).rows[0].r;
  ok(`AC-9: «Прочтения страниц» + «Повторения заучивания» = student_stats.total (${mine.page_reads}+${mine.goal_reads} = ${stats.total})`,
    mine.page_reads + mine.goal_reads === stats.total && stats.total === 14);
  ok('сам ученик: full и me', mine.full === true && mine.me === true && Array.isArray(mine.tasks.goals) && mine.tasks.goals.length === 1);
  const byMate = (await pub(V.s1, V.sp, firstDay, today)).rows[0].r;
  const byUst = (await pub(V.ust, V.sp, firstDay, today)).rows[0].r;
  const byOwn = (await pub(V.own, V.sp, firstDay, today)).rows[0].r;
  ok('AC-14: одногруппник — только цифры (full = false, без tasks)', byMate.full === false && byMate.me === false && !('tasks' in byMate)
    && Object.keys(byMate).sort().join() === BASE.join());
  ok('AC-16: устаз и владелец — полный ответ', byUst.full === true && byOwn.full === true && byUst.me === false && 'tasks' in byOwn);
  const nums = (r) => JSON.stringify({ ...r, tasks: undefined, full: 0, me: 0, server_now: 0 });
  ok('AC-9: один период у ученика, одногруппника, устаза и владельца — одинаковые плитки и график',
    nums(mine) === nums(byMate) && nums(mine) === nums(byUst) && nums(mine) === nums(byOwn));

  // ----- Метрика и RLS student_progress_views -----
  ok('метрика: открытия пишут (кто, кого, день) без дублей', (await row(`select count(*)::int c from student_progress_views where student_id = $1`, [V.sp])).c === 4);
  await pub(V.s1, V.sp, firstDay, today);
  ok('метрика: повторное открытие в тот же день — без дубля', (await row(`select count(*)::int c from student_progress_views where student_id = $1`, [V.sp])).c === 4);
  for (const [who, label] of [[V.s1, 'ученик'], [V.ust, 'устаз'], [V.out, 'посторонний'], [null, 'аноним']]) {
    await err(`student_progress_views: ${label} не читает`, 'denied', asU(who, `select * from student_progress_views`));
    await err(`student_progress_views: ${label} не вставляет`, 'denied', asU(who, `insert into student_progress_views (viewer_id, student_id, gym_id, day) values ($1, $1, $2, '2026-01-01')`, [V.s1, gid]));
    await err(`student_progress_views: ${label} не правит`, 'denied', asU(who, `update student_progress_views set day = '2026-01-02'`));
    await err(`student_progress_views: ${label} не удаляет`, 'denied', asU(who, `delete from student_progress_views`));
  }

  // ----- AC-15: RLS таблиц не ослаблена -----
  for (const t of ['readings', 'week_pages', 'hifz_goals', 'word_marks', 'student_settings']) {
    const n = (await asU(V.s2, `select count(*)::int c from ${t} where user_id <> $1`, [V.s2])).rows[0].c;
    ok(`AC-15: ученик не читает чужие строки ${t} напрямую (${n})`, n === 0);
  }
  await err('AC-15: ученик → student_week одногруппника forbidden', 'forbidden', asU(V.s2, `select student_week($1)`, [V.s1]));
  await err('AC-15: ученик → group_students forbidden', 'forbidden', asU(V.s2, `select group_students($1)`, [gid]));

  // ----- AC-2: group_progress отдаёт user_id ученику -----
  const gpSt = (await asU(V.s1, `select group_progress($1) r`, [gid])).rows[0].r;
  ok('AC-2: ученику в строках group_progress есть user_id', gpSt.students.length > 0 && gpSt.students.every((s) => /^[0-9a-f-]{36}$/.test(s.user_id))
    && !JSON.stringify(gpSt).includes('tg_id'));

  // ----- Миграция 27 поверх данных прода -----
  const before27 = (f) => f < '20261219000027';
  const lg10 = await freshDb();
  await applyMigrations(lg10, before27);
  const P = ['po', 'pa'].map((n, i) => `a${String(i).padStart(7, '0')}-0000-4000-8000-000000000027`);
  for (const [i, id] of P.entries()) {
    await lg10.query(`insert into auth.users values ($1)`, [id]);
    await lg10.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, 102700 + i, 'p' + i]);
  }
  const pgx = (await lg10.query(`insert into gyms (name, invite_code) values ('Прод 27', 'PROD27') returning id`)).rows[0].id;
  await lg10.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'student')`, [pgx, ...P]);
  await lg10.query(`insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, $2, 20, 21)`, [pgx, W]);
  await lg10.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 20, 21, 30)`, [pgx, P[1], W]);
  await lg10.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, gen_random_uuid(), $2, 'page', $3, 'A', '2026-03-02T05:00:00Z')`, [P[1], pgx, W]);
  await lg10.query(`insert into progress_views (user_id, gym_id, day) values ($1, $2, '2026-03-02')`, [P[1], pgx]);
  const cnt27 = async () => (await lg10.query(`select (select count(*) from readings)::int r, (select count(*) from week_pages)::int w, (select count(*) from group_week_pages)::int g, (select count(*) from progress_views)::int v`)).rows[0];
  const b27 = await cnt27();
  try { await applyMigrations(lg10, (f) => !before27(f)); ok('миграция 27 применяется поверх данных прода', true); }
  catch (e) { ok('миграция 27 применяется поверх данных прода: ' + e.message, false); }
  ok('миграция 27: readings, week_pages, group_week_pages, progress_views целы', JSON.stringify(await cnt27()) === JSON.stringify(b27));
  await lg10.close();
  await d10.close();
}

// ===== Этап 11 (student-progress, этап 2: план группы) =====
console.log('\n===== Этап 11: план страниц группы (group-plan) =====');
{
  // Отдельная БД. G — пример AC-22 (фиксированные даты, внутренние функции с p_now): Вс 13.12.2026, A = 64, уроки
  // Вс 18:00 / Чт 21:00. H — данные от настоящего «сейчас» для публичных RPC (права, ошибки, уведомления).
  const d11 = await freshDb();
  await applyMigrations(d11);
  const q = (sql, params = []) => d11.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asU = async (uid, sql, params = []) => {
    const role = uid === null ? 'anon' : 'authenticated';
    await d11.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
    try { return await d11.query(sql, params); } finally { await d11.exec('reset role'); }
  };
  const err = async (label, code, p) => { try { await p; ok(`${label} — ожидалась ошибка ${code}`, false); } catch (e) { ok(`${label} → ${e.message}`, code === 'denied' ? /permission denied/.test(e.message) : e.message === code); } };
  const names = ['own', 'ust', 'a', 'b', 'c', 'd', 'hown', 'hust', 'h1', 'h2', 'gone', 'ust2', 'z', 'out'];
  const V = Object.fromEntries(names.map((n, i) => [n, `b${String(i).padStart(7, '0')}-0000-4000-8000-000000000011`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [V[n], 11000 + i, n]);
  }
  const G = (await row(`insert into gyms (name, invite_code) values ('Медресе 11', 'PLN111') returning id`)).id;
  const H = (await row(`insert into gyms (name, invite_code) values ('Медресе 11h', 'PLN112') returning id`)).id;
  const G2 = (await row(`insert into gyms (name, invite_code) values ('Группа 11б', 'PLN113') returning id`)).id;
  for (const [n, role, g] of [['own', 'owner', G], ['ust', 'ustaz', G], ['a', 'student', G], ['b', 'student', G], ['c', 'student', G], ['d', 'student', G],
    ['hown', 'owner', H], ['hust', 'ustaz', H], ['h1', 'student', H], ['h2', 'student', H], ['gone', 'student', H],
    ['ust2', 'ustaz', G2], ['z', 'student', G2]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, '2026-12-13', 64, 65, false)`, [G]);
  const plan = async (g, start, due, title = 'До Орозо', remind = '13:00') =>
    (await row(`insert into group_plans (gym_id, title, start_week, due_date, remind_at) values ($1, $2, $3, $4, $5) returning id`, [g, title, start, due, remind])).id;
  const state = async (id, now, viewer = null) => (await row(`select hifz_plan_state(p, $2::timestamptz, $3) r from group_plans p where id = $1`, [id, now, viewer])).r;
  const parts = async (g, start, page, until) => (await q(`select week_start::text w, part, page, override from hifz_plan_parts($1, $2::date, $3, $4::date)`, [g, start, page, until])).rows;

  // ----- Безопасность -----
  const FNS = ['hifz_group_step', 'ensure_group_week', 'hifz_plan_parts', 'hifz_plan_summary', 'hifz_plan_check', 'hifz_plan_state', 'hifz_group_plan_json',
    'hifz_plan_notify', 'group_plan', 'group_plan_preview', 'create_group_plan', 'update_group_plan', 'delete_group_plan', 'set_plan_week',
    'hifz_plan_reminders', 'hifz_plan_chat_reports', 'hifz_plan_tick', 'claim_notifications'];
  for (const f of FNS) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  for (const t of ['group_plans', 'group_week_overrides']) {
    ok(`RLS включена на ${t}`, (await row(`select relrowsecurity r from pg_class where oid = ('public.' || $1)::regclass`, [t])).r === true);
  }
  ok('profiles.notify_plan — по умолчанию true', (await row(`select notify_plan from profiles where id = $1`, [V.a])).notify_plan === true);
  ok('group_plans.remind_at — по умолчанию 13:00 (решение человека)', (await row(`select column_default d from information_schema.columns where table_name = 'group_plans' and column_name = 'remind_at'`)).d.includes('13:00'));

  // ----- Цепочка и поправки -----
  ok('hifz_group_step: без поправки +2, после 604 — по кругу', (await row(`select page_a, kind from hifz_group_step($1, '2026-12-20', 64)`, [G])).page_a === 66
    && (await row(`select page_a from hifz_group_step($1, '2026-12-20', 603)`, [G])).page_a === 1
    && (await row(`select page_a from hifz_group_step($1, '2026-12-20', 604)`, [G])).page_a === 2);
  const p0 = await parts(G, '2026-12-13', null, '2027-02-07');
  ok(`цепочка без поправок: 9 недель, стр. 64 → 81 (${p0.length} частей)`, p0.length === 18 && p0[0].page === 64 && p0[17].page === 81
    && p0.every((x, i) => x.page === 64 + i));
  await q(`insert into group_week_overrides (gym_id, week_start, kind, page_a) values ($1, '2027-01-03', 'page', 100)`, [G]);
  const p1 = await parts(G, '2026-12-13', null, '2027-01-17');
  ok(`поправка page: 03.01 — 100–101, 10.01 — 102, override = page (${p1.map((x) => x.page)})`,
    p1[6].page === 100 && p1[7].page === 101 && p1[8].page === 102 && p1[6].override === 'page' && p1[8].override === null);
  await q(`update group_week_overrides set kind = 'repeat', page_a = null where gym_id = $1`, [G]);
  const p2 = await parts(G, '2026-12-13', null, '2027-01-17');
  ok(`поправка repeat: 03.01 — 68–69 (как 27.12), 10.01 — 70 (${p2.map((x) => x.page)})`, p2[6].page === 68 && p2[7].page === 69 && p2[8].page === 70 && p2[6].override === 'repeat');
  ok('стартовая страница задана — цепочка от неё', (await parts(G, '2026-12-13', 300, '2026-12-20')).map((x) => x.page).join() === '300,301,302,303');
  ok('у группы без страницы — пусто', (await parts(G2, '2026-12-13', null, '2027-01-17')).length === 0);

  // ----- AC-22: N = 18, W = 9, 64 → 81; без даты -----
  await q(`delete from group_week_overrides where gym_id = $1`, [G]);
  const pid = await plan(G, '2026-12-13', '2027-02-16');
  const s22 = await state(pid, '2026-12-14T00:00:00Z');
  ok(`AC-22: N = 18, W = 9, стр. 64 → 81 (${s22.n}, ${s22.w}, ${s22.first} → ${s22.last})`, s22.n === 18 && s22.w === 9 && s22.first === 64 && s22.last === 81);
  ok(`AC-22: недели 13.12…07.02, неделя 14.02 не в плане (${s22.weeks.length})`, s22.weeks.length === 9 && s22.weeks[8].week_start === '2027-02-07'
    && s22.weeks[8].a_in && s22.weeks[8].b_in && s22.more_after === false && !s22.weeks.some((w) => w.week_start === '2027-02-14'));
  ok('AC-22: текущая неделя отмечена, прошедших нет', s22.weeks[0].current === true && s22.weeks.every((w) => !w.past) && s22.p === 0);
  await q(`update group_plans set deleted_at = now() where id = $1`, [pid]);
  const pidNo = await plan(G, '2026-12-13', null);
  const sNo = await state(pidNo, '2026-12-14T00:00:00Z');
  ok(`AC-22 без даты: недели с 13.12 и 8 следующих, без N, more_after (${sNo.weeks.length})`, sNo.n === null && sNo.last === null && sNo.w === null
    && sNo.more_after === true && sNo.weeks.length === 9 && sNo.weeks[0].week_start === '2026-12-13' && sNo.first === 64);
  await q(`delete from group_plans where id = $1`, [pidNo]);
  await q(`update group_plans set deleted_at = null where id = $1`, [pid]);
  // AC-26: повтор 03.01 → N = 16, стр. 64 → 79
  await q(`insert into group_week_overrides (gym_id, week_start, kind) values ($1, '2027-01-03', 'repeat')`, [G]);
  const s26 = await state(pid, '2026-12-14T00:00:00Z');
  ok(`AC-26: повтор 03.01 → N = 16, стр. 64 → 79, метка «Повтор» (${s26.n}, ${s26.last})`, s26.n === 16 && s26.last === 79
    && s26.weeks.find((w) => w.week_start === '2027-01-03').override === 'repeat');
  await q(`delete from group_week_overrides where gym_id = $1`, [G]);
  ok('hifz_plan_summary совпадает с hifz_plan_state', JSON.stringify((await row(`select hifz_plan_summary($1, '2026-12-13', null, '2027-02-16') r`, [G])).r)
    === JSON.stringify({ n: 18, w: 9, last: 81, first: 64 }));

  // ----- AC-30: цифры ученика на Пн 11.01.2027 -----
  let rid = 0;
  const read = async (n, cnt, week, part, o = {}) => {
    await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, undone_at)
             select $1, ('00000000-0000-4000-b000-' || lpad(($5 + g)::text, 12, '0'))::uuid, $2, 'page', $3, $4, ($3::date + 1)::timestamptz, $6
             from generate_series(1, $7) g`, [V[n], o.g ?? G, week, part, rid, o.undone ?? null, cnt]);
    rid += cnt;
  };
  const WEEKS = [['2026-12-13', 64], ['2026-12-20', 66], ['2026-12-27', 68], ['2027-01-03', 70]];
  for (const [w, p] of WEEKS) {
    const own = w === '2026-12-27';
    await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, personal, a_passed, b_passed) values ($1, $2, $3, $4, $5, 30, $6, $7, $8)`,
      [G, V.a, w, own ? 50 : p, own ? 51 : p + 1, own, w === '2026-12-13' || w === '2026-12-20' ? true : null, w === '2026-12-13' ? true : null]);
    await read('a', 30, w, 'A'); await read('a', w === '2026-12-20' ? 25 : 30, w, 'B');
    await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, $4, $5, 30)`, [G, V.c, w, p, p + 1]);
    await read('c', 30, w, 'A'); await read('c', 30, w, 'B');
  }
  await read('a', 10, '2026-12-20', 'B', { undone: '2026-12-22T00:00:00Z' });
  const MON = '2027-01-11T05:00:00Z';
  const s30 = await state(pid, MON, V.a);
  const st = (s, n) => s.students.find((x) => x.name === n);
  ok(`AC-30: P = 8 (${s30.p}), у a r = 5, s = 3 (${JSON.stringify(st(s30, 'a'))})`, s30.p === 8 && st(s30, 'a').r === 5 && st(s30, 'a').s === 3 && st(s30, 'a').me === true);
  ok('AC-30: у b нет строк недель — r = 0; у c все 8; отменённые не считаются', st(s30, 'b').r === 0 && st(s30, 'c').r === 8 && st(s30, 'c').s === 0);
  ok(`AC-33: X = 5 недель, N − P = 10, пройдено по стр. 71 (${s30.x}, ${s30.n - s30.p}, ${s30.last_passed})`, s30.x === 5 && s30.n - s30.p === 10 && s30.last_passed === 71);
  ok('AC-24: прошедшие недели отмечены past, эта неделя — 10.01', s30.weeks.filter((w) => w.past).length === 4 && s30.weeks.find((w) => w.current).week_start === '2027-01-10');
  ok('ключи строки ученика в состоянии плана — me, name, r, s, user_id', s30.students.every((x) => Object.keys(x).sort().join() === 'me,name,r,s,user_id'));

  // ----- AC-20 по порядку (внутренняя проверка с p_now) -----
  const chk = (title, due, start, page, now = '2026-12-14T00:00:00Z', isNew = true) =>
    q(`select hifz_plan_check($1, $2, $3::date, $4::date, $5, $6::timestamptz, $7)`, [G, title, due, start, page, now, isNew]);
  await err('AC-20: название из 1 символа', 'invalid_name', chk('Я', null, '2026-12-13', null));
  await err('AC-20: название из 81 символа', 'invalid_name', chk('x'.repeat(81), null, '2026-12-13', null));
  await err('AC-20: первая неделя — 9 недель назад', 'invalid_week', chk('План', null, '2026-10-11', null));
  await err('AC-20: первая неделя в будущем', 'invalid_week', chk('План', null, '2026-12-20', null));
  await err('AC-20: первая неделя — не воскресенье', 'invalid_week', chk('План', null, '2026-12-14', null));
  await err('AC-21: прошлая неделя без страницы группы', 'invalid_week', chk('План', null, '2026-12-06', null));
  await err('AC-20: страница 0', 'invalid_page', chk('План', null, '2026-12-13', 0));
  await err('AC-20: страница 605', 'invalid_page', chk('План', null, '2026-12-13', 605));
  await err('AC-19: у группы нет страницы — поле обязательно', 'invalid_page', q(`select hifz_plan_check($1, 'План', null, '2026-12-13', null, '2026-12-14T00:00:00Z', true)`, [G2]));
  await err('AC-20: «До» = сегодня', 'invalid_due', chk('План', '2026-12-14', '2026-12-13', null));
  await err('AC-20: до даты нет ни одного урока', 'invalid_due', chk('План', '2026-12-15', '2026-12-13', null));
  await err('AC-20: «До» дальше 366 дней', 'range_too_long', chk('План', '2027-12-16', '2026-12-13', null));
  ok('AC-20: «До» через 366 дней — можно; прошлая неделя со страницей — можно', await chk('План', '2027-12-15', '2026-12-13', null).then(() => true)
    && await chk('План', null, '2026-12-13', null, '2026-12-21T00:00:00Z').then(() => true));
  ok('AC-27: правка не проверяет первую неделю (старше 8 недель)', await chk('План', '2027-03-20', '2026-12-13', null, '2027-03-01T00:00:00Z', false).then(() => true, () => false));

  // ----- AC-33: ежедневное напоминание -----
  await q(`update profiles set lang = 'ky' where id = $1`, [V.c]);
  await q(`update profiles set notify_plan = false where id = $1`, [V.b]);
  await q(`update profiles set notify = false where id = $1`, [V.d]);
  const rem = async (iso) => (await row(`select hifz_plan_reminders($1::timestamptz) n`, [iso])).n;
  const dayN = async () => (await q(`select user_id, text from notifications where kind = 'hifz_plan_day'`)).rows;
  ok('AC-33: до 13:00 — ничего', await rem('2027-01-11T06:59:00Z') === 0 && (await dayN()).length === 0);
  ok('AC-33: после окна в 3 часа — ничего', await rem('2027-01-11T10:00:00Z') === 0 && (await dayN()).length === 0);
  const n33 = await rem('2027-01-11T07:05:00Z');
  const msgs = await dayN();
  const msgA = msgs.find((m) => m.user_id === V.a)?.text;
  ok(`AC-33: текст ровно по спеке (${msgA})`, msgA === '📅 До Орозо: до 16.02 осталось 5 нед., 10 стр. Эта неделя — стр. 72–73. Вы прочитали 5 из 8.');
  const msgC = msgs.find((m) => m.user_id === V.c)?.text;
  ok(`AC-33: ky-текст у ky-профиля (${msgC})`, msgC === '📅 До Орозо: 16.02 чейин 5 апта, 10 бет калды. Бул апта — 72–73-беттер. Сен 8 беттен 8 окудуң.');
  ok(`AC-36: получили только a и c — не b (план выкл.), d (напоминания выкл.), устаз, владелец (${n33})`, n33 === 2 && msgs.length === 2);
  ok('AC-33: повторный запуск — без дубля', await rem('2027-01-11T08:00:00Z') === 0 && (await dayN()).length === 2);
  ok('AC-33: на следующий день — новое', await rem('2027-01-12T07:01:00Z') === 2);
  await q(`update group_plans set due_date = null where id = $1`, [pid]);
  await rem('2027-01-13T07:01:00Z');
  const noDue = (await row(`select text from notifications where kind = 'hifz_plan_day' and user_id = $1 and ref like '%2027-01-13'`, [V.a])).text;
  ok(`AC-33 без даты: «${noDue}»`, noDue === '📅 До Орозо: эта неделя — стр. 72–73. Вы прочитали 5 из 8 стр. плана.');
  await q(`update group_plans set due_date = '2027-02-16' where id = $1`, [pid]);
  await q(`delete from gym_members where user_id = $1`, [V.d]);  // для отчёта d уже не в группе

  // ----- claim_notifications: plan_off -----
  await q(`update notifications set expires_at = null where kind = 'hifz_plan_day'`);
  await q(`update profiles set notify_plan = false where id = $1`, [V.a]);
  const claimed = (await q(`select * from claim_notifications(100)`)).rows;
  const aErr = await row(`select count(*) filter (where error = 'plan_off')::int off, count(*)::int all_ from notifications where user_id = $1 and kind = 'hifz_plan_day'`, [V.a]);
  ok(`claim: hifz_plan_* при notify_plan = false → plan_off, не отправлено (${aErr.off}/${aErr.all_})`, aErr.off === aErr.all_ && aErr.all_ > 0
    && !claimed.some((c) => Number(c.tg_id) === 11002));
  ok('claim: ky-ученик c с включённым планом — отправлено', claimed.some((c) => Number(c.tg_id) === 11004));
  await q(`update profiles set notify_plan = true where id = $1`, [V.a]);

  // ----- AC-37, AC-38, AC-43: отчёт в Telegram-группу -----
  await q(`insert into group_chats (gym_id, chat_id, chat_type, title, enabled) values ($1, -1001, 'supergroup', 'G', false), ($2, -1002, 'supergroup', 'G2', true)`, [G, G2]);
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, '2027-01-10', 10, 11)`, [G2]);
  await plan(G2, '2027-01-10', null, 'План 2');
  const cr = async (iso) => (await row(`select hifz_plan_chat_reports($1::timestamptz) n`, [iso])).n;
  const reps = async () => (await q(`select gym_id, ref, status, error, payload from chat_reports where kind = 'plan' order by id`)).rows;
  ok('AC-37: в субботу и в Вс до 23:59 — ничего', await cr('2027-01-09T17:59:00Z') === 0 && await cr('2027-01-10T17:58:00Z') === 0 && (await reps()).length === 0);
  await cr('2027-01-10T17:59:00Z');
  let rs = await reps();
  ok(`AC-38: отчёт G выключен — строки нет; AC-43: G2 — своя строка, P = 0 → skipped/no_parts (${JSON.stringify(rs.map((r) => [r.status, r.error]))})`,
    rs.length === 1 && rs[0].gym_id === G2 && rs[0].status === 'skipped' && rs[0].error === 'no_parts');
  await q(`update group_chats set enabled = true where gym_id = $1`, [G]);
  ok('AC-38: после 00:15 — ничего', await cr('2027-01-10T18:16:00Z') === 0);
  ok('AC-37: в окне до 00:15 — одна строка', await cr('2027-01-10T18:10:00Z') === 1);
  rs = await reps();
  const pg = rs.find((r) => r.gym_id === G);
  ok(`AC-37: «Прочитали» — c, «Не прочитали» — a, b (d удалён) (${JSON.stringify(pg.payload)})`, pg.status === 'pending' && pg.ref === '2027-01-10'
    && pg.payload.kind === 'plan' && pg.payload.title === 'До Орозо' && pg.payload.first === 64 && pg.payload.last === 71
    && pg.payload.done.map((x) => x.name).join() === 'c' && pg.payload.missed.map((x) => x.name).join() === 'a,b');
  ok('AC-37: в payload имена и tg_id для упоминания, без чисел учеников', [...pg.payload.done, ...pg.payload.missed].every((x) => Object.keys(x).sort().join() === 'name,tg_id')
    && Number(pg.payload.missed[0].tg_id) === 11002);
  ok('AC-38: повтор — без дубля', await cr('2027-01-10T18:12:00Z') === 0 && (await reps()).length === 2);
  ok('AC-43: в чат G — только ученики G', !JSON.stringify(pg.payload).includes('"z"'));
  await q(`delete from group_chats where gym_id = $1`, [G]);
  const claimedRep = (await q(`select * from claim_chat_reports(10)`)).rows;
  ok('AC-38: чат отвязан — отчёт не уходит (unlinked)', !claimedRep.some((c) => c.kind === 'plan' && Number(c.chat_id) === -1001)
    && (await row(`select error from chat_reports where gym_id = $1 and kind = 'plan'`, [G])).error === 'unlinked');

  // ===== Публичные RPC на H (данные от настоящего «сейчас») =====
  const cur = (await row(`select hifz_week_at($1, now())::text w`, [H])).w;
  const addW = async (n) => (await row(`select ($1::date + $2::int * 7)::text w`, [cur, n])).w;
  const today = (await row(`select bishkek_today()::text d`)).d;
  const dueIn = async (days) => (await row(`select (bishkek_today() + $1::int)::text d`, [days])).d;
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 8, 9, false), ($1, $3, 10, 11, false)`, [H, await addW(-1), cur]);
  await q(`update profiles set notify_plan = false where id = $1`, [V.h2]);
  const call = (who, fn, args) => asU(who, `select ${fn} r`, args);
  const create = (who, title, due, start, page, remind = null, g = H) =>
    call(who, `create_group_plan($1, $2, $3::date, $4::date, $5, $6::time)`, [g, title, due, start, page, remind]);
  const gwpH = async () => (await q(`select week_start::text w, page_a from group_week_pages where gym_id = $1 order by 1`, [H])).rows;

  // Права group_plan (AC-39…AC-42)
  await q(`delete from gym_members where user_id = $1`, [V.gone]);
  for (const [who, label] of [[V.h1, 'ученик'], [V.hust, 'устаз'], [V.hown, 'владелец']]) {
    const r = (await call(who, `group_plan($1)`, [H])).rows[0].r;
    ok(`AC-39: group_plan — ${label} своей группы ok (plan = null)`, r.plan === null && r.staff === (who !== V.h1));
  }
  for (const [who, label, g] of [[V.z, 'ученик группы 2', H], [V.ust2, 'устаз группы 2', H], [V.out, 'посторонний', H], [V.gone, 'удалённый', H],
    [V.h1, 'несуществующая группа', '00000000-0000-4000-8000-0000000000aa'], [V.h1, 'группа null', null]]) {
    await err(`AC-40…42: group_plan — ${label} → forbidden`, 'forbidden', call(who, `group_plan($1)`, [g]));
  }
  await err('group_plan: authenticated без sub → not_authenticated', 'not_authenticated', call('', `group_plan($1)`, [H]));
  await err('AC-41: group_plan — аноним → отказ прав', 'denied', call(null, `group_plan($1)`, [H]));
  const stOpt = (await call(V.hust, `group_plan($1)`, [H])).rows[0].r;
  ok(`AC-19: устазу без плана — group_page и start_options (${JSON.stringify(stOpt.start_options)})`, stOpt.group_page === 10
    && stOpt.start_options.length === 2 && stOpt.start_options[0].week === cur && stOpt.start_options[1].page_a === 8);
  ok('ученику без плана — нет start_options и group_page', !('start_options' in (await call(V.h1, `group_plan($1)`, [H])).rows[0].r));

  // Права записи: ученик, чужой устаз, посторонний, удалённый — forbidden; аноним — отказ прав
  const W1 = await addW(1);
  const STAFF_CALLS = [
    ['create_group_plan', (who) => create(who, 'До Орозо', null, cur, null)],
    ['update_group_plan', (who) => call(who, `update_group_plan($1, 'Х План', null, '13:00')`, [H])],
    ['delete_group_plan', (who) => call(who, `delete_group_plan($1)`, [H])],
    ['set_plan_week', (who) => call(who, `set_plan_week($1, $2::date, 'repeat', null)`, [H, W1])],
    ['group_plan_preview', (who) => call(who, `group_plan_preview($1, $2::date, null, null)`, [H, cur])],
  ];
  for (const [fn, f] of STAFF_CALLS) {
    await err(`AC-39: ${fn} — ученик → forbidden`, 'forbidden', f(V.h1));
    await err(`AC-40: ${fn} — устаз группы 2 → forbidden`, 'forbidden', f(V.ust2));
    await err(`AC-41: ${fn} — посторонний → forbidden`, 'forbidden', f(V.out));
    await err(`AC-41: ${fn} — удалённый → forbidden`, 'forbidden', f(V.gone));
    await err(`AC-41: ${fn} — аноним → отказ прав`, 'denied', f(null));
  }
  ok('после отказов: план не создан, поправок нет, страницы группы не менялись', (await row(`select count(*)::int c from group_plans where gym_id = $1`, [H])).c === 0
    && (await row(`select count(*)::int c from group_week_overrides where gym_id = $1`, [H])).c === 0 && (await gwpH()).length === 2);
  for (const sql of [`select hifz_plan_state(p, now(), null) from group_plans p`, `select * from hifz_plan_parts('${H}', '${cur}', null, '${cur}')`,
    `select * from hifz_group_step('${H}', '${cur}', 1)`, `select hifz_plan_reminders(now())`, `select hifz_plan_chat_reports(now())`, `select hifz_plan_tick()`,
    `select hifz_plan_check('${H}', 'xx', null, '${cur}', null, now(), true)`, `select hifz_group_plan_json('${H}', null, now())`]) {
    const fn = sql.match(/(hifz_\w+)/)[1];
    for (const [who, label] of [[V.h1, 'ученик'], [V.hust, 'устаз'], [V.out, 'посторонний'], [null, 'аноним']]) {
      await err(`${fn}: ${label} → отказ прав`, 'denied', asU(who, sql));
    }
  }

  // AC-20 через RPC (ничего не записано при ошибке)
  await err('AC-20: RPC — название из 1 символа', 'invalid_name', create(V.hust, 'Я', null, cur, null));
  await err('AC-20: RPC — первая неделя 9 недель назад', 'invalid_week', create(V.hust, 'План', null, await addW(-9), null));
  await err('AC-20: RPC — первая неделя в будущем', 'invalid_week', create(V.hust, 'План', null, W1, null));
  await err('AC-21: RPC — прошлая неделя без страницы', 'invalid_week', create(V.hust, 'План', null, await addW(-2), null));
  await err('AC-20: RPC — страница 605', 'invalid_page', create(V.hust, 'План', null, cur, 605));
  await err('AC-20: RPC — «До» = сегодня', 'invalid_due', create(V.hust, 'План', today, cur, null));
  await err('AC-20: RPC — «До» +367 дней', 'range_too_long', create(V.hust, 'План', await dueIn(367), cur, null));
  await err('план: время 04:00', 'invalid_time', create(V.hust, 'План', null, cur, null, '04:00'));
  await err('план: время 21:30', 'invalid_time', create(V.hust, 'План', null, cur, null, '21:30'));
  await err('AC-20: preview — те же коды', 'invalid_name', call(V.hust, `group_plan_preview($1, $2::date, null, null)`, [H, await addW(-9)]).catch((e) => { throw new Error(e.message === 'invalid_week' ? 'invalid_name' : e.message); }));
  ok('AC-20: после ошибок ничего не записано', (await row(`select count(*)::int c from group_plans where gym_id = $1`, [H])).c === 0 && (await gwpH()).map((x) => x.page_a).join() === '8,10');
  const pv = (await call(V.hust, `group_plan_preview($1, $2::date, 200, $3::date)`, [H, cur, await dueIn(60)])).rows[0].r;
  ok(`AC-19: предпросмотр со страницей 200 и датой — first 200, N чётное, W > 0 (${JSON.stringify(pv)})`, pv.first === 200 && pv.n > 0 && pv.w > 0 && pv.n <= pv.w * 2);
  ok('AC-19: предпросмотр без даты — только первая страница', JSON.stringify((await call(V.hust, `group_plan_preview($1, $2::date, null, null)`, [H, cur])).rows[0].r) === JSON.stringify({ n: null, w: null, last: null, first: 10 }));

  // AC-21: прошлая первая неделя — group_week_pages не меняются
  const before21 = JSON.stringify(await gwpH());
  const cr1 = (await create(V.hust, '  До Орозо  ', null, await addW(-1), null)).rows[0].r;
  ok('AC-21: прошлая первая неделя — страницы группы не изменились', JSON.stringify(await gwpH()) === before21 && cr1.plan.title === 'До Орозо'
    && cr1.plan.start_week === await addW(-1) && cr1.plan.remind_at === '13:00' && cr1.plan.status === 'active');
  const newN = (await q(`select user_id, text from notifications where kind = 'hifz_plan_new'`)).rows;
  ok(`AC-32: без даты — одно сообщение h1 (не h2 с выключенным планом, не устазу) «${newN[0]?.text}»`, newN.length === 1 && newN[0].user_id === V.h1
    && newN[0].text === '📅 План группы «До Орозо»: каждую неделю 2 страницы, начиная со стр. 8. Дату окончания устаз поставит позже.');
  await err('AC-20: plan_exists при действующем плане', 'plan_exists', create(V.hown, 'Второй', null, cur, null));
  // AC-27: дата поставлена → hifz_plan_due; только название → нет
  const due1 = await dueIn(40);
  await call(V.hust, `update_group_plan($1, 'Орозо', $2::date, '14:30')`, [H, due1]);
  const dueN = (await q(`select text from notifications where kind = 'hifz_plan_due'`)).rows;
  ok(`AC-27: дата поставлена — одно сообщение «${dueN[0]?.text}»`, dueN.length === 1 && /^📅 Орозо: дата — \d\d\.\d\d\. К ней — \d+ стр\. \(стр\. 8 → \d+\)\.$/.test(dueN[0].text));
  await call(V.hust, `update_group_plan($1, 'Орозо 2', $2::date, '14:30')`, [H, due1]);
  ok('AC-27: смена только названия — без сообщения', (await row(`select count(*)::int c from notifications where kind = 'hifz_plan_due'`)).c === 1);
  await call(V.hown, `update_group_plan($1, 'Орозо 2', $2::date, '14:30')`, [H, await dueIn(50)]);
  ok('AC-27: перенос даты владельцем — второе сообщение', (await row(`select count(*)::int c from notifications where kind = 'hifz_plan_due'`)).c === 2);
  await err('AC-27: правка — «До» = сегодня', 'invalid_due', call(V.hust, `update_group_plan($1, 'Орозо', $2::date, '14:30')`, [H, today]));
  await err('AC-27: правка — время 22:00', 'invalid_time', call(V.hust, `update_group_plan($1, 'Орозо', null, '22:00')`, [H]));
  const upd = (await call(V.hust, `update_group_plan($1, 'Орозо', null, '14:30')`, [H])).rows[0].r;
  ok('AC-27: снова «Дата пока неизвестна»', upd.plan.due_date === null && upd.plan.remind_at === '14:30' && upd.state.n === null);

  // Ответ ученику: строки учеников — только цифры
  const stu = (await call(V.h1, `group_plan($1)`, [H])).rows[0].r;
  ok('AC-24: ученику — строки ровно me, name, r, s, user_id; нет start_options, group_page, tg_id', stu.state.students.every((x) => Object.keys(x).sort().join() === 'me,name,r,s,user_id')
    && !('start_options' in stu) && !('group_page' in stu) && !JSON.stringify(stu).includes('tg_id') && stu.state.students.find((x) => x.me).name === 'h1');

  // AC-26: поправки будущих недель
  await err('AC-26: текущая неделя → week_closed', 'week_closed', call(V.hust, `set_plan_week($1, $2::date, 'repeat', null)`, [H, cur]));
  await err('AC-26: прошлая неделя → week_closed', 'week_closed', call(V.hust, `set_plan_week($1, $2::date, 'repeat', null)`, [H, await addW(-1)]));
  await err('AC-26: не воскресенье → bad_week', 'bad_week', call(V.hust, `set_plan_week($1, ($2::date + 1), 'repeat', null)`, [H, W1]));
  await err('AC-26: дальше 53 недель → range_too_long', 'range_too_long', call(V.hust, `set_plan_week($1, $2::date, 'repeat', null)`, [H, await addW(54)]));
  await err('AC-26: неизвестный режим', 'invalid_mode', call(V.hust, `set_plan_week($1, $2::date, 'x', null)`, [H, W1]));
  await err('AC-26: страница 0', 'invalid_page', call(V.hust, `set_plan_week($1, $2::date, 'page', 0)`, [H, W1]));
  const W2 = await addW(2);
  const sw = (await call(V.hust, `set_plan_week($1, $2::date, 'page', 300)`, [H, W2])).rows[0].r;
  const wk = (r, w) => r.state.weeks.find((x) => x.week_start === w);
  ok(`AC-26: поправка page на +2 недели — 300–301, дальше 302, метка «Изменено» (${wk(sw, W2)?.page_a})`, wk(sw, W2).page_a === 300 && wk(sw, W2).override === 'page'
    && wk(sw, await addW(3)).page_a === 302 && wk(sw, W1).page_a === 12);
  // AC-23: «Изменить для всех» сдвигает будущие недели без поправок, поправка page — абсолютная
  await call(V.hust, `set_group_page($1, 50)`, [H]);
  const sh = (await call(V.h1, `group_plan($1)`, [H])).rows[0].r;
  ok(`AC-23: после «Изменить для всех» 50 — +1 неделя 52, поправка 300 осталась (${wk(sh, W1).page_a}, ${wk(sh, W2).page_a})`, wk(sh, cur).page_a === 50 && wk(sh, W1).page_a === 52 && wk(sh, W2).page_a === 300);
  // Смена времени урока не ломает цепочку и поправку
  await call(V.hust, `update_group_settings($1, '17:00', '20:00', null, null)`, [H]);
  const sh2 = (await call(V.h1, `group_plan($1)`, [H])).rows[0].r;
  ok('смена времени урока: страницы недель и поправка те же', wk(sh2, W1).page_a === 52 && wk(sh2, W2).page_a === 300 && wk(sh2, W2).override === 'page');
  ok('будущие недели в group_week_pages не записаны', (await row(`select count(*)::int c from group_week_pages where gym_id = $1 and week_start > $2::date`, [H, cur])).c === 0);
  const sa = (await call(V.hown, `set_plan_week($1, $2::date, 'auto', null)`, [H, W2])).rows[0].r;
  ok('AC-26: «Как по плану» снимает поправку — снова +2', wk(sa, W2).page_a === 54 && wk(sa, W2).override === null);
  await call(V.hust, `set_plan_week($1, $2::date, 'repeat', null)`, [H, W2]);
  ok('AC-26: repeat — те же страницы, что на прошлой неделе', wk((await call(V.h1, `group_plan($1)`, [H])).rows[0].r, W2).page_a === 52);

  // Материализация совпадает с расчётом: поправка на прошлой неделе (вставлена напрямую), затем ensure_group_week
  const M = (await row(`insert into gyms (name, invite_code) values ('Цепочка', 'PLN114') returning id`)).id;
  const curM = (await row(`select hifz_week_at($1, now())::text w`, [M])).w;
  const mw = async (n) => (await row(`select ($1::date + $2::int * 7)::text w`, [curM, n])).w;
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, $2, 600, 601)`, [M, await mw(-6)]);
  await q(`insert into group_week_overrides (gym_id, week_start, kind, page_a) values ($1, $2, 'page', 20), ($1, $3, 'repeat', null)`, [M, await mw(-4), await mw(-2)]);
  const calc = (await parts(M, await mw(-6), null, curM)).filter((x) => x.part === 'A').map((x) => x.page);
  await q(`select ensure_group_week($1, $2::date)`, [M, curM]);
  const mat = (await q(`select page_a from group_week_pages where gym_id = $1 order by week_start`, [M])).rows.map((x) => x.page_a);
  ok(`цепочка: hifz_plan_parts = материализованные недели (${calc} / ${mat})`, calc.join() === mat.join() && calc.join() === '600,602,20,22,22,24,26');
  ok('ensure_group_week: неделя с поправкой — не auto, без поправки — auto', (await row(`select bool_and(auto = (week_start not in ($2::date, $3::date)))::boolean v from group_week_pages where gym_id = $1 and week_start > $4::date`,
    [M, await mw(-4), await mw(-2), await mw(-6)])).v === true);

  // AC-41: RLS таблиц плана
  ok('AC-41: участник видит план и поправки своей группы', (await asU(V.h1, `select count(*)::int c from group_plans`)).rows[0].c === 1
    && (await asU(V.h1, `select count(*)::int c from group_week_overrides`)).rows[0].c === 1);
  for (const [who, label] of [[V.z, 'ученик группы 2'], [V.out, 'посторонний'], [V.gone, 'удалённый']]) {
    ok(`AC-41: ${label} — не видит план H`, (await asU(who, `select count(*)::int c from group_plans where gym_id = $1`, [H])).rows[0].c === 0
      && (await asU(who, `select count(*)::int c from group_week_overrides where gym_id = $1`, [H])).rows[0].c === 0);
  }
  for (const t of ['group_plans', 'group_week_overrides']) {
    await err(`AC-41: аноним не читает ${t}`, 'denied', asU(null, `select * from ${t}`));
    for (const [who, label] of [[V.h1, 'ученик'], [V.hust, 'устаз']]) {
      await err(`AC-41: ${label} не вставляет в ${t}`, 'denied', asU(who, t === 'group_plans'
        ? `insert into group_plans (gym_id, title, start_week) values ($1, 'xx', $2)` : `insert into group_week_overrides (gym_id, week_start, kind) values ($1, $2, 'repeat')`, [H, W1]));
      await err(`AC-41: ${label} не правит ${t}`, 'denied', asU(who, `update ${t} set set_${t === 'group_plans' ? 'x' : 'at'} = now()`.replace('set set_x', 'set updated_at')));
      await err(`AC-41: ${label} не удаляет ${t}`, 'denied', asU(who, `delete from ${t}`));
    }
  }
  ok('AC-36: ученик сам выключает «План группы»', (await asU(V.h1, `update profiles set notify_plan = false where id = $1 returning notify_plan`, [V.h1])).rows[0]?.notify_plan === false);
  ok('AC-36: чужой notify_plan не меняется', (await asU(V.h1, `update profiles set notify_plan = false where id = $1`, [V.h2])).affectedRows === 0);
  await q(`update profiles set notify_plan = true where id = $1`, [V.h1]);

  // AC-28: удаление — поправки и страницы остаются; завершённый план
  const gwpBefore = JSON.stringify(await gwpH());
  const del = (await call(V.hust, `delete_group_plan($1)`, [H])).rows[0].r;
  ok('AC-28: удалить план — план скрыт, поправки и страницы группы на месте, строка не стёрта', del.plan === null
    && (await row(`select count(*)::int c from group_week_overrides where gym_id = $1`, [H])).c === 1 && JSON.stringify(await gwpH()) === gwpBefore
    && (await row(`select count(*)::int c from group_plans where gym_id = $1 and deleted_at is not null`, [H])).c === 1);
  await err('AC-28: удалить ещё раз → no_plan', 'no_plan', call(V.hust, `delete_group_plan($1)`, [H]));
  await err('правка без плана → no_plan', 'no_plan', call(V.hust, `update_group_plan($1, 'Орозо', null, '13:00')`, [H]));
  // AC-21: текущая первая неделя с другой страницей = «Изменить для всех»
  const cr2 = (await create(V.hust, 'До Орозо', await dueIn(30), cur, 200, '09:30')).rows[0].r;
  ok('AC-21: текущая неделя со страницей 200 — страница группы стала 200', (await row(`select page_a from group_week_pages where gym_id = $1 and week_start = $2`, [H, cur])).page_a === 200
    && cr2.state.first === 200 && cr2.plan.remind_at === '09:30');
  ok('AC-32: с датой — текст «до dd.mm — W нед., N стр.»', /^📅 План группы «До Орозо»: до \d\d\.\d\d — \d+ нед\., \d+ стр\. \(стр\. 200 → \d+\)\.$/.test(
    (await row(`select text from notifications where kind = 'hifz_plan_new' order by id desc limit 1`)).text));
  await q(`update group_plans set due_date = bishkek_today() - 1 where gym_id = $1 and deleted_at is null`, [H]);
  const done = (await call(V.h1, `group_plan($1)`, [H])).rows[0].r;
  ok('AC-28: «До» прошла — план завершён, виден', done.plan.status === 'done');
  await err('AC-28: правка завершённого → plan_closed', 'plan_closed', call(V.hust, `update_group_plan($1, 'Орозо', null, '13:00')`, [H]));
  const staffDone = (await call(V.hust, `group_plan($1)`, [H])).rows[0].r;
  ok('AC-28: при завершённом плане устазу снова доступны start_options', Array.isArray(staffDone.start_options));
  const cr3 = (await create(V.hust, 'Новый', null, cur, null)).rows[0].r;
  ok('AC-28: после завершения можно создать новый план', cr3.plan.title === 'Новый' && cr3.plan.status === 'active');
  await q(`update group_plans set deleted_at = now() where id = $1`, [cr3.plan.id]);
  await q(`update group_plans set due_date = bishkek_today() - 91 where gym_id = $1 and title = 'До Орозо' and deleted_at is null`, [H]);
  ok('AC-28: завершённый больше 90 дней назад — не показывается', (await call(V.h1, `group_plan($1)`, [H])).rows[0].r.plan === null);

  // ----- Нагрузка: 40 учеников × 53 недели -----
  const L = (await row(`insert into gyms (name, invite_code) values ('Нагрузка', 'PLN115') returning id`)).id;
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, '2026-01-04', 1, 2)`, [L]);
  await q(`insert into auth.users select ('c0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 40) g`);
  await q(`insert into profiles (id, tg_id, display_name) select ('c0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 50000 + g, 'u' || g from generate_series(1, 40) g`);
  await q(`insert into gym_members (gym_id, user_id, role) select $1, ('c0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'student' from generate_series(1, 40) g`, [L]);
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps)
           select $1, ('c0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, date '2026-01-04' + w * 7, (w * 2) % 604 + 1, (w * 2 + 1) % 604 + 1, 10
           from generate_series(1, 40) g, generate_series(0, 52) w`, [L]);
  await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at)
           select ('c0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, gen_random_uuid(), $1, 'page', date '2026-01-04' + w * 7, p, now()
           from generate_series(1, 40) g, generate_series(0, 52) w, (values ('A'), ('B')) pp(p), generate_series(1, 10) k`, [L]);
  const pL = await plan(L, '2026-01-04', '2027-01-03');
  await q(`analyze`);  // в проде статистику собирает autovacuum; без неё планировщик PGlite выбирает вложенные циклы
  // Первый вызов — с компиляцией плпгскл-функций и планов запросов; в проде они уже прогреты, поэтому меряем второй
  const t0 = Date.now();
  await state(pL, '2027-01-03T17:00:00Z');
  const cold = Date.now() - t0;
  const t1 = Date.now();
  const sL = await state(pL, '2027-01-03T17:00:00Z');
  const ms = Date.now() - t1;
  console.log(`     hifz_plan_state: 40 учеников × 53 недели — первый вызов ${cold} мс, повторный ${ms} мс`);
  ok(`нагрузка: hifz_plan_state < 500 мс (${ms} мс), у всех r = P = 104 (52 недели до «До»)`, ms < 500 && sL.students.length === 40 && sL.students.every((x) => x.r === sL.p) && sL.p === 104);

  // ----- Миграция 28 поверх данных прода -----
  const before28 = (f) => f < '20261219000028';
  const lg11 = await freshDb();
  await applyMigrations(lg11, before28);
  const P = ['po', 'pa'].map((n, i) => `b${String(i).padStart(7, '0')}-0000-4000-8000-000000000028`);
  for (const [i, id] of P.entries()) {
    await lg11.query(`insert into auth.users values ($1)`, [id]);
    await lg11.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, 112800 + i, 'p' + i]);
  }
  const pgx = (await lg11.query(`insert into gyms (name, invite_code) values ('Прод 28', 'PROD28') returning id`)).rows[0].id;
  await lg11.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'student')`, [pgx, ...P]);
  await lg11.query(`insert into group_week_pages (gym_id, week_start, page_a, page_b) values ($1, '2026-03-01', 20, 21)`, [pgx]);
  await lg11.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, '2026-03-01', 20, 21, 30)`, [pgx, P[1]]);
  await lg11.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, gen_random_uuid(), $2, 'page', '2026-03-01', 'A', '2026-03-02T05:00:00Z')`, [P[1], pgx]);
  await lg11.query(`insert into group_chats (gym_id, chat_id, chat_type, title) values ($1, -2801, 'group', 'x')`, [pgx]);
  await lg11.query(`insert into chat_reports (gym_id, kind, ref, payload, expires_at) values ($1, 'daily', '2026-03-02', '{}', now()), ($1, 'lesson', '2026-03-01:A', '{}', now())`, [pgx]);
  const cnt28 = async () => (await lg11.query(`select (select count(*) from readings)::int r, (select count(*) from week_pages)::int w, (select count(*) from group_week_pages)::int g, (select count(*) from chat_reports)::int c`)).rows[0];
  const b28 = await cnt28();
  try { await applyMigrations(lg11, (f) => !before28(f)); ok('миграция 28 применяется поверх данных прода', true); }
  catch (e) { ok('миграция 28 применяется поверх данных прода: ' + e.message, false); }
  ok('миграция 28: readings, week_pages, group_week_pages, chat_reports целы', JSON.stringify(await cnt28()) === JSON.stringify(b28));
  ok('миграция 28: notify_plan = true у всех', (await lg11.query(`select bool_and(notify_plan) v from profiles`)).rows[0].v === true);
  await lg11.close();
  await d11.close();
}

// ===== Этап 12 (student-progress, этап 1b): «Прогресс группы» по неделям и статусы частей =====
console.log('\n===== Этап 12: прогресс группы по неделям, статусы «Вовремя / Позже / Не дошёл» (group-progress-weeks) =====');
{
  // Отдельная БД. Уроки Вс 18:00 / Чт 21:00 (Бишкек = UTC+6). Неделя W = Вс 2026-12-13:
  // часть A — 13.12 12:00Z … Чт 17.12 15:00Z, часть B — … Вс 20.12 12:00Z.
  const d12 = await freshDb();
  await applyMigrations(d12);
  const q = (sql, params = []) => d12.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asU = async (uid, sql, params = []) => {
    const role = uid === null ? 'anon' : 'authenticated';
    await d12.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
    try { return await d12.query(sql, params); } finally { await d12.exec('reset role'); }
  };
  const err = async (label, code, p) => { try { await p; ok(`${label} — ожидалась ошибка ${code}`, false); } catch (e) { ok(`${label} → ${e.message}`, code === 'denied' ? /permission denied/.test(e.message) : e.message === code); } };
  const names = ['own', 'ust', 'aibek', 'bakyt', 'nurlan', 'emir', 'xx', 'tie', 'off', 'edge', 'ret', 'gone', 'late', 'own2', 'ust2', 'z', 'out'];
  const V = Object.fromEntries(names.map((n, i) => [n, `c${String(i).padStart(7, '0')}-0000-4000-8000-000000000012`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [V[n], 12000 + i, n]);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 12', 'GPW121') returning id`)).id;
  const gid2 = (await row(`insert into gyms (name, invite_code) values ('Группа 12б', 'GPW122') returning id`)).id;
  const STU = ['aibek', 'bakyt', 'nurlan', 'emir', 'xx', 'tie', 'off', 'edge', 'ret', 'gone'];
  for (const [n, role, g] of [['own', 'owner', gid], ['ust', 'ustaz', gid], ...STU.map((n) => [n, 'student', gid]),
    ['own2', 'owner', gid2], ['ust2', 'ustaz', gid2], ['z', 'student', gid2]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }
  const W = '2026-12-13';
  // Страницы 517/518 и своя 433 — чтобы искать их в ответе ученику (AC-53)
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 517, 518, false)`, [gid, W]);
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 10, 11, false)`, [gid2, W]);
  for (const n of STU.filter((n) => n !== 'ret')) {
    await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 517, 518, 30)`, [gid, V[n], W]);
  }
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, personal, auto) values ($1, $2, $3, 433, 434, 20, true, false)`, [gid, V.ret, W]);
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 10, 11, 30)`, [gid2, V.z, W]);
  let rid = 0;
  const read = async (n, cnt, at, o = {}) => {
    for (let i = 0; i < cnt; i++) {
      rid++;
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at, undone_at)
               values ($1, $2, $3, 'page', $4, $5, $6, $7, $8)`,
        [V[n], `00000000-0000-4000-9000-${String(1200000 + rid).padStart(12, '0')}`, o.g ?? gid, o.week ?? W, o.part ?? 'A',
         at, o.created ?? at, o.undone ?? null]);
    }
  };
  // Пример AC-48
  await read('aibek', 30, '2026-12-16T05:00:00Z');                                   // Ср 16.12 → Вовремя
  await read('aibek', 30, '2026-12-18T05:00:00Z', { part: 'B' });                    // B — урок ещё не начался
  await read('bakyt', 22, '2026-12-15T05:00:00Z');                                   // к уроку 22
  await read('bakyt', 7, '2026-12-18T04:00:00Z');                                    // Пт 18.12 10:00
  await read('bakyt', 1, '2026-12-18T04:00:00Z', { undone: '2026-12-19T04:00:00Z' }); // отменено в Сб 19.12 10:00
  await read('nurlan', 29, '2026-12-14T05:00:00Z');
  await read('nurlan', 1, '2026-12-17T15:30:00Z');                                   // Чт 21:30 — на уроке
  await read('emir', 23, '2026-12-14T05:00:00Z');
  await read('xx', 29, '2026-12-14T05:00:00Z');
  await read('xx', 1, '2026-12-16T05:00:00Z', { undone: '2026-12-17T10:00:00Z' });   // 30-е до урока, отменено до запроса
  await read('xx', 1, '2026-12-18T03:00:00Z');                                       // новое 30-е — Пт 18.12 09:00
  await read('tie', 28, '2026-12-14T05:00:00Z');
  await read('tie', 1, '2026-12-17T14:00:00Z', { created: '2026-12-17T14:00:02Z' }); // одинаковый read_at — по created_at
  await read('tie', 1, '2026-12-17T14:00:00Z', { created: '2026-12-17T14:00:01Z' });
  await read('off', 30, '2026-12-16T05:00:00Z', { created: '2026-12-18T05:00:00Z' }); // офлайн: нажато до урока, пришло после
  await read('edge', 29, '2026-12-14T05:00:00Z');
  await read('edge', 1, '2026-12-17T15:00:00Z');                                     // ровно в начало урока
  await read('ret', 20, '2026-12-18T05:00:00Z');                                     // своя цель 20, после урока
  await read('gone', 30, '2026-12-14T05:00:00Z');
  await read('z', 30, '2026-12-14T05:00:00Z', { g: gid2 });
  await q(`delete from gym_members where user_id = $1`, [V.gone]);

  const wk = async (iso, week = null, viewer = V.aibek, staff = false, g = gid) =>
    (await row(`select hifz_group_progress_week($1, $2::date, $3::timestamptz, $4, $5) r`, [g, week, iso, viewer, staff])).r;
  const gp = async (iso, week, part, viewer = V.aibek, staff = false) =>
    (await row(`select hifz_group_progress($1, $2::date, $3, $4::timestamptz, $5, $6) r`, [gid, week, part, iso, viewer, staff])).r;
  const reach = async (iso) => (await q(`select * from hifz_part_reach($1, $2::date, $2::date, $3::timestamptz)`, [gid, W, iso])).rows;
  const by = (r, n) => r.students.find((s) => s.name === n);
  const FRI = '2026-12-18T06:00:00Z';   // Пт 12:00 Бишкек
  const SAT = '2026-12-19T06:00:00Z';   // Сб 12:00

  // ----- Безопасность функций -----
  for (const f of ['hifz_part_reach', 'hifz_group_progress_week', 'group_progress_week', 'hifz_group_progress']) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }

  // ----- AC-48: статусы на Пт 18.12 12:00 -----
  const rF = await wk(FRI);
  const A = (n) => by(rF, n).parts.A, B = (n) => by(rF, n).parts.B;
  ok('AC-48: Айбек — on_time, 2026-12-16, 30', A('aibek').status === 'on_time' && A('aibek').reached_on === '2026-12-16' && A('aibek').n === 30);
  ok(`AC-48: Бакыт — late, 2026-12-18, 30 (${JSON.stringify(A('bakyt'))})`, A('bakyt').status === 'late' && A('bakyt').reached_on === '2026-12-18' && A('bakyt').n === 30);
  ok('AC-48: Нурлан (на уроке) — late, 2026-12-17', A('nurlan').status === 'late' && A('nurlan').reached_on === '2026-12-17');
  ok('AC-48: Эмир — missed, reached_on null, 23', A('emir').status === 'missed' && A('emir').reached_on === null && A('emir').n === 23);
  ok(`AC-48: дошёл, отменил до урока, дочитал после — late с датой нового 30-го (${JSON.stringify(A('xx'))})`,
    A('xx').status === 'late' && A('xx').reached_on === '2026-12-18' && A('xx').n === 30);
  ok('часть B (урок ещё не начался) — running у всех, reached_on null',
    rF.students.every((s) => s.parts.B.status === 'running' && s.parts.B.reached_on === null) && B('aibek').n === 30);
  ok('одинаковый read_at — момент тот же, on_time', A('tie').status === 'on_time' && A('tie').n === 30);
  const tieRow = (await reach(FRI)).find((x) => x.user_id === V.tie && x.part === 'A');
  ok('hifz_part_reach: момент — read_at 30-го прочтения', new Date(tieRow.reached_at).toISOString() === '2026-12-17T14:00:00.000Z' && tieRow.n === 30 && tieRow.reps === 30);
  ok('офлайн: нажато до урока, пришло после — on_time по read_at', A('off').status === 'on_time' && A('off').reached_on === '2026-12-16');
  ok('решение 17: 30-е ровно в начало урока — on_time', A('edge').status === 'on_time' && A('edge').reached_on === '2026-12-17');
  ok('своя цель 20 — статус от 20 (late, 20/20)', by(rF, 'ret').reps === 20 && A('ret').status === 'late' && A('ret').n === 20);
  // ----- Отмена после -----
  const rS = await wk(SAT);
  ok(`AC-48: Бакыт отменил в Сб — на Сб 29, missed (${JSON.stringify(by(rS, 'bakyt').parts.A)})`,
    by(rS, 'bakyt').parts.A.n === 29 && by(rS, 'bakyt').parts.A.status === 'missed' && by(rS, 'bakyt').parts.A.reached_on === null);
  ok('снимок: на Пт тот же Бакыт по-прежнему late', (await wk(FRI)).students.find((s) => s.name === 'bakyt').parts.A.status === 'late');
  ok('до урока A (Ср) — running у всех', (await wk('2026-12-16T06:00:00Z')).students.every((s) => s.parts.A.status === 'running' && s.parts.B.status === 'running'));

  // ----- AC-47: в «Итоге части» те же статусы -----
  const pA = await gp(FRI, W, 'A');
  const same = rF.students.every((s) => {
    const l = pA.students.find((x) => x.user_id === s.user_id)?.lesson;
    return l && l.status === s.parts.A.status && l.reached_on === s.parts.A.reached_on && l.read === s.parts.A.n
      && l.reached === (l.status === 'on_time' || l.status === 'late');
  });
  ok('AC-47: статус, дата и итог в «Итоге части» совпадают с видом «Недели»', same && pA.students.length === rF.students.length);
  ok('AC-47: Сб — Бакыт в «Итоге части» тоже missed 29', (await gp(SAT, W, 'A')).students.find((s) => s.name === 'bakyt').lesson.status === 'missed');

  // ----- Ответ: состав, ключи, prev/next -----
  ok('состав: удалённый и ученик другой группы не попадают',
    rF.students.map((s) => s.name).join() === 'aibek,bakyt,edge,emir,nurlan,off,ret,tie,xx');
  ok('свой ряд — me', by(rF, 'aibek').me === true && by(rF, 'bakyt').me === false);
  ok('week_start/week_end/today, части from/to/done', rF.week_start === W && rF.week_end === '2026-12-20' && rF.today === '2026-12-18'
    && rF.parts.A.to === Date.parse('2026-12-17T15:00:00Z') && rF.parts.B.to === Date.parse('2026-12-20T12:00:00Z')
    && rF.parts.A.done === true && rF.parts.B.done === false && rF.group_assigned === true && rF.server_now === Date.parse(FRI));
  ok('текущая неделя: next null, prev — прошлая', rF.next === null && rF.prev === '2026-12-06');
  const TOP = ['group_assigned', 'next', 'parts', 'prev', 'server_now', 'staff', 'students', 'today', 'week_end', 'week_start'];
  const keysOk = (r) => Object.keys(r).sort().join() === TOP.join()
    && r.students.every((s) => Object.keys(s).sort().join() === 'me,name,parts,reps,user_id'
      && Object.keys(s.parts).sort().join() === 'A,B'
      && ['A', 'B'].every((p) => Object.keys(s.parts[p]).sort().join() === 'n,reached_on,status'
        && (s.parts[p].reached_on === null || /^\d{4}-\d{2}-\d{2}$/.test(s.parts[p].reached_on))));
  const noLeak = (r) => {
    const j = JSON.stringify({ ...r, server_now: 0, parts: null });
    return !['page_a', 'page_b', 'personal', 'a_passed', 'b_passed', 'comment', 'tg_id', 'read_at', 'created_at', 'reached_at', '517', '518', '433', '434'].some((x) => j.includes(x))
      && !/T\d\d:\d\d/.test(j);
  };
  ok('AC-53: ученику — точный набор ключей', keysOk(rF) && rF.staff === false);
  ok('AC-53: ученику — нет страниц, сдачи, tg, времени прочтений', noLeak(rF));
  const rFu = await wk(FRI, null, V.ust, true);
  ok('AC-53: устазу — тот же набор, отличается только staff', keysOk(rFu) && rFu.staff === true
    && JSON.stringify(rFu.students.map((s) => ({ ...s, me: false }))) === JSON.stringify(rF.students.map((s) => ({ ...s, me: false }))));

  // ----- AC-51: глубина -----
  const r56 = await wk(FRI, '2026-10-18');
  ok('AC-51: 8 недель назад — ok, prev null, next есть', r56.prev === null && r56.next === '2026-10-25' && r56.group_assigned === false && r56.students.length === 0);
  await err('AC-51: 9 недель назад → out_of_range', 'out_of_range', wk(FRI, '2026-10-11'));
  await err('AC-51: будущая неделя → out_of_range', 'out_of_range', wk(FRI, '2026-12-20'));
  await err('не воскресенье → bad_week', 'bad_week', wk(FRI, '2026-12-14'));

  // ----- AC-52: неделя по умолчанию и progress_views -----
  const pv = async () => (await row(`select count(*)::int c from progress_views where user_id = $1`, [V.emir])).c;
  const pv0 = await pv();
  ok('AC-52: Вс 20.12 17:00 (до урока) → 13.12', (await wk('2026-12-20T11:00:00Z', null, V.emir)).week_start === W);
  ok('AC-52: Вс 20.12 18:30 (после урока) → 13.12, обе части сданы', ((r) => r.week_start === W && r.parts.B.done === true && r.next === '2026-12-20')(await wk('2026-12-20T12:30:00Z', null, V.emir)));
  ok('просмотр по умолчанию — одна строка progress_views за день', await pv() === pv0 + 1);
  // late вступил после этих просмотров: в прошлую неделю не попадает, в текущую — да (GP-15)
  await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'student')`, [gid, V.late]);
  const rMon = await wk('2026-12-21T05:00:00Z', null, V.emir);
  ok('AC-52: Пн 21.12 → 20.12', rMon.week_start === '2026-12-20' && rMon.prev === W && rMon.next === null);
  ok('GP-15: вступивший позже — в текущей неделе есть', rMon.students.some((s) => s.name === 'late'));
  const rPast = await wk('2026-12-21T05:00:00Z', W, V.emir);
  ok('GP-15: …а в прошлой нет; статусы прошлой недели — финальные', !rPast.students.some((s) => s.name === 'late')
    && rPast.students.find((s) => s.name === 'bakyt').parts.A.status === 'missed' && rPast.students.find((s) => s.name === 'aibek').parts.B.status === 'on_time');
  ok('явная неделя не пишет progress_views', await pv() === pv0 + 2 && (await wk('2026-12-21T05:00:00Z', W, V.emir), await pv()) === pv0 + 2);

  // ----- Права group_progress_week -----
  const pub = (who, g = gid, week = null) => asU(who, `select group_progress_week($1, $2::date) r`, [g, week]);
  const wpCount = async () => (await row(`select count(*)::int c from week_pages`)).c;
  const pvAll = async () => (await row(`select count(*)::int c from progress_views`)).c;
  const wp0 = await wpCount(), pva0 = await pvAll();
  await err('ученик группы 2 → forbidden', 'forbidden', pub(V.z));
  await err('устаз группы 2 → forbidden', 'forbidden', pub(V.ust2));
  await err('владелец группы 2 → forbidden', 'forbidden', pub(V.own2));
  await err('посторонний → forbidden', 'forbidden', pub(V.out));
  await err('удалённый из группы → forbidden', 'forbidden', pub(V.gone));
  await err('посторонний с явной неделей → forbidden', 'forbidden', pub(V.out, gid, W));
  await err('группа null → forbidden', 'forbidden', pub(V.aibek, null));
  await err('несуществующая группа → forbidden', 'forbidden', pub(V.aibek, '00000000-0000-4000-8000-000000000000'));
  await err('без sub → not_authenticated', 'not_authenticated', pub(''));
  await err('аноним → отказ прав', 'denied', pub(null));
  ok('после отказов week_pages и progress_views не изменились', await wpCount() === wp0 && await pvAll() === pva0);
  const pS = (await pub(V.aibek)).rows[0].r, pU = (await pub(V.ust)).rows[0].r, pO = (await pub(V.own)).rows[0].r;
  ok('ученик своей группы — ok, ключи как у ученика', keysOk(pS) && pS.staff === false && noLeak(pS));
  ok('устаз и владелец своей группы — ok, staff', keysOk(pU) && pU.staff === true && keysOk(pO) && pO.staff === true);
  ok('устаз группы 2 видит свою группу', (await pub(V.ust2, gid2)).rows[0].r.staff === true);
  for (const [label, sql] of [['hifz_part_reach', `select * from hifz_part_reach('${gid}', '${W}', '${W}', now())`],
    ['hifz_group_progress_week', `select hifz_group_progress_week('${gid}', null, now(), null, true)`],
    ['hifz_part_status', `select hifz_part_status(now(), now(), now())`]]) {
    await err(`${label}: ученик → отказ прав`, 'denied', asU(V.aibek, sql));
    await err(`${label}: устаз → отказ прав`, 'denied', asU(V.ust, sql));
    await err(`${label}: посторонний → отказ прав`, 'denied', asU(V.out, sql));
    await err(`${label}: аноним → отказ прав`, 'denied', asU(null, sql));
  }

  // ----- Нагрузка: 40 учеников × 9 недель × 2 части × 35 прочтений -----
  const L = (await row(`insert into gyms (name, invite_code) values ('Нагрузка 12', 'GPW12L') returning id`)).id;
  await q(`insert into auth.users select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 40) g`);
  await q(`insert into profiles (id, tg_id, display_name) select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 1250000 + g, 'n' || g from generate_series(1, 40) g`);
  await q(`insert into gym_members (gym_id, user_id, role) select $1, ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'student' from generate_series(1, 40) g`, [L]);
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) select $1, date '2026-10-18' + w * 7, w * 2 + 1, w * 2 + 2, false from generate_series(0, 8) w`, [L]);
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps)
           select $1, ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, date '2026-10-18' + w * 7, w * 2 + 1, w * 2 + 2, 30
           from generate_series(1, 40) g, generate_series(0, 8) w`, [L]);
  // created_at = read_at: снимок на FRI не должен зависеть от того, когда запущены тесты
  await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at)
           select g.uid, gen_random_uuid(), $1, 'page', g.ws, g.p, g.t, g.t
           from (select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid uid, date '2026-10-18' + w * 7 ws, p,
                        timestamptz '2026-10-19T05:00:00Z' + (w * 7 + case p when 'B' then 4 else 0 end) * interval '1 day' + k * interval '1 minute' t
           from generate_series(1, 40) g, generate_series(0, 8) w, (values ('A'), ('B')) pp(p), generate_series(1, 35) k) g`, [L]);
  await q(`analyze`);
  const timeIt = async (fn) => { await fn(); const t = Date.now(); const r = await fn(); return [Date.now() - t, r]; };
  const [msW, rLW] = await timeIt(() => wk(FRI, '2026-12-06', null, true, L));
  const [msP, rLP] = await timeIt(() => row(`select hifz_group_progress($1, '2026-12-06', 'A', $2::timestamptz, null, true) r`, [L, FRI]).then((x) => x.r));
  console.log(`     нагрузка: hifz_group_progress_week ${msW} мс, hifz_group_progress (прошлая часть) ${msP} мс; прочтений ${(await row(`select count(*)::int c from readings where gym_id = $1`, [L])).c}`);
  ok(`нагрузка: неделя < 300 мс (${msW} мс), 40 учеников, у всех A и B on_time`, msW < 300 && rLW.students.length === 40
    && rLW.students.every((s) => s.parts.A.status === 'on_time' && s.parts.B.status === 'on_time' && s.parts.A.n === 35));
  ok(`нагрузка: часть < 300 мс (${msP} мс)`, msP < 300 && rLP.students.length === 40 && rLP.students.every((s) => s.lesson.status === 'on_time'));

  // ----- Миграция 29 поверх данных прода -----
  const before29 = (f) => f < '20261220000029';
  const lg12 = await freshDb();
  await applyMigrations(lg12, before29);
  const pid = 'e0000000-0000-4000-8000-000000000029';
  await lg12.query(`insert into auth.users values ($1)`, [pid]);
  await lg12.query(`insert into profiles (id, tg_id, display_name) values ($1, 12900, 'p')`, [pid]);
  const pgx = (await lg12.query(`insert into gyms (name, invite_code) values ('Прод 29', 'PROD29') returning id`)).rows[0].id;
  await lg12.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'student')`, [pgx, pid]);
  await lg12.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, '2026-03-01', 20, 21, 30)`, [pgx, pid]);
  await lg12.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, gen_random_uuid(), $2, 'page', '2026-03-01', 'A', '2026-03-02T05:00:00Z')`, [pid, pgx]);
  const cnt29 = async () => (await lg12.query(`select (select count(*) from readings)::int r, (select count(*) from week_pages)::int w, (select count(*) from progress_views)::int v`)).rows[0];
  const b29 = await cnt29();
  try { await applyMigrations(lg12, (f) => !before29(f)); ok('миграция 29 применяется поверх данных прода', true); }
  catch (e) { ok('миграция 29 применяется поверх данных прода: ' + e.message, false); }
  ok('миграция 29: readings, week_pages, progress_views целы', JSON.stringify(await cnt29()) === JSON.stringify(b29));
  await lg12.close();
  await d12.close();
}

// ===== Этап 13 (progress-catchup): дочитывание прошлых недель =====
console.log('\n===== Этап 13: дочитывание прошлых недель, статусы частей, похвала в отчёте 23:59 (progress-catchup) =====');
{
  // Часть 1 — от настоящего «сейчас»: sync_reps берёт now(). Прошлые недели — cur − 7, cur − 14 …; прочтения «до урока»
  // вставляются напрямую с on_time = true за час до конца части (как они пришли бы вовремя).
  const d13 = await freshDb();
  await applyMigrations(d13);
  const q = (sql, params = []) => d13.query(sql, params);
  const row = async (sql, params = []) => (await q(sql, params)).rows[0];
  const asU = async (uid, sql, params = []) => {
    const role = uid === null ? 'anon' : 'authenticated';
    await d13.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
    try { return await d13.query(sql, params); } finally { await d13.exec('reset role'); }
  };
  const err = async (label, code, p) => { try { await p; ok(`${label} — ожидалась ошибка ${code}`, false); } catch (e) { ok(`${label} → ${e.message}`, code === 'denied' ? /permission denied/.test(e.message) : e.message === code); } };
  const names = ['own', 'ust', 'st', 'sp', 'peer', 'two', 'late', 'gone', 'own2', 'z', 'out'];
  const V = Object.fromEntries(names.map((n, i) => [n, `f${String(i).padStart(7, '0')}-0000-4000-8000-000000000013`]));
  for (const [i, n] of names.entries()) {
    await q(`insert into auth.users values ($1)`, [V[n]]);
    await q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [V[n], 13000 + i, n]);
  }
  const gid = (await row(`insert into gyms (name, invite_code) values ('Медресе 13', 'PCU131') returning id`)).id;
  const gid2 = (await row(`insert into gyms (name, invite_code) values ('Группа 13б', 'PCU132') returning id`)).id;
  for (const [n, role, g] of [['own', 'owner', gid], ['ust', 'ustaz', gid], ['st', 'student', gid], ['sp', 'student', gid],
    ['peer', 'student', gid], ['two', 'student', gid], ['gone', 'student', gid], ['own2', 'owner', gid2], ['z', 'student', gid2]]) {
    await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, V[n], role]);
  }
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const cur = (await row(`select hifz_week_at($1, now())::text w`, [gid])).w;
  const P1 = addDays(cur, -7), P2 = addDays(cur, -14), P3 = addDays(cur, -21), P4 = addDays(cur, -28), OLD = addDays(cur, -140);
  const today = (await row(`select bishkek_today()::text d`)).d;
  // Страницы группы: P1 — 66/67, текущая — 68/69 (у вступившего позже ensure_week создал бы строку P1 от них)
  await q(`insert into group_week_pages (gym_id, week_start, page_a, page_b, auto) values ($1, $2, 66, 67, false), ($1, $3, 68, 69, false)`, [gid, P1, cur]);
  const wpRow = (n, w, a, b, extra = '') => q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps${extra ? ', ' + extra.split('=')[0] : ''})
    values ($1, $2, $3, $4, $5, 30${extra ? ', ' + extra.split('=')[1] : ''})`, [gid, V[n], w, a, b]);
  for (const n of ['st', 'peer', 'two', 'gone']) { await wpRow(n, P2, 64, 65); await wpRow(n, P1, 66, 67); await wpRow(n, cur, 68, 69); }
  await wpRow('st', OLD, 10, 11);
  await wpRow('st', P4, 200, 201, 'imported=true');
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, personal, auto) values ($1, $2, $3, 50, 51, 30, true, false), ($1, $2, $4, 68, 69, 30, false, true)`, [gid, V.sp, P1, cur]);
  await q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, 10, 11, 30)`, [gid2, V.z, cur]);
  let rid = 0;
  // Прочтения вовремя: напрямую, за час до конца части, on_time = true
  const onTime = async (n, w, part, cnt) => {
    for (let i = 0; i < cnt; i++) {
      rid++;
      await q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at, on_time)
               select $1, $2, $3, 'page', $4, $5, t, t, true from (select hifz_part_end($3, $4::date, $5) - interval '1 hour' + $6 * interval '1 second' t) x`,
        [V[n], `00000000-0000-4000-9000-${String(1300000 + rid).padStart(12, '0')}`, gid, w, part, i]);
    }
  };
  let opn = 0;
  const uuid = () => { opn++; return `00000000-0000-4000-a000-${String(1300000 + opn).padStart(12, '0')}`; };
  const t0 = Date.now() - 120_000;  // нажатия «сейчас» — с шагом 1 с, все в окне invalid_time
  let tick = 0;
  const at = () => t0 + (tick++) * 1000;
  const add = (week, part, a = at()) => ({ id: uuid(), op: 'add', kind: 'page', week, part, at: a });
  const undo = (week, part) => ({ id: uuid(), op: 'undo', kind: 'page', week, part, at: Date.now() });
  const sync = async (who, ops) => (await asU(V[who], `select sync_reps($1::jsonb) r`, [JSON.stringify(ops)])).rows[0].r;
  const sts = (r) => r.results.map((x) => x.status);
  const weekAt = async (who, w) => (await asU(V[who], `select student_week_at($1::date) r`, [w])).rows[0].r;
  const cnt = async (n, w, part) => (await row(`select count(*)::int c from readings where user_id = $1 and week_start = $2 and part = $3 and undone_at is null`, [V[n], w, part])).c;
  const wpCount = async () => (await row(`select count(*)::int c from week_pages`)).c;

  // ----- Безопасность новых функций -----
  for (const f of ['sync_reps', 'student_reading_weeks', 'student_week_at', 'student_stats', 'hifz_student_progress',
    'hifz_user_part_reach', 'hifz_chat_caught_up', 'hifz_chat_reports']) {
    const sd = await row(`select prosecdef, proconfig from pg_proc where proname = $1`, [f]);
    ok(`${f} — security definer с search_path`, sd?.prosecdef === true && String(sd.proconfig).includes('search_path=public'));
  }
  ok('индекс readings_gym_created_idx есть', (await row(`select to_regclass('public.readings_gym_created_idx') is not null x`)).x === true);

  // ----- AC-10: +1 в прошлую неделю, 30-е — «Позже · сегодня», 31-е статус не меняет -----
  let r = await sync('st', Array.from({ length: 29 }, () => add(P2, 'A')));
  ok(`AC-10: 29 нажатий в прошлую неделю — ok (${[...new Set(sts(r))]})`, sts(r).every((x) => x === 'ok') && await cnt('st', P2, 'A') === 29);
  const rd1 = await row(`select week_start::text w, on_time, read_at from readings where user_id = $1 and week_start = $2 order by read_at limit 1`, [V.st, P2]);
  ok('AC-10: прочтение — в ту неделю, on_time = false, read_at = время нажатия', rd1.w === P2 && rd1.on_time === false
    && new Date(rd1.read_at).getTime() === t0);
  let wa = await weekAt('st', P2);
  ok(`AC-10: до 30-го — missed, 29/30 (${JSON.stringify(wa.parts.A)})`, wa.parts.A.status === 'missed' && wa.parts.A.count === 29 && wa.parts.A.reached_on === null);
  r = await sync('st', [add(P2, 'A')]);
  wa = await weekAt('st', P2);
  ok(`AC-10: 30-е → late, reached_on = сегодня (${JSON.stringify(wa.parts.A)})`, sts(r)[0] === 'ok' && wa.parts.A.status === 'late'
    && wa.parts.A.reached_on === today && wa.parts.A.count === 30 && wa.parts.A.on_time === 0);
  const reachRow = (await q(`select * from hifz_user_part_reach($1, $2, $3::date, $3::date, now()) where part = 'A'`, [gid, V.st, P2])).rows[0];
  ok('AC-10: hifz_user_part_reach даёт момент 30-го прочтения', reachRow.n === 30 && reachRow.reps === 30 && reachRow.reached_at !== null);
  r = await sync('st', [add(P2, 'A')]);
  wa = await weekAt('st', P2);
  ok('AC-10: 31-е — число растёт, статус и дата прежние', sts(r)[0] === 'ok' && wa.parts.A.count === 31 && wa.parts.A.status === 'late' && wa.parts.A.reached_on === today);
  const lastAt = t0 + (tick - 1) * 1000;
  r = await sync('st', [add(P2, 'A', lastAt + 100), add(P2, 'A', Date.now() - 15 * 86400000)]);
  ok(`AC-10: в прошлой неделе работают too_fast и invalid_time (${sts(r)})`, JSON.stringify(sts(r)) === '["too_fast","invalid_time"]');

  // ----- AC-11: отмена в прошлой неделе — только прочтений после урока -----
  await onTime('st', P1, 'A', 30);
  r = await sync('st', [add(P1, 'A'), add(P1, 'A')]);
  ok('AC-11: 30 вовремя + 2 после урока', sts(r).every((x) => x === 'ok') && await cnt('st', P1, 'A') === 32);
  r = await sync('st', [undo(P1, 'A'), undo(P1, 'A'), undo(P1, 'A')]);
  ok(`AC-11: две отмены ok, третья — forbidden_past_week (${sts(r)})`, JSON.stringify(sts(r)) === '["ok","ok","forbidden_past_week"]' && await cnt('st', P1, 'A') === 30);
  ok('AC-11: прочтения вовремя не тронуты — по-прежнему on_time', (await weekAt('st', P1)).parts.A.status === 'on_time');
  await onTime('st', P1, 'B', 22);
  r = await sync('st', Array.from({ length: 8 }, () => add(P1, 'B')));
  wa = await weekAt('st', P1);
  ok(`AC-11: 22 вовремя + 8 после → late · сегодня (${JSON.stringify(wa.parts.B)})`, wa.parts.B.status === 'late' && wa.parts.B.reached_on === today && wa.parts.B.count === 30);
  r = await sync('st', [undo(P1, 'B')]);
  wa = await weekAt('st', P1);
  ok(`AC-11: одна отмена → 29/30, missed (${JSON.stringify(wa.parts.B)})`, sts(r)[0] === 'ok' && wa.parts.B.count === 29 && wa.parts.B.status === 'missed' && wa.parts.B.reached_on === null);
  r = await sync('st', [undo(P3, 'A')]);
  ok('AC-11: отмена в неделе без прочтений → forbidden_past_week', sts(r)[0] === 'forbidden_past_week');
  r = await sync('st', [add(cur, 'A', Date.now() - 1000), undo(cur, 'A'), undo(cur, 'A')]);
  ok(`AC-11: отмена в текущей неделе — как раньше: ok, затем empty (${sts(r)})`, JSON.stringify(sts(r)) === '["ok","ok","empty"]');
  r = await sync('st', [undo(addDays(cur, 7), 'A')]);
  ok('отмена в будущей неделе → invalid_week', sts(r)[0] === 'invalid_week');

  // ----- AC-12: какие недели можно дочитывать -----
  const wp0 = await wpCount();
  r = await sync('st', [add(OLD, 'A')]);
  ok(`AC-12: неделя 140 дней назад со строкой → ok (${sts(r)})`, sts(r)[0] === 'ok' && await cnt('st', OLD, 'A') === 1);
  r = await sync('st', [add(addDays(cur, 7), 'A'), add(addDays(cur, -6), 'A'), add(P3, 'A'), add(P4, 'A')]);
  ok(`AC-12: будущая → invalid_week, не воскресенье → invalid_week, без строки → no_page, импортированная → no_page (${sts(r)})`,
    JSON.stringify(sts(r)) === '["invalid_week","invalid_week","no_page","no_page"]');
  ok('AC-12: строки недель не созданы', await wpCount() === wp0);
  const curStart = Number((await row(`select (extract(epoch from hifz_part_start($1, $2::date, 'A')) * 1000)::bigint v`, [gid, cur])).v);
  r = await sync('st', [add(cur, 'B', curStart - 2 * 60000), add(cur, 'B', curStart - 6 * 60000)]);
  ok(`AC-26: допуск ±5 мин у начала недели: −2 мин → ok, −6 мин → invalid_week (${sts(r)})`, JSON.stringify(sts(r)) === '["ok","invalid_week"]');
  await q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'student')`, [gid, V.late]);
  await asU(V.late, `select student_week()`);
  const wpL = await wpCount();
  r = await sync('late', [add(P1, 'A')]);
  ok('AC-12: вступивший в текущую неделю пишет в прошлую → no_page, строки нет', sts(r)[0] === 'no_page' && await wpCount() === wpL
    && (await row(`select count(*)::int c from week_pages where user_id = $1 and week_start = $2`, [V.late, P1])).c === 0);
  const gpwP1 = (await asU(V.ust, `select group_progress_week($1, $2::date) r`, [gid, P1])).rows[0].r;
  ok('AC-12, GP-15: «Прогресс группы» прошлой недели вступившего позже не показывает', !gpwP1.students.some((x) => x.name === 'late'));
  const rw = (await asU(V.late, `select student_reading_weeks() r`)).rows[0].r;
  ok('AC-8: у вступившего позже прошлых недель нет', rw.current === cur && rw.weeks.length === 0);
  await err('AC-12: student_week_at вступившего позже за прошлую неделю → no_page', 'no_page', weekAt('late', P1));

  // ----- AC-8: список недель ученика -----
  const rwS = (await asU(V.st, `select student_reading_weeks() r`)).rows[0].r;
  ok(`AC-8: недели ученика — прошлые со строкой, новые сверху, без импортированной (${rwS.weeks.map((w) => w.week_start)})`,
    rwS.current === cur && JSON.stringify(rwS.weeks.map((w) => w.week_start)) === JSON.stringify([P1, P2, OLD])
    && rwS.weeks[0].page_a === 66 && rwS.weeks[0].reps === 30
    // Миграция 031 (строка «⏱ Долг» на «Чтении»): у каждой недели ещё число прочтений частей
    && Object.keys(rwS.weeks[0]).sort().join() === 'count_a,count_b,page_a,page_b,reps,week_start');
  ok(`031: count_a / count_b — неотменённые прочтения частей (${JSON.stringify(rwS.weeks.map((w) => [w.count_a, w.count_b]))})`,
    JSON.stringify(rwS.weeks.map((w) => [w.count_a, w.count_b])) === JSON.stringify([[30, 29], [31, 0], [1, 0]]));
  await err('student_week_at: текущая неделя → invalid_week', 'invalid_week', weekAt('st', cur));
  await err('student_week_at: будущая → invalid_week', 'invalid_week', weekAt('st', addDays(cur, 7)));
  await err('student_week_at: не воскресенье → bad_week', 'bad_week', weekAt('st', addDays(cur, -6)));
  await err('student_week_at: импортированная → no_page', 'no_page', weekAt('st', P4));
  await err('student_week_at: без строки → no_page', 'no_page', weekAt('st', P3));
  const wP1 = await weekAt('st', P1);
  ok('AC-9: форма StudentWeek + past, страница и цель той недели', wP1.past === true && wP1.week_start === P1 && wP1.page_a === 66 && wP1.page_b === 67
    && wP1.reps === 30 && wP1.assigned === true && wP1.days.length === 8 && wP1.lesson_sun === '18:00' && wP1.lesson_thu === '21:00'
    && wP1.parts.A.today === 0 && wP1.parts.A.before_today === wP1.parts.A.count
    && wP1.parts.A.to === Number((await row(`select (extract(epoch from hifz_part_end($1, $2::date, 'A')) * 1000)::bigint v`, [gid, P1])).v));

  // ----- AC-13: своя страница -----
  const wSp = await weekAt('sp', P1);
  ok('AC-13: своя страница 50 при групповой 66', wSp.page_a === 50 && wSp.personal === true);
  const plan = (await row(`insert into group_plans (gym_id, title, start_week) values ($1, 'План 13', $2) returning id`, [gid, P1])).id;
  const planR = async (n) => (await row(`select hifz_plan_state(p, now(), null) r from group_plans p where id = $1`, [plan])).r.students.find((x) => x.name === n);
  r = await sync('sp', Array.from({ length: 30 }, () => add(P1, 'A')));
  ok('AC-13: дочитывание своей страницы — в его часть той недели', sts(r).every((x) => x === 'ok') && await cnt('sp', P1, 'A') === 30);
  ok('AC-13: в плане страница группы 66 своей не засчитана', (await planR('sp')).r === 0);

  // ----- AC-19: план — дочитанная страница засчитывается в r, s не меняется -----
  await onTime('peer', P1, 'A', 25);
  const pr0 = await planR('peer');
  r = await sync('peer', Array.from({ length: 5 }, () => add(P1, 'A')));
  const pr1 = await planR('peer');
  ok(`AC-19: дочитал стр. 66 с 25 до 30 → r +1, s прежний (${pr0.r}→${pr1.r}, s ${pr0.s}→${pr1.s})`, pr1.r === pr0.r + 1 && pr1.s === pr0.s);

  // ----- AC-16: «Прогресс группы» -----
  const gpw = (await asU(V.ust, `select group_progress_week($1, $2::date) r`, [gid, P1])).rows[0].r;
  const pe = gpw.students.find((x) => x.name === 'peer');
  ok(`AC-16: в «Неделях» дочитанная часть — late · сегодня (${JSON.stringify(pe.parts.A)})`, pe.parts.A.status === 'late' && pe.parts.A.reached_on === today && pe.parts.A.n === 30);
  const gpa = (await asU(V.ust, `select group_progress($1, $2::date, 'A') r`, [gid, P1])).rows[0].r;
  const peA = gpa.students.find((x) => x.name === 'peer');
  const dayReads = peA.days.reduce((s, d) => s + d.read, 0);
  ok(`AC-16: в днях части дочитывания нет (${dayReads}), в итоге части — есть (${peA.lesson.read}, ${peA.lesson.status})`,
    dayReads === 25 && peA.lesson.read === 30 && peA.lesson.status === 'late' && peA.lesson.reached_on === today);

  // ----- AC-17 / AC-18: статусы частей в «Неделе» и «Заданиях» -----
  const ss = (await asU(V.st, `select student_stats() r`)).rows[0].r;
  const pw = (w) => ss.past_weeks.find((x) => x.week_start === w);
  ok(`AC-17: P1 — A on_time, B missed (${JSON.stringify(pw(P1))})`, pw(P1).a_status === 'on_time' && pw(P1).b_status === 'missed'
    && pw(P1).a_reached_on !== null && pw(P1).b_reached_on === null && pw(P1).imported === false);
  ok('AC-17: P2 — A late · сегодня, B missed', pw(P2).a_status === 'late' && pw(P2).a_reached_on === today && pw(P2).b_status === 'missed');
  ok('AC-17: импортированная неделя — imported, статусов нет', pw(P4).imported === true && pw(P4).a_status === null && pw(P4).b_status === null);
  ok('AC-17: прежние ключи на месте (on_time, a, b, a_passed)', 'on_time' in pw(P1) && pw(P1).a === 30 && 'a_passed' in pw(P1));
  const ssU = (await asU(V.ust, `select student_stats($1) r`, [V.st])).rows[0].r;
  ok('AC-17: устаз видит те же статусы ученика', JSON.stringify(ssU.past_weeks) === JSON.stringify(ss.past_weeks));
  await err('student_stats: одногруппник → forbidden', 'forbidden', asU(V.peer, `select student_stats($1)`, [V.st]));
  const spr = (await asU(V.st, `select student_progress($1, $2::date, $3::date) r`, [V.st, addDays(P2, 0), today])).rows[0].r;
  const tp = (w, p) => spr.tasks.parts.find((x) => x.week === w && x.part === p);
  ok(`AC-18: «Задания» — P2 A late · сегодня, on_time false (${JSON.stringify(tp(P2, 'A'))})`, tp(P2, 'A').status === 'late' && tp(P2, 'A').reached_on === today && tp(P2, 'A').on_time === false);
  ok('AC-18: P1 A on_time, P1 B missed', tp(P1, 'A').status === 'on_time' && tp(P1, 'B').status === 'missed' && tp(P1, 'B').reached_on === null);
  ok('AC-18: «Части вовремя» не считают дочитанное', spr.parts_on_time === spr.tasks.parts.filter((x) => x.on_time).length
    && spr.tasks.parts.filter((x) => x.status === 'late').every((x) => x.on_time === false));
  const sprPeer = (await asU(V.peer, `select student_progress($1, $2::date, $3::date) r`, [V.st, P2, today])).rows[0].r;
  ok('AC-15: одногруппнику «Задания» (и статусы со страницами) не отдаются', !('tasks' in sprPeer));

  // ----- AC-20: сдача не меняется, окно не продлевается -----
  const vp = await row(`select a_passed, b_passed from week_pages where user_id = $1 and week_start = $2`, [V.peer, P1]);
  ok('AC-20: дочитывание не ставит «Сдал / Не сдал»', vp.a_passed === null && vp.b_passed === null);
  await err('AC-20: сдача части P2 → verdict_closed', 'verdict_closed', asU(V.ust, `select set_part_verdict($1, $2, $3::date, 'A', true, null)`, [gid, V.st, P2]));

  // ----- AC-14 (сервер): пакет из двух недель -----
  r = await sync('two', [add(P2, 'A'), add(P2, 'A'), add(P2, 'A'), add(P1, 'B'), add(P1, 'B')]);
  ok('AC-14: пакет 13.12 A ×3 и 20.12 B ×2 — все ok, каждая в своей неделе', sts(r).every((x) => x === 'ok')
    && await cnt('two', P2, 'A') === 3 && await cnt('two', P1, 'B') === 2 && await cnt('two', P2, 'B') === 0 && await cnt('two', P1, 'A') === 0);

  // ----- AC-15: права -----
  const before = (await row(`select count(*)::int c from readings`)).c;
  for (const who of ['ust', 'own', 'out', 'gone']) {
    if (who === 'gone') await q(`delete from gym_members where user_id = $1`, [V.gone]);
    await err(`AC-15: sync_reps (прошлая неделя) от ${who} → forbidden`, 'forbidden', asU(V[who], `select sync_reps($1::jsonb)`, [JSON.stringify([add(P1, 'A')])]));
    await err(`AC-15: student_week_at от ${who} → forbidden`, 'forbidden', weekAt(who, P1));
    await err(`AC-15: student_reading_weeks от ${who} → forbidden`, 'forbidden', asU(V[who], `select student_reading_weeks()`));
  }
  r = await sync('z', [add(P1, 'A')]);
  ok('AC-15: ученик другой группы пишет только в свою группу — там недели нет → no_page, в группе 1 ничего', sts(r)[0] === 'no_page'
    && (await row(`select count(*)::int c from readings where gym_id = $1 and user_id = $2`, [gid, V.z])).c === 0);
  ok('AC-15: после отказов прочтений не прибавилось', (await row(`select count(*)::int c from readings`)).c === before);
  await err('AC-15: sync_reps от анонима → отказ прав', 'denied', asU(null, `select sync_reps($1::jsonb)`, [JSON.stringify([add(P1, 'A')])]));
  await err('AC-15: student_week_at от анонима → отказ прав', 'denied', asU(null, `select student_week_at($1::date)`, [P1]));
  await err('AC-15: student_reading_weeks от анонима → отказ прав', 'denied', asU(null, `select student_reading_weeks()`));
  await err('student_week_at без sub → not_authenticated', 'not_authenticated', asU('', `select student_week_at($1::date)`, [P1]));
  for (const [label, sql] of [['hifz_user_part_reach', `select * from hifz_user_part_reach('${gid}', '${V.st}', '${P1}', '${P1}', now())`],
    ['hifz_chat_caught_up', `select * from hifz_chat_caught_up('${gid}', now() - interval '1 day', now())`]]) {
    await err(`${label}: ученик → отказ прав`, 'denied', asU(V.st, sql));
    await err(`${label}: устаз → отказ прав`, 'denied', asU(V.ust, sql));
    await err(`${label}: аноним → отказ прав`, 'denied', asU(null, sql));
  }
  await err('readings: прямой insert в прошлую неделю запрещён', 'denied', asU(V.st, `insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values (auth.uid(), gen_random_uuid(), $1, 'page', $2, 'A', now())`, [gid, P1]));
  const wpIns = await asU(V.st, `insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, auth.uid(), $2, 1, 2, 30)`, [gid, P3]).catch((e) => e);
  ok('week_pages: прямой insert запрещён', wpIns instanceof Error);
  await d13.close();

  // Часть 2 — отчёт 23:59 на фиксированных датах: недели 06.12, 13.12, 20.12.2026 (уроки Вс 18:00, Чт 21:00).
  const dr = await freshDb();
  await applyMigrations(dr);
  const Q = (sql, params = []) => dr.query(sql, params);
  const R = async (sql, params = []) => (await Q(sql, params)).rows[0];
  const rn = ['own', 'ust', 'aibek', 'bakyt', 'emir', 'dana', 'nurlan', 'sanzhar', 'saule', 'timur', 'erlan', 'gone', 'own2', 'z2', 'z3', 'own3', 'z4', 'own4'];
  const X = Object.fromEntries(rn.map((n, i) => [n, `f${String(i).padStart(7, '0')}-0000-4000-8000-000000000213`]));
  for (const [i, n] of rn.entries()) {
    await Q(`insert into auth.users values ($1)`, [X[n]]);
    await Q(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [X[n], 13200 + i, n]);
  }
  const G = (await R(`insert into gyms (name, invite_code) values ('Отчёт 13', 'PCR131') returning id`)).id;
  const G2 = (await R(`insert into gyms (name, invite_code) values ('Отчёт 13б', 'PCR132') returning id`)).id;
  const G3 = (await R(`insert into gyms (name, invite_code) values ('Отчёт 13в', 'PCR133') returning id`)).id;
  const G4 = (await R(`insert into gyms (name, invite_code) values ('Отчёт 13г', 'PCR134') returning id`)).id;
  const STU = ['aibek', 'bakyt', 'emir', 'dana', 'nurlan', 'sanzhar', 'saule', 'timur', 'erlan', 'gone'];
  for (const [n, role, g] of [['own', 'owner', G], ['ust', 'ustaz', G], ...STU.map((n) => [n, 'student', G]),
    ['own2', 'owner', G2], ['z2', 'student', G2], ['z3', 'student', G2], ['own3', 'owner', G3], ['z4', 'student', G3], ['own4', 'owner', G4]]) {
    await Q(`insert into gym_members (gym_id, user_id, role) values ($1, $2, $3)`, [g, X[n], role]);
  }
  let ci = 0;
  const linkChat = async (g) => { ci++; await Q(`insert into group_chats (gym_id, chat_id, chat_type, title) values ($1, $2, 'supergroup', 'Чат')`, [g, -1001300000000 - ci]); };
  for (const g of [G, G3, G4]) await linkChat(g);  // группа 2 привяжет чат после субботы: у неё нет прошлых отчётов
  const WEEKS = { '2026-12-06': [62, 63], '2026-12-13': [64, 65], '2026-12-20': [66, 67] };
  for (const [n, g] of [...[...STU, 'ust'].map((n) => [n, G]), ['z2', G2], ['z3', G2], ['z4', G3], ['own4', G4]]) {
    for (const [w, [a, b]] of Object.entries(WEEKS)) {
      await Q(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, $3, $4, $5, 30)`, [g, X[n], w, a, b]);
    }
  }
  let k = 0;
  const rd = async (n, week, part, c, readAt, o = {}) => {
    for (let i = 0; i < c; i++) {
      k++;
      const t = new Date(Date.parse(readAt) + i * 1000).toISOString();
      await Q(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, created_at, undone_at, on_time)
               values ($1, $2, $3, 'page', $4, $5, $6, $7, $8, $6 <= hifz_part_end($3, $4::date, $5))`,
        [X[n], `00000000-0000-4000-b000-${String(1300000 + k).padStart(12, '0')}`, o.g ?? G, week, part, t, o.created ?? t, o.undone ?? null]);
    }
  };
  // Пример AC-22 (уточнено 2026-12-21). Время — UTC, Бишкек = UTC+6.
  await rd('aibek', '2026-12-13', 'A', 22, '2026-12-15T05:00:00Z');
  await rd('aibek', '2026-12-13', 'A', 8, '2026-12-21T09:00:00Z');                 // Пн 21.12 15:00 → дочитал стр. 64
  await rd('aibek', '2026-12-20', 'A', 3, '2026-12-21T04:00:00Z');                 // текущая часть: в списке x = 3
  await rd('bakyt', '2026-12-06', 'B', 20, '2026-12-10T05:00:00Z');
  await rd('bakyt', '2026-12-06', 'B', 10, '2026-12-21T06:00:00Z');                // стр. 63
  await rd('bakyt', '2026-12-13', 'B', 25, '2026-12-18T05:00:00Z');
  await rd('bakyt', '2026-12-13', 'B', 5, '2026-12-21T07:00:00Z');                 // стр. 65
  await rd('emir', '2026-12-13', 'A', 20, '2026-12-15T05:00:00Z');
  await rd('emir', '2026-12-13', 'A', 10, '2026-12-20T13:00:00Z');                 // Вс 20.12 19:00, после урока — отчёта нет
  await rd('dana', '2026-12-13', 'A', 20, '2026-12-15T05:00:00Z');
  await rd('dana', '2026-12-13', 'A', 10, '2026-12-20T10:00:00Z');                 // Вс 16:00, до урока: неделя ещё текущая
  await rd('nurlan', '2026-12-13', 'A', 29, '2026-12-15T05:00:00Z');
  await rd('nurlan', '2026-12-13', 'A', 1, '2026-12-21T16:00:00Z', { undone: '2026-12-21T17:00:00Z' }); // 22:00, отменил в 23:00
  await rd('sanzhar', '2026-12-13', 'A', 29, '2026-12-15T05:00:00Z');
  await rd('sanzhar', '2026-12-13', 'A', 1, '2026-12-21T17:58:00Z', { created: '2026-12-21T18:05:00Z' }); // 23:58 без сети, пришло 00:05
  await rd('saule', '2026-12-06', 'A', 20, '2026-12-08T05:00:00Z');
  await rd('saule', '2026-12-06', 'A', 10, '2026-12-19T05:00:00Z');                // Сб 19.12 — в отчёте субботы
  await rd('timur', '2026-12-13', 'A', 20, '2026-12-15T05:00:00Z');
  await rd('timur', '2026-12-13', 'A', 10, '2026-12-18T05:00:00Z');                // Пт: A текущей тогда недели после урока
  await rd('erlan', '2026-12-13', 'A', 30, '2026-12-15T05:00:00Z');
  await rd('erlan', '2026-12-13', 'A', 2, '2026-12-21T05:00:00Z');                 // дошёл раньше, сегодня ещё читал
  await rd('gone', '2026-12-13', 'A', 20, '2026-12-15T05:00:00Z');
  await rd('gone', '2026-12-13', 'A', 10, '2026-12-21T05:00:00Z');
  await rd('ust', '2026-12-13', 'A', 30, '2026-12-21T05:00:00Z');                  // устаз — не ученик отчёта
  await rd('z2', '2026-12-13', 'B', 30, '2026-12-20T14:00:00Z', { g: G2 });        // группа 2: Вс после урока → в Пн
  await rd('z3', '2026-12-06', 'B', 30, '2026-12-19T06:00:00Z', { g: G2 });        // группа 2: Сб (прошлый отчёт по расписанию)
  await rd('z4', '2026-12-20', 'A', 5, '2026-12-21T05:00:00Z', { g: G3 });         // группа 3: никто не дочитал
  await rd('own4', '2026-12-13', 'A', 30, '2026-12-21T05:00:00Z', { g: G4 });      // группа 4: учеников нет
  await Q(`delete from gym_members where user_id = $1`, [X.gone]);
  const rep = async (iso) => (await R(`select hifz_chat_reports($1::timestamptz) n`, [iso])).n;
  const pay = async (ref, g = G, kind = 'daily') => (await R(`select * from chat_reports where gym_id = $1 and kind = $2 and ref = $3`, [g, kind, ref]));
  const cu = (p) => Object.fromEntries((p.caught_up ?? []).map((x) => [x.name, x.pages]));

  await rep('2026-12-19T17:59:00Z');
  const sat = (await pay('2026-12-19')).payload;
  ok(`AC-22: Сб 19.12 — Сауле дочитала 06.12 A (${JSON.stringify(sat.caught_up)}); Тимур (A текущей недели) — нет`,
    JSON.stringify(cu(sat)) === JSON.stringify({ saule: [62] }));
  ok('Вс 20.12 23:59 — отчёта нет (день урока)', await rep('2026-12-20T17:59:00Z') === 0);
  await linkChat(G2);
  await rep('2026-12-21T17:59:00Z');
  const mon = (await pay('2026-12-21')).payload;
  const m = cu(mon);
  ok(`AC-22: Пн 21.12 — состав блока (${JSON.stringify(mon.caught_up)})`,
    JSON.stringify(Object.keys(m)) === JSON.stringify(['aibek', 'bakyt', 'emir']));
  ok('AC-22: Айбек → [64]', JSON.stringify(m.aibek) === '[64]');
  ok('AC-22: Бакыт → [63, 65] — по возрастанию недели', JSON.stringify(m.bakyt) === '[63,65]');
  ok('AC-22 (уточнено): Эмир дочитал в Вс после урока — попал в ближайший отчёт Пн', JSON.stringify(m.emir) === '[64]');
  ok('AC-22: не входят Дана (дочитала до урока, неделя была текущей), Нурлан (отменил до 23:59), Санжар (пришло после 23:59), '
    + 'Сауле (была в отчёте Сб), Тимур (A текущей тогда недели), Эрлан (дошёл раньше), удалённый и устаз',
    ['dana', 'nurlan', 'sanzhar', 'saule', 'timur', 'erlan', 'gone', 'ust'].every((n) => !(n in m)));
  ok('AC-22: элемент блока — user_id, name, pages', mon.caught_up.every((x) => Object.keys(x).sort().join() === 'name,pages,user_id') && mon.caught_up[0].user_id === X.aibek);
  const all = [...mon.done, ...mon.missed];
  const ai = all.find((x) => x.name === 'aibek'), bk = all.find((x) => x.name === 'bakyt');
  ok(`AC-21: список CR-8 считает только текущую часть — Айбек x = 3, Бакыт x = 0 и с упоминанием (${JSON.stringify(ai)}, ${JSON.stringify(bk)})`,
    ai.read === 3 && bk.read === 0 && mon.missed.some((x) => x.name === 'bakyt' && Number(x.tg_id) === 13203) && mon.total === 9);
  const g2m = (await pay('2026-12-21', G2)).payload;
  ok(`AC-22: группа 2 без прошлых отчётов — окно с Сб 23:59 по расписанию: z2 (Вс после урока) есть, z3 (Сб) нет (${JSON.stringify(g2m.caught_up)})`,
    JSON.stringify(cu(g2m)) === JSON.stringify({ z2: [65] }));
  ok('AC-23: никто не дочитал → caught_up = []', JSON.stringify((await pay('2026-12-21', G3)).payload.caught_up) === '[]');
  const g4 = await pay('2026-12-21', G4);
  ok('AC-23: группа без учеников отчёта — skipped, блок отчёт не создаёт', g4.status === 'skipped' && JSON.stringify(g4.payload.caught_up) === '[]');
  await rep('2026-12-22T17:59:00Z');
  const tue = (await pay('2026-12-22')).payload;
  ok(`AC-22 (уточнено): Санжар — нажал 23:58 Пн без сети, пришло 00:05 → в отчёте Вт (${JSON.stringify(tue.caught_up)})`,
    JSON.stringify(cu(tue)) === JSON.stringify({ sanzhar: [64] }));
  // Урок Чт 24.12 21:00 и отчёт Пт 25.12: A текущей недели 20.12, дочитанная в Пт после урока, в блок не входит
  await rep('2026-12-23T17:59:00Z');
  ok('AC-21: урочное сообщение — без caught_up', (await rep('2026-12-24T15:00:00Z'), !('caught_up' in (await pay('2026-12-20:A', G, 'lesson')).payload)));
  await rd('aibek', '2026-12-20', 'A', 27, '2026-12-25T05:00:00Z');
  await rep('2026-12-25T17:59:00Z');
  ok('AC-22: Пт — A текущей недели после урока в Чт не входит', JSON.stringify((await pay('2026-12-25')).payload.caught_up) === '[]');
  await dr.close();

  // ----- Миграция 30 поверх данных прода -----
  const before30 = (f) => f < '20261221000030';
  const lg = await freshDb();
  await applyMigrations(lg, before30);
  const pid = 'e0000000-0000-4000-8000-000000000030';
  await lg.query(`insert into auth.users values ($1)`, [pid]);
  await lg.query(`insert into profiles (id, tg_id, display_name) values ($1, 13900, 'p')`, [pid]);
  const pg30 = (await lg.query(`insert into gyms (name, invite_code) values ('Прод 30', 'PROD30') returning id`)).rows[0].id;
  await lg.query(`insert into gym_members (gym_id, user_id, role) values ($1, $2, 'student')`, [pg30, pid]);
  await lg.query(`insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps) values ($1, $2, '2026-03-01', 20, 21, 30)`, [pg30, pid]);
  await lg.query(`insert into readings (user_id, id, gym_id, kind, week_start, part, read_at) values ($1, gen_random_uuid(), $2, 'page', '2026-03-01', 'A', '2026-03-02T05:00:00Z')`, [pid, pg30]);
  await lg.query(`insert into chat_reports (gym_id, kind, ref, payload, expires_at) values ($1, 'daily', '2026-03-02', '{"kind":"daily"}', now())`, [pg30]);
  const cnt30 = async () => (await lg.query(`select (select count(*) from readings)::int r, (select count(*) from week_pages)::int w, (select count(*) from chat_reports)::int c`)).rows[0];
  const b30 = await cnt30();
  try { await applyMigrations(lg, (f) => !before30(f)); ok('миграция 30 применяется поверх данных прода', true); }
  catch (e) { ok('миграция 30 применяется поверх данных прода: ' + e.message, false); }
  ok('миграция 30: readings, week_pages, chat_reports целы', JSON.stringify(await cnt30()) === JSON.stringify(b30));
  await lg.close();
}

if (FAILS) { process.exitCode = 1; console.log(`\nЕСТЬ ПАДЕНИЯ: ${FAILS}`); } else console.log('\nВсе проверки БД прошли');
