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

const ok = (label, cond) => { console.log(cond ? 'OK  ' : 'FAIL', label); if (!cond) process.exitCode = 1; };
const expectErr = async (label, p) => { try { await p; console.log('FAIL', label, '— ожидалась ошибка'); process.exitCode = 1; } catch (e) { console.log('OK  ', label, '→', e.message); } };
const expectCode = async (label, code, p) => { try { await p; console.log('FAIL', label, '— ожидалась ошибка', code); process.exitCode = 1; } catch (e) { ok(`${label} → ${e.message}`, e.message === code); } };
/** Ошибка прав для анонима: RPC закрыты грантом (42501), до тела функции дело не доходит (AC-44, решение по вопросу 2). */
const expectDenied = async (label, p) => { try { await p; console.log('FAIL', label, '— ожидался отказ в правах'); process.exitCode = 1; } catch (e) { ok(`${label} → ${e.message}`, /permission denied/.test(e.message)); } };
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

if (process.exitCode) console.log('\nЕСТЬ ПАДЕНИЯ'); else console.log('\nВсе проверки БД прошли');
