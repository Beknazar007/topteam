import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const dir = process.argv[2] ?? fileURLToPath(new URL("../migrations", import.meta.url));
const db = new PGlite();
// Заглушки Supabase: роли, схема auth, auth.uid()
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`);
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
  try { await db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); console.log('OK  ', f); }
  catch (e) { console.log('FAIL', f, '\n   ', e.message); process.exit(1); }
}
const U = { owner: '11111111-1111-1111-1111-111111111111', coach: '22222222-2222-2222-2222-222222222222', ath: '33333333-3333-3333-3333-333333333333', out: '44444444-4444-4444-4444-444444444444' };
for (const [k, id] of Object.entries(U)) {
  await db.query(`insert into auth.users values ($1)`, [id]);
  await db.query(`insert into profiles (id, tg_id, display_name) values ($1, $2, $3)`, [id, Math.floor(Math.random()*1e9), k]);
}
const as = async (uid, sql, params=[]) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
};
const expectErr = async (label, p) => { try { await p; console.log('FAIL', label, '— ожидалась ошибка'); process.exitCode = 1; } catch (e) { console.log('OK  ', label, '→', e.message); } };
const ok = (label, cond) => { console.log(cond ? 'OK  ' : 'FAIL', label); if (!cond) process.exitCode = 1; };

const gym = (await as(U.owner, `select * from create_gym('TopTeam Box', 'Бишкек')`)).rows[0];
ok('create_gym: код из 6 символов ' + gym.invite_code, /^[A-Z2-9]{6}$/.test(gym.invite_code));
await as(U.coach, `select join_gym($1)`, [gym.invite_code.toLowerCase()]);
await as(U.ath, `select join_gym($1)`, [gym.invite_code]);
await as(U.ath, `select join_gym($1)`, [gym.invite_code]); // повторно — без ошибок
await expectErr('join_gym с неверным кодом', as(U.out, `select join_gym('ZZZZZZ')`));
await as(U.owner, `select set_member_role($1, $2, 'coach')`, [gym.id, U.coach]);
await expectErr('атлет не может назначать роли', as(U.ath, `select set_member_role($1, $2, 'owner')`, [gym.id, U.ath]));

const xp = (await db.query(`select xp from user_stats where user_id=$1`, [U.ath])).rows[0].xp;
ok('бейдж welcome +25 XP один раз (xp=' + xp + ')', xp === 25);
ok('пост бейджа в ленте один', (await db.query(`select count(*)::int c from feed_items where user_id=$1 and kind='badge'`, [U.ath])).rows[0].c === 1);

const fran = (await db.query(`select id from benchmarks where name='Fran'`)).rows[0].id;
const today = (await db.query(`select bishkek_today()::text d`)).rows[0].d;
const wod = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_benchmark_id => $3)`, [gym.id, today, fran])).rows[0];
ok('create_wod из бенчмарка: ' + wod.title + ' / ' + wod.format + ' / ' + wod.score_type + ' / cap ' + wod.time_cap_sec, wod.title === 'Fran' && wod.score_type === 'time' && wod.time_cap_sec === 600);
ok('create_wod сам не шлёт уведомления', (await db.query(`select count(*)::int c from notifications where kind='new_wod'`)).rows[0].c === 0);
ok('notify_today: только что созданный день ещё не рассылается', (await db.query(`select notify_today() n`)).rows[0].n === 0);
ok('notify_today: владелец и атлет (не автор-тренер)', (await db.query(`select notify_today('0 seconds') n`)).rows[0].n === 2);
ok('уведомление о дне — одно', (await db.query(`select notify_today('0 seconds') n`)).rows[0].n === 0);
await expectErr('атлет не может создать WOD', as(U.ath, `select create_wod(p_gym => $1, p_date => $2::date, p_title => 'x', p_format => 'other', p_score_type => 'none', p_description => 'x')`, [gym.id, today]));
await expectErr('max_weight без упражнения', as(U.coach, `select create_wod(p_gym => $1, p_date => $2::date, p_title => '1RM', p_format => 'max_weight', p_description => '')`, [gym.id, today]));

// RLS
ok('RLS: чужой не видит зал', (await as(U.out, `select count(*)::int c from gyms`)).rows[0].c === 0);
ok('RLS: чужой не видит WOD', (await as(U.out, `select count(*)::int c from wods`)).rows[0].c === 0);
ok('RLS: чужой видит только свой профиль', (await as(U.out, `select count(*)::int c from profiles`)).rows[0].c === 1);
ok('RLS: атлет видит 3 профиля зала', (await as(U.ath, `select count(*)::int c from profiles`)).rows[0].c === 3);
ok('RLS: атлет не видит очередь уведомлений', (await as(U.ath, `select count(*)::int c from notifications`)).rows[0].c === 0);
ok('RLS: xp_events только свои', (await as(U.ath, `select count(distinct user_id)::int c from xp_events`)).rows[0].c === 1);
await expectErr('нельзя поменять себе tg_id', as(U.ath, `update profiles set tg_id = 1 where id = auth.uid()`));
await expectErr('нельзя накрутить XP напрямую', as(U.ath, `update user_stats set xp = 99999 where user_id = auth.uid()`).then(r => { if (r.affectedRows === 0) throw new Error('0 строк обновлено (RLS)'); }));
await as(U.ath, `update profiles set sex='m', week_goal=4 where id = auth.uid()`);
ok('можно править свой профиль', (await db.query(`select week_goal from profiles where id=$1`, [U.ath])).rows[0].week_goal === 4);
ok('рейтинг-вью работает', (await as(U.ath, `select count(*)::int c from wod_leaderboard`)).rows[0].c === 0);

// ===== Этап 1: вход и онбординг =====
ok('бейдж «Профиль готов» после выбора пола', (await db.query(`select count(*)::int c from user_badges where user_id=$1 and code='profile_done'`, [U.ath])).rows[0].c === 1);
await as(U.ath, `update profiles set sex='f' where id = auth.uid()`);
ok('«Профиль готов» не выдаётся повторно', (await db.query(`select count(*)::int c from xp_events where user_id=$1 and ref_id='profile_done'`, [U.ath])).rows[0].c === 1);
const newU = '55555555-5555-5555-5555-555555555555';
await db.query(`insert into auth.users values ($1)`, [newU]);
await db.query(`select upsert_tg_profile($1, 777, 'aibek', 'Айбек Т.')`, [newU]);
await db.query(`select upsert_tg_profile($1, 777, 'aibek_new', 'Другое имя')`, [newU]);
const np = (await db.query(`select p.display_name, p.tg_username, s.user_id is not null has_stats from profiles p left join user_stats s on s.user_id=p.id where p.id=$1`, [newU])).rows[0];
ok('upsert_tg_profile: имя не перетирается, username обновляется, статистика создана', np.display_name === 'Айбек Т.' && np.tg_username === 'aibek_new' && np.has_stats);
await expectErr('атлет не может вызвать upsert_tg_profile', as(U.ath, `select upsert_tg_profile($1, 1, 'x', 'x')`, [U.ath]));

// ===== Этап 2: log_result =====
const days = async (n) => (await db.query(`select (bishkek_today() + $1::int)::text d`, [n])).rows[0].d;
const xpOf = async (u) => (await db.query(`select xp from user_stats where user_id=$1`, [u])).rows[0].xp;
const log = (u, w, scale, score, extra = {}) => as(u, `select log_result(p_wod => $1, p_scale => $2, p_score => $3, p_capped => $4) r`, [w, scale, score, extra.capped ?? false]).then(x => x.rows[0].r);

const xp0 = await xpOf(U.ath);
const r1 = await log(U.ath, wod.id, 'RX', 300);
const sum = (r) => r.xp_items.reduce((a, i) => a + i.amount, 0);
ok(`Fran RX 5:00: тренировка+RX+бенчмарк+первый замер = 95 (${r1.xp_total})`, r1.xp_total === 95 && sum(r1) === 95 && r1.baseline && !r1.is_pr);
ok('бейджи «Первая кровь» и «Познакомься с Fran»', r1.badges.map(b => b.code).sort().join() === 'first_result,fran');
ok('XP = до + 95 + 2×25 за бейджи', (await xpOf(U.ath)) === xp0 + 95 + 50 && r1.xp === xp0 + 145);
ok('уровень посчитан по XP: ' + r1.level_after, r1.level_after === Math.floor(Math.sqrt(r1.xp / 50)) + 1);
ok('место в рейтинге = 1', r1.place === 1);
ok('пост результата в ленте', (await db.query(`select count(*)::int c from feed_items where kind='result' and result_id=$1`, [r1.result_id])).rows[0].c === 1);
await expectErr('повторная запись того же WOD', log(U.ath, wod.id, 'RX', 290));
await expectErr('нельзя записать результат напрямую в таблицу', as(U.ath, `insert into results (wod_id, user_id, scale, score) values ($1, auth.uid(), 'RX', 1)`, [wod.id]));
await expectErr('чужой не может записать результат', log(U.out, wod.id, 'RX', 300));
await expectErr('время 0 — неверный результат', log(U.coach, wod.id, 'RX', 0));

// PR на вчерашнем Fran; третья тренировка за день — без XP за тренировку
const wodY = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_benchmark_id => $3)`, [gym.id, await days(-1), fran])).rows[0];
const r2 = await log(U.ath, wodY.id, 'RX', 280);
ok(`PR: 4:40 лучше 5:00 (+50 XP, было ${r2.old_score})`, r2.is_pr && Number(r2.old_score) === 300 && r2.xp_items.some(i => i.reason === 'pr' && i.amount === 50));
ok('бейдж «Первый PR»', r2.badges.some(b => b.code === 'first_pr'));
const wodY2 = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_benchmark_id => $3)`, [gym.id, await days(-2), fran])).rows[0];
const r3 = await log(U.ath, wodY2.id, 'RX', 270);
ok('3-я тренировка за день: нет XP за тренировку, но PR засчитан', !r3.xp_items.some(i => i.reason === 'workout') && r3.is_pr);
ok('бейдж «Двойной удар» (2 PR за день)', r3.badges.some(b => b.code === 'double_pr'));
ok('PR в профиле = 2, тренировок = 2', (await db.query(`select pr_count, workouts from user_stats where user_id=$1`, [U.ath])).rows[0].pr_count === 2);
const wodOld = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Old', p_format => 'other', p_score_type => 'none', p_description => 'x')`, [gym.id, await days(-5)])).rows[0];
await expectErr('WOD старше 3 дней закрыт', log(U.ath, wodOld.id, 'RX', 1));

// Силовая: 1RM, первый замер и PR не зависят от уровня
const sq = (await db.query(`select id from exercises where name='Back Squat'`)).rows[0].id;
const wodSq = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Back Squat 1RM', p_format => 'max_weight', p_exercise_id => $3, p_rep_max => 1, p_description => '')`, [gym.id, today, sq])).rows[0];
const rs = await log(U.owner, wodSq.id, 'Scaled', 102.5);
ok('силовая 102.5 кг: первый замер', rs.baseline && (await db.query(`select score from personal_records where user_id=$1 and pr_key=$2`, [U.owner, `e:${sq}:1`])).rows[0].score == 102.5);
await expectErr('вес 500 кг — неверный результат', log(U.coach, wodSq.id, 'RX', 500));

// Кап: результат в повторах, без PR
const rc = await log(U.coach, wod.id, 'Scaled', 150, { capped: true });
ok('кап: без PR и без первого замера', !rc.is_pr && !rc.baseline);
const lb = (await as(U.ath, `select user_id, place, scale from wod_leaderboard where wod_id=$1 order by scale, place`, [wod.id])).rows;
ok('рейтинг: RX и Scaled — отдельные доски', lb.length === 2 && lb.every(x => Number(x.place) === 1));

// Серия: цель 2 → после 2-й тренировки недели серия +1 и бонус
await db.query(`update profiles set week_goal = 2 where id = $1`, [U.owner]);
const wodE = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Engine', p_format => 'amrap', p_score_type => 'rounds_reps', p_description => 'x')`, [gym.id, await days(-1)])).rows[0];
const re = await log(U.owner, wodE.id, 'RX', 5012);
ok('цель недели выполнена: серия 1 и бонус серии +5', re.streak_up && re.streak === 1 && re.xp_items.some(i => i.reason === 'streak' && i.amount === 5));
ok('пост «серия» в ленте', (await db.query(`select count(*)::int c from feed_items where kind='streak' and user_id=$1`, [U.owner])).rows[0].c === 1);

// roll_week: пропуск двух недель — заморозка, потом обнуление
await db.query(`update user_stats set week_start = bishkek_week_start() - 14, week_workouts = 0, streak_weeks = 3, freezes = 1 where user_id = $1`, [U.coach]);
await db.query(`select roll_week($1)`, [U.coach]);
const rw = (await db.query(`select streak_weeks, freezes, week_start = bishkek_week_start() cur from user_stats where user_id=$1`, [U.coach])).rows[0];
ok('2 пропущенные недели: заморозка потрачена, серия обнулена', rw.streak_weeks === 0 && rw.freezes === 0 && rw.cur);
await db.query(`update user_stats set week_start = bishkek_week_start() - 7, week_workouts = 5, streak_weeks = 3, freezes = 0 where user_id = $1`, [U.coach]);
await db.query(`select roll_week($1)`, [U.coach]);
ok('выполненная прошлая неделя: серия сохраняется', (await db.query(`select streak_weeks from user_stats where user_id=$1`, [U.coach])).rows[0].streak_weeks === 3);

// delete_wod
await expectErr('нельзя удалить WOD с результатами', as(U.coach, `select delete_wod($1)`, [wod.id]));
await expectErr('атлет не может удалить WOD', as(U.ath, `select delete_wod($1)`, [wodOld.id]));
await as(U.coach, `select delete_wod($1)`, [wodOld.id]);
ok('тренер удалил пустой WOD', (await db.query(`select count(*)::int c from wods where id=$1`, [wodOld.id])).rows[0].c === 0);

// ===== Этап 3: 🔥, комментарии, удаление результата =====
const item = (await db.query(`select id from feed_items where result_id=$1`, [r1.result_id])).rows[0].id;
const xpCoach0 = await xpOf(U.coach);
const f1 = (await as(U.coach, `select toggle_fire($1) r`, [item])).rows[0].r;
ok('🔥 поставлен, счётчик 1', f1.fired && f1.fire_count === 1);
ok('+1 XP за 🔥', (await xpOf(U.coach)) === xpCoach0 + 1);
ok('уведомление автору о 🔥', (await db.query(`select count(*)::int c from notifications where user_id=$1 and kind='fire'`, [U.ath])).rows[0].c === 1);
const f2 = (await as(U.coach, `select toggle_fire($1) r`, [item])).rows[0].r;
await as(U.coach, `select toggle_fire($1) r`, [item]);
ok('🔥 убран и снова поставлен: счётчик 1, уведомление не дублируется', !f2.fired && (await db.query(`select fire_count from feed_items where id=$1`, [item])).rows[0].fire_count === 1
  && (await db.query(`select count(*)::int c from notifications where user_id=$1 and kind='fire'`, [U.ath])).rows[0].c === 1);
await expectErr('нельзя 🔥 себе', as(U.ath, `select toggle_fire($1)`, [item]));
await expectErr('чужой не может 🔥', as(U.out, `select toggle_fire($1)`, [item]));
ok('fires_received у автора = 1', (await db.query(`select fires_received from user_stats where user_id=$1`, [U.ath])).rows[0].fires_received === 1);

const xpOwner0 = await xpOf(U.owner);
const cm = (await as(U.owner, `select * from add_comment($1, '  Огонь, красава!  ')`, [item])).rows[0];
ok('комментарий сохранён без пробелов, +2 XP', cm.body === 'Огонь, красава!' && (await xpOf(U.owner)) === xpOwner0 + 2);
ok('comment_count = 1 и уведомление автору', (await db.query(`select comment_count from feed_items where id=$1`, [item])).rows[0].comment_count === 1
  && (await db.query(`select count(*)::int c from notifications where user_id=$1 and kind='comment'`, [U.ath])).rows[0].c === 1);
await expectErr('пустой комментарий', as(U.owner, `select add_comment($1, '   ')`, [item]));
await expectErr('атлет не удалит чужой комментарий', as(U.ath, `select delete_comment($1)`, [cm.id]));
await as(U.coach, `select delete_comment($1)`, [cm.id]);
ok('тренер удалил комментарий, счётчик 0', (await db.query(`select comment_count from feed_items where id=$1`, [item])).rows[0].comment_count === 0);

// Удаление результата: PR откатывается к лучшему оставшемуся, XP возвращается
const prKey = `b:${fran}:RX`;
ok('до удаления PR = 4:30 (270)', Number((await db.query(`select score from personal_records where user_id=$1 and pr_key=$2`, [U.ath, prKey])).rows[0].score) === 270);
const st0 = (await db.query(`select xp, pr_count from user_stats where user_id=$1`, [U.ath])).rows[0];
const back = (await db.query(`select coalesce(sum(amount),0)::int s from xp_events where ref_id=$1 and reason <> 'badge'`, [r3.result_id])).rows[0].s;
await expectErr('чужой атлет не удалит результат', as(U.out, `select delete_result($1)`, [r3.result_id]));
await as(U.ath, `select delete_result($1)`, [r3.result_id]);
const st1 = (await db.query(`select xp, pr_count from user_stats where user_id=$1`, [U.ath])).rows[0];
ok(`удалён свой результат: XP −${back}, PR −1`, st1.xp === st0.xp - back && st1.pr_count === st0.pr_count - 1);
ok('PR восстановлен к лучшему оставшемуся 4:40 (280)', Number((await db.query(`select score from personal_records where user_id=$1 and pr_key=$2`, [U.ath, prKey])).rows[0].score) === 280);
ok('пост результата удалён из ленты', (await db.query(`select count(*)::int c from feed_items where result_id=$1`, [r3.result_id])).rows[0].c === 0);
const r3b = await log(U.ath, wodY2.id, 'RX', 275);
ok('после удаления можно перезаписать результат (PR 4:35)', r3b.is_pr && Number(r3b.old_score) === 280);
await as(U.coach, `select delete_result($1)`, [rs.result_id]);
ok('тренер удалил результат владельца, PR силовой исчез', (await db.query(`select count(*)::int c from personal_records where user_id=$1 and pr_key=$2`, [U.owner, `e:${sq}:1`])).rows[0].c === 0);

// ===== Этап 4: итоги дня, недели, напоминания, очередь =====
await db.query(`update profiles set sex = 'f' where id = $1`, [U.owner]);
await log(U.owner, wod.id, 'RX', 320); // доска Fran / RX / Ж: ath 5:00 (1-я), owner 5:20 (2-я)
const xpA = await xpOf(U.ath), xpO = await xpOf(U.owner);
const pod = (await db.query(`select daily_podium() n`)).rows[0].n;
ok(`итоги дня: награждены 2 (${pod})`, pod === 2);
const sa = (await db.query(`select podiums, wins from user_stats where user_id=$1`, [U.ath])).rows[0];
ok('1-е место: +20 XP + бейджи «На пьедестале» и «Чемпион дня» (+75+75)', (await xpOf(U.ath)) === xpA + 20 + 150 && sa.podiums === 1 && sa.wins === 1);
ok('2-е место: +15 XP + «На пьедестале»', (await xpOf(U.owner)) === xpO + 15 + 75);
ok('одиночная доска (Scaled, тренер) не награждается', (await db.query(`select count(*)::int c from xp_events where user_id=$1 and reason='podium'`, [U.coach])).rows[0].c === 0);
ok('уведомления о пьедестале', (await db.query(`select count(*)::int c from notifications where kind='podium'`)).rows[0].c === 2);
ok('повторный запуск итогов ничего не дублирует', (await db.query(`select daily_podium() n`)).rows[0].n === 0);

await db.query(`update user_stats set week_start = bishkek_week_start() - 7 where user_id = $1`, [U.ath]);
ok('close_weeks закрыл старую неделю', (await db.query(`select close_weeks() n`)).rows[0].n >= 1
  && (await db.query(`select week_start = bishkek_week_start() ok from user_stats where user_id=$1`, [U.ath])).rows[0].ok);

const rem = (await db.query(`select streak_reminders() n`)).rows[0].n;
ok(`напоминания о серии: ${rem}`, rem >= 1);
ok('напоминание раз в неделю', (await db.query(`select streak_reminders() n`)).rows[0].n === 0);

const claimed = (await db.query(`select * from claim_notifications(100)`)).rows;
ok(`очередь: забрано ${claimed.length}, у всех есть tg_id`, claimed.length > 0 && claimed.every(r => r.tg_id));
ok('повторно уже не забираются', (await db.query(`select count(*)::int c from claim_notifications(100)`)).rows[0].c === 0);
await expectErr('атлет не может забрать очередь', as(U.ath, `select * from claim_notifications(1)`));
await expectErr('атлет не может запустить итоги дня', as(U.ath, `select daily_podium()`));

// ===== План недели: блоки, видимость, копирование, «один день = одна тренировка» =====
const d1 = await days(1), d2 = await days(2);
const warm = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Разминка', p_format => 'other', p_score_type => 'none', p_description => '3 раунда', p_kind => 'warmup')`, [gym.id, d1])).rows[0];
const str = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Deadlift 3RM', p_format => 'max_weight', p_exercise_id => $3, p_rep_max => 3, p_description => '')`, [gym.id, d1, sq])).rows[0];
ok('блоки дня: позиции 0,1; силовая → kind strength', warm.position === 0 && str.position === 1 && str.kind === 'strength');
ok('RLS: атлет не видит завтрашний день', (await as(U.ath, `select count(*)::int c from wods where wod_date = $1::date`, [d1])).rows[0].c === 0);
ok('тренер видит завтрашний день', (await as(U.coach, `select count(*)::int c from wods where wod_date = $1::date`, [d1])).rows[0].c === 2);
await as(U.coach, `select set_day_visibility($1, $2::date, true)`, [gym.id, d1]);
ok('день открыт заранее — атлет видит', (await as(U.ath, `select count(*)::int c from wods where wod_date = $1::date`, [d1])).rows[0].c === 2);
const wod3 = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_benchmark_id => $3)`, [gym.id, d1, fran])).rows[0];
ok('новый блок открытого дня тоже открыт, позиция 2', wod3.show_early && wod3.position === 2);
await as(U.coach, `select move_wod($1, -1)`, [wod3.id]);
const order = (await as(U.coach, `select title from wods where gym_id=$1 and wod_date=$2::date order by position, created_at`, [gym.id, d1])).rows.map(r => r.title).join(',');
ok('move_wod: Fran поднялся над Deadlift (' + order + ')', order === 'Разминка,Fran,Deadlift 3RM');
await expectErr('атлет не может менять видимость', as(U.ath, `select set_day_visibility($1, $2::date, false)`, [gym.id, d1]));
const upd = (await as(U.coach, `select * from update_wod($1, 'Разминка+', 'новое', 'заметка', null, 'warmup')`, [warm.id])).rows[0];
ok('update_wod меняет текст', upd.title === 'Разминка+' && upd.coach_note === 'заметка');

const wk = (await db.query(`select bishkek_week_start()::text d`)).rows[0].d;
const nextWk = (await db.query(`select (bishkek_week_start() + 7)::text d`)).rows[0].d;
const copied = (await as(U.coach, `select copy_week($1, $2::date, $3::date) n`, [gym.id, wk, nextWk])).rows[0].n;
const thisWeekCount = (await db.query(`select count(*)::int c from wods where gym_id=$1 and wod_date between $2::date and $2::date + 6`, [gym.id, wk])).rows[0].c;
ok(`copy_week скопировал блоки недели (${copied} из ${thisWeekCount})`, copied > 0 && copied <= thisWeekCount);
ok('повторное копирование — в непустые дни не пишет', (await as(U.coach, `select copy_week($1, $2::date, $3::date) n`, [gym.id, wk, nextWk])).rows[0].n === 0);
await expectErr('атлет не может копировать неделю', as(U.ath, `select copy_week($1, $2::date, $3::date)`, [gym.id, wk, nextWk]));

// Один день = одна тренировка: сила + WOD в один день
const today0 = await days(0);
const strT = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Front Squat 5RM', p_format => 'max_weight', p_exercise_id => $3, p_rep_max => 5, p_description => '')`, [gym.id, today0, sq])).rows[0];
const warmT = (await as(U.coach, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Разминка', p_format => 'other', p_score_type => 'none', p_description => 'x', p_kind => 'warmup')`, [gym.id, today0])).rows[0];
await expectErr('в разминку результат не записывается', log(U.coach, warmT.id, 'RX', 1));
const wBefore = (await db.query(`select workouts from user_stats where user_id=$1`, [U.coach])).rows[0].workouts;
const rcs = await log(U.coach, strT.id, 'RX', 90);
ok('второй блок дня: без «Тренировка», но +10 «Ещё блок дня»', !rcs.xp_items.some(i => i.reason === 'workout') && rcs.xp_items.some(i => i.reason === 'block' && i.amount === 10));
ok('тренировок в статистике не прибавилось', (await db.query(`select workouts from user_stats where user_id=$1`, [U.coach])).rows[0].workouts === wBefore);

// ===== Номинации =====
const N = { a: 'aaaaaaaa-0000-0000-0000-000000000001', b: 'aaaaaaaa-0000-0000-0000-000000000002', c: 'aaaaaaaa-0000-0000-0000-000000000003', d: 'aaaaaaaa-0000-0000-0000-000000000004' };
for (const [k, id] of Object.entries(N)) {
  await db.query(`insert into auth.users values ($1)`, [id]);
  await db.query(`insert into profiles (id, tg_id, display_name, sex) values ($1, $2, $3, $4)`, [id, Math.floor(Math.random()*1e9), 'n' + k, k < 'c' ? 'm' : 'f']);
}
const g2 = (await as(N.a, `select * from create_gym('Nom Box', 'Бишкек')`)).rows[0];
for (const u of [N.b, N.c, N.d]) await as(u, `select join_gym($1)`, [g2.invite_code]);
const yd = await days(-1);
const tw = (await as(N.a, `select * from create_wod(p_gym => $1, p_date => $2::date, p_title => 'Chipper', p_format => 'for_time', p_score_type => 'time', p_description => 'x')`, [g2.id, yd])).rows[0];
await log(N.a, tw.id, 'RX', 300); await log(N.b, tw.id, 'RX', 400); await log(N.c, tw.id, 'RX', 500); await log(N.d, tw.id, 'Scaled', 600);
const pts = Object.fromEntries((await db.query(`select user_id, points, beaten from athlete_points($1, $2::date, $2::date)`, [g2.id, yd])).rows.map(r => [r.user_id, r]));
ok(`очки: 1-й из 2 = 20, 2-й = 15 (${pts[N.a].points}/${pts[N.b].points})`, pts[N.a].points === 20 && pts[N.a].beaten === 1 && pts[N.b].points === 15);
const st = (await as(N.b, `select * from nomination_standings($1, 'day', $2::date)`, [g2.id, yd])).rows;
ok('гонка дня видна атлету: лидер М — na', st.some(r => r.code === 'athlete_day' && r.sex === 'm' && r.place === 1 && r.user_id === N.a));
await expectErr('чужой не видит номинации зала', as(U.out, `select * from nomination_standings($1, 'day', $2::date)`, [g2.id, yd]));
await expectErr('атлет не может подвести итоги', as(N.b, `select award_nominations($1, 'day', $2::date)`, [g2.id, yd]));
const xpA0 = await xpOf(N.a);
const won = (await db.query(`select award_nominations($1, 'day', $2::date) n`, [g2.id, yd])).rows[0].n;
ok(`итоги дня: Атлет (М) + Атлетка (Ж, ничья — обе) = ${won}`, won === 3);
ok('победителю +30 XP и бейдж «Лучший день»', (await xpOf(N.a)) >= xpA0 + 30 && (await db.query(`select count(*)::int c from user_badges where user_id=$1 and code='nom_day'`, [N.a])).rows[0].c === 1);
ok('пост номинации в ленте', (await db.query(`select payload->>'name' n from feed_items where user_id=$1 and kind='nomination'`, [N.a])).rows[0]?.n === 'Атлет дня');
ok('уведомление победительнице «Атлетка дня»', (await db.query(`select text from notifications where user_id=$1 and kind='nomination'`, [N.c])).rows[0]?.text.includes('Атлетка дня'));
ok('повторный запуск ничего не дублирует', (await db.query(`select award_nominations($1, 'day', $2::date) n`, [g2.id, yd])).rows[0].n === 0);
const wkS = (await db.query(`select bishkek_week_start($1::date)::text d`, [yd])).rows[0].d;
const wkN = (await db.query(`select award_nominations($1, 'week', $2::date) n`, [g2.id, wkS])).rows[0].n;
ok(`итоги недели выданы (${wkN})`, wkN > 0);
const moS = yd.slice(0, 8) + '01';
const moSt = (await as(N.a, `select code from nomination_standings($1, 'month', $2::date)`, [g2.id, moS])).rows.map(r => r.code);
ok('месяц: есть Атлет, Железная серия, Прогресс', ['athlete_month', 'iron_month', 'progress_month'].every(c => moSt.includes(c)));
ok('award_due работает', (await db.query(`select award_due() n`)).rows[0].n >= 0);

// ===== Парные результаты («В парах») =====
// Ошибка с конкретным кодом (а не любая)
const expectCode = async (label, code, p) => { try { await p; console.log('FAIL', label, '— ожидалась ошибка', code); process.exitCode = 1; } catch (e) { ok(`${label} → ${e.message}`, e.message === code); } };
// Своя площадка: зал Pair Box, владелец po (ж), тренер pc (м), атлеты p1…p4 (м), p5…p7 (ж).
const P = {
  po: 'bbbbbbbb-0000-0000-0000-000000000000', pc: 'bbbbbbbb-0000-0000-0000-00000000000c',
  p1: 'bbbbbbbb-0000-0000-0000-000000000001', p2: 'bbbbbbbb-0000-0000-0000-000000000002',
  p3: 'bbbbbbbb-0000-0000-0000-000000000003', p4: 'bbbbbbbb-0000-0000-0000-000000000004',
  p5: 'bbbbbbbb-0000-0000-0000-000000000005', p6: 'bbbbbbbb-0000-0000-0000-000000000006',
  p7: 'bbbbbbbb-0000-0000-0000-000000000007',
};
const pSex = { po: 'f', pc: 'm', p1: 'm', p2: 'm', p3: 'm', p4: 'm', p5: 'f', p6: 'f', p7: 'f' };
for (const [k, id] of Object.entries(P)) {
  await db.query(`insert into auth.users values ($1)`, [id]);
  await db.query(`insert into profiles (id, tg_id, display_name, sex) values ($1, $2, $3, $4)`, [id, Math.floor(Math.random()*1e9), k, pSex[k]]);
}
const pg = (await as(P.po, `select * from create_gym('Pair Box', 'Бишкек')`)).rows[0];
for (const k of Object.keys(P).filter(k => k !== 'po')) await as(P[k], `select join_gym($1)`, [pg.invite_code]);
await as(P.po, `select set_member_role($1, $2, 'coach')`, [pg.id, P.pc]);
const mkWod = (u, extra = '', params = []) => as(u, `select * from create_wod(p_gym => $1, p_date => $2::date${extra})`, [pg.id, today, ...params]).then(x => x.rows[0]);

// AC-1 / AC-3: отметка «В парах»
const pw = await mkWod(P.pc, `, p_title => 'Pair Chipper', p_format => 'for_time', p_score_type => 'time', p_description => 'x', p_paired => true`);
ok('AC-1: тренер создал парный блок', pw.paired === true);
const pf = await mkWod(P.pc, `, p_benchmark_id => $3, p_paired => true`, [fran]);
const pn = await mkWod(P.pc, `, p_title => 'Solo', p_format => 'for_time', p_score_type => 'time', p_description => 'x'`);
ok('обычный блок по умолчанию не парный', pf.paired === true && pn.paired === false);
const tog = (u, w, paired, kind = null) => as(u, `select * from update_wod($1, $2, $3, null, null, $4, $5)`, [w.id, w.title, w.description, kind, paired]).then(x => x.rows[0]);
ok('AC-1: update_wod без результатов выключает и включает «В парах»', (await tog(P.pc, pn, true)).paired === true && (await tog(P.pc, pn, false)).paired === false);
ok('update_wod без p_paired режим не меняет', (await as(P.pc, `select * from update_wod($1, 'Pair Chipper', 'x', null, null, null)`, [pw.id])).rows[0].paired === true);
await expectCode('AC-3: атлет не создаёт парный блок', 'forbidden', mkWod(P.p1, `, p_title => 'x', p_format => 'other', p_score_type => 'none', p_description => 'x', p_paired => true`));
await expectCode('AC-3: атлет не меняет «В парах»', 'forbidden', tog(P.p1, pn, true));
await expectCode('AC-3: посторонний не меняет «В парах»', 'forbidden', tog(U.out, pn, true));
await expectCode('разминка не может быть парной (create_wod)', 'invalid_paired', mkWod(P.pc, `, p_title => 'W', p_format => 'other', p_score_type => 'none', p_description => 'x', p_kind => 'warmup', p_paired => true`));
await expectCode('разминка не может быть парной (update_wod)', 'invalid_paired', tog(P.pc, pw, null, 'warmup'));

// AC-2: режим нельзя менять, когда есть результаты
const pl = await mkWod(P.pc, `, p_title => 'Locked', p_format => 'amrap', p_score_type => 'reps', p_description => 'x', p_paired => true`);
await as(P.p7, `select log_result(p_wod => $1, p_scale => 'RX', p_score => 50)`, [pl.id]);
await expectCode('AC-2: с результатами «В парах» не выключается', 'paired_locked', tog(P.pc, pl, false));
const pnl = await mkWod(P.pc, `, p_title => 'Locked solo', p_format => 'amrap', p_score_type => 'reps', p_description => 'x'`);
await as(P.p7, `select log_result(p_wod => $1, p_scale => 'RX', p_score => 50)`, [pnl.id]);
await expectCode('AC-2: с результатами «В парах» не включается', 'paired_locked', tog(P.pc, pnl, true));
ok('AC-2: правка названия блока с результатами без смены режима проходит',
  (await as(P.pc, `select * from update_wod($1, 'Locked 2', 'x', null, null, null, true)`, [pl.id])).rows[0].title === 'Locked 2');

// copy_week переносит отметку «В парах»
const pWk = (await db.query(`select bishkek_week_start()::text d`)).rows[0].d;
const pCopied = (await as(P.pc, `select copy_week($1, $2::date, ($2::date + 7)) n`, [pg.id, pWk])).rows[0].n;
const pCopy = (await db.query(`select paired from wods where gym_id=$1 and title='Pair Chipper' and wod_date = $2::date + 7`, [pg.id, today])).rows[0];
ok(`copy_week перенёс парный блок с отметкой (${pCopied} бл.)`, pCopied > 0 && pCopy?.paired === true);
ok('copy_week: обычный блок остался обычным', (await db.query(`select paired from wods where gym_id=$1 and title='Solo' and wod_date = $2::date + 7`, [pg.id, today])).rows[0]?.paired === false);

// format_score — тот же текст, что formatScore во фронтенде
const fs_ = async (t, s, c = false) => (await db.query(`select format_score($1, $2, $3) f`, [t, s, c])).rows[0].f;
ok('format_score: 754 → 12:34, 3725 → 1:02:05', (await fs_('time', 754)) === '12:34' && (await fs_('time', 3725)) === '1:02:05');
ok('format_score: раунды, повторы, вес, кап, без результата',
  (await fs_('rounds_reps', 5012)) === '5 р. + 12' && (await fs_('rounds_reps', 5000)) === '5 р.' && (await fs_('reps', 50)) === '50 повт.'
  && (await fs_('weight', 92.5)) === '92.5 кг' && (await fs_('weight', 100)) === '100 кг' && (await fs_('time', 150, true)) === 'CAP · 150 повт.' && (await fs_('none', 1)) === '✓');
await expectErr('format_score — внутренняя, атлету недоступна', as(P.p1, `select format_score('time', 1, false)`));

const plog = (u, w, scale, score, partner = null, extra = {}) =>
  as(u, `select log_result(p_wod => $1, p_scale => $2, p_score => $3, p_capped => $4, p_partner => $5) r`, [w.id, scale, score, extra.capped ?? false, partner]).then(x => x.rows[0].r);
const stOf = async (u) => (await db.query(`select xp, workouts, week_workouts, pr_count from user_stats where user_id=$1`, [u])).rows[0];
const rowOf = async (u, w) => (await db.query(`select * from results where user_id=$1 and wod_id=$2`, [u, w.id])).rows[0];
const cnt = async (sql, params = []) => (await db.query(sql, params)).rows[0].c;

// Кандидаты в напарники видны только своему залу (AC-5, AC-22)
const cand0 = (await as(P.p5, `select * from pair_candidates($1)`, [pw.id])).rows;
ok(`AC-5: кандидаты — все участники зала, кроме себя (${cand0.length})`, cand0.length === 8 && !cand0.some(c => c.user_id === P.p5));
await expectCode('AC-22: посторонний не видит кандидатов', 'wod_not_found', as(U.out, `select * from pair_candidates($1)`, [pw.id]));
await expectCode('AC-22: атлет другого зала не видит кандидатов', 'wod_not_found', as(N.b, `select * from pair_candidates($1)`, [pw.id]));

// AC-7 / AC-8: p1 записывает себя и p2
const p1St0 = await stOf(P.p1), p2St0 = await stOf(P.p2);
const pr1 = await plog(P.p1, pw, 'RX', 754, P.p2);
const p1Row = await rowOf(P.p1, pw), p2Row = await rowOf(P.p2, pw);
ok('AC-7: у обоих одинаковые уровень, результат и кап', p1Row && p2Row && p1Row.scale === p2Row.scale && Number(p1Row.score) === 754 && Number(p2Row.score) === 754 && p1Row.capped === p2Row.capped);
ok('AC-7: строка напарника — logged_by = p1, partner_id = p1', p2Row.logged_by === P.p1 && p2Row.partner_id === P.p1 && p2Row.rpe === null && p2Row.note === null);
ok('AC-7: строка записавшего — partner_id = p2, logged_by пуст', p1Row.partner_id === P.p2 && p1Row.logged_by === null);
ok('AC-7: ответ — paired, partner_name = p2', pr1.paired === true && pr1.partner_name === 'p2' && pr1.partner_id === P.p2 && pr1.result_id === p1Row.id);
const xpRows = async (u, ref) => (await db.query(`select reason from xp_events where user_id=$1 and ref_id=$2 order by reason`, [u, ref])).rows.map(r => r.reason).join();
ok('AC-8: XP за тренировку и уровень у p1 (ref = его строка)', (await xpRows(P.p1, p1Row.id)) === 'scale,workout');
ok('AC-8: XP за тренировку и уровень у p2 (ref = его строка)', (await xpRows(P.p2, p2Row.id)) === 'scale,workout');
const p1St1 = await stOf(P.p1), p2St1 = await stOf(P.p2);
ok('AC-8: тренировка и неделя +1 у обоих', p1St1.workouts === p1St0.workouts + 1 && p1St1.week_workouts === p1St0.week_workouts + 1
  && p2St1.workouts === p2St0.workouts + 1 && p2St1.week_workouts === p2St0.week_workouts + 1);
ok('AC-8: празднование записавшего — его XP', pr1.xp === p1St1.xp && pr1.xp_total === 60);
ok('AC-9: без PR и первого замера', pr1.is_pr === false && pr1.baseline === false && !pr1.xp_items.some(i => ['baseline','pr'].includes(i.reason)));
ok('AC-14: уведомление p2 — точный текст', (await db.query(`select text, ref from notifications where user_id=$1 and kind='pair_logged'`, [P.p2])).rows[0]?.text
  === '🤝 p1 записал ваш общий результат в «Pair Chipper»: 12:34 (RX). Не тренировались вместе — нажмите «Отвязаться» в приложении');
ok('AC-14: записавшему уведомление не ставится', (await cnt(`select count(*)::int c from notifications where user_id=$1 and kind='pair_logged'`, [P.p1])) === 0);

// AC-9: парный Fran — не рекорд и не бейдж Fran; p4 с выключенными уведомлениями
await db.query(`update profiles set notify = false where id = $1`, [P.p4]);
const pr3 = await plog(P.p3, pf, 'RX', 300, P.p4);
ok('AC-9: парный Fran — XP за бенчмарк есть, PR/замера нет', pr3.xp_items.some(i => i.reason === 'benchmark') && !pr3.is_pr && !pr3.baseline);
ok('AC-9: личных рекордов Fran нет ни у p3, ни у p4', (await cnt(`select count(*)::int c from personal_records where user_id = any($1) and pr_key like $2`, [[P.p3, P.p4], `b:${fran}:%`])) === 0);
ok('AC-9: строки не помечены PR, нет XP baseline/pr', (await cnt(`select count(*)::int c from results where wod_id=$1 and is_pr`, [pf.id])) === 0
  && (await cnt(`select count(*)::int c from xp_events where user_id = any($1) and reason in ('baseline','pr')`, [[P.p3, P.p4]])) === 0);
ok('AC-9: бейдж «Fran» не выдан, «Первая кровь» — обоим', (await cnt(`select count(*)::int c from user_badges where user_id = any($1) and code='fran'`, [[P.p3, P.p4]])) === 0
  && (await cnt(`select count(*)::int c from user_badges where user_id = any($1) and code='first_result'`, [[P.p3, P.p4]])) === 2);
ok('AC-14: p4 с выключенными уведомлениями — уведомления нет', (await cnt(`select count(*)::int c from notifications where user_id=$1`, [P.p4])) === 0);

// AC-10: один результат на блок
await expectCode('AC-10: p1 повторно в блоке', 'already_logged', plog(P.p1, pw, 'RX', 700));
await expectCode('AC-10: p2 (уже в паре) сам в блоке', 'already_logged', plog(P.p2, pw, 'RX', 700));
await expectCode('AC-10: p2 (уже в паре) с другим напарником', 'already_logged', plog(P.p2, pw, 'RX', 700, P.p5));

// AC-11: напарник уже записан — ничего не сохраняется
const p5Res0 = await cnt(`select count(*)::int c from results where user_id=$1`, [P.p5]);
const p5Xp0 = await cnt(`select count(*)::int c from xp_events where user_id=$1`, [P.p5]);
await expectCode('AC-11: p5 выбирает уже записанного p1', 'partner_already_logged', plog(P.p5, pw, 'RX', 700, P.p1));
await expectCode('AC-11: p5 выбирает напарника из чужой пары (p2)', 'partner_already_logged', plog(P.p5, pw, 'RX', 700, P.p2));
ok('AC-11: у p5 ни результата, ни XP', (await cnt(`select count(*)::int c from results where user_id=$1`, [P.p5])) === p5Res0
  && (await cnt(`select count(*)::int c from xp_events where user_id=$1`, [P.p5])) === p5Xp0);

// AC-12 / AC-22: недопустимый напарник
await expectCode('AC-12: напарник — сам себе', 'invalid_partner', plog(P.p5, pw, 'RX', 700, P.p5));
await expectCode('AC-12: напарник — посторонний', 'invalid_partner', plog(P.p5, pw, 'RX', 700, U.out));
await expectCode('AC-22: напарник — атлет другого зала', 'invalid_partner', plog(P.p5, pw, 'RX', 700, N.b));
await expectCode('AC-12: напарник — несуществующий пользователь', 'invalid_partner', plog(P.p5, pw, 'RX', 700, 'cccccccc-0000-0000-0000-000000000000'));
await expectCode('AC-22: посторонний записывает в парный блок', 'wod_not_found', plog(U.out, pw, 'RX', 700, P.p1));
await expectCode('AC-22: атлет другого зала записывает в парный блок', 'wod_not_found', plog(N.b, pw, 'RX', 700));
ok('AC-12: после отказов у p5 ничего не сохранено', (await cnt(`select count(*)::int c from results where user_id=$1`, [P.p5])) === p5Res0);

// AC-13: в обычном блоке напарника нет; в парном можно без напарника
await expectCode('AC-13: напарник в обычном блоке', 'invalid_partner', plog(P.p5, pn, 'RX', 700, P.p6));
const pr5 = await plog(P.p5, pw, 'RX', 900);
ok('AC-13: без напарника — одна строка, без PR', (await cnt(`select count(*)::int c from results where wod_id=$1 and (user_id=$2 or partner_id=$2 or logged_by=$2)`, [pw.id, P.p5])) === 1
  && pr5.paired === true && pr5.partner_name === null && pr5.is_pr === false);

// Остальные пары доски: тренер + владелец (м+ж), p6 + p7 (ж+ж); у p6 исчерпан дневной лимит тренировок
await plog(P.pc, pw, 'Scaled', 1000, P.po);
await db.query(`insert into xp_events (user_id, reason, amount, ref_id) values ($1, 'workout', 0, 'test-a'), ($1, 'workout', 0, 'test-b')`, [P.p6]);
const pr7 = await plog(P.p7, pw, 'RX', 850, P.p6);
const p6Row = await rowOf(P.p6, pw);
ok('AC-8: дневной лимит считается у каждого — у p6 нет XP за тренировку', !(await xpRows(P.p6, p6Row.id)).includes('workout'));
ok('AC-8: у записавшей p7 (второй блок дня) — «Ещё блок дня»', pr7.xp_items.some(i => i.reason === 'block'));
await plog(P.p3, pw, 'RX', 800, P.p4);

// AC-18 / AC-19: доска — одна строка на пару, категории м / ж / смешанные
const board = (await as(P.p5, `select * from wod_leaderboard where wod_id=$1`, [pw.id])).rows;
const bRow = (u) => board.find(b => b.user_id === u);
ok(`AC-18: одна строка на запись (${board.length}), строк напарников нет`, board.length === 5 && !board.some(b => [P.p2, P.p4, P.po, P.p6].includes(b.user_id)));
ok('AC-18: p1 + p2 — 1-е место в «Мужчины», p3 + p4 — 2-е',
  bRow(P.p1).category === 'm' && Number(bRow(P.p1).place) === 1 && bRow(P.p1).partner_name === 'p2' && bRow(P.p1).partner_result_id === p2Row.id
  && bRow(P.p3).category === 'm' && Number(bRow(P.p3).place) === 2);
ok('AC-19: тренер + владелица — «Смешанные» (x)', bRow(P.pc).category === 'x' && Number(bRow(P.pc).place) === 1);
ok('AC-19: p7 + p6 — «Женщины», отдельно от p5 без напарника (тоже f)', bRow(P.p7).category === 'f' && bRow(P.p7).partner_name === 'p6'
  && bRow(P.p5).category === 'f' && bRow(P.p5).partner_id === null && Number(bRow(P.p7).place) === 1 && Number(bRow(P.p5).place) === 2);
ok('обычный блок: category = sex, partner_* пусты', (await as(P.p7, `select * from wod_leaderboard where wod_id=$1`, [pnl.id])).rows.every(b => b.category === b.sex && b.partner_id === null && b.paired === false));
ok('log_result возвращает место пары на доске', pr1.place === 1);

// AC-21: один пост на пару
const posts = (await db.query(`select user_id, payload from feed_items where kind='result' and payload->>'wod_id' = $1`, [pw.id])).rows;
const p1Post = posts.find(p => p.user_id === P.p1);
ok('AC-21: у пары p1+p2 один пост — от p1, с именем напарника, без PR', p1Post && p1Post.payload.partner_name === 'p2' && p1Post.payload.paired === true && p1Post.payload.is_pr === false
  && !posts.some(p => p.user_id === P.p2));
ok('AC-21: постов результатов = числу записей на доске', posts.length === 5);

// RLS (AC-22) и кандидаты (AC-5, AC-6)
ok('AC-22: посторонний не видит блок, результаты и доску зала', (await as(U.out, `select count(*)::int c from wods where gym_id=$1`, [pg.id])).rows[0].c === 0
  && (await as(U.out, `select count(*)::int c from results where wod_id=$1`, [pw.id])).rows[0].c === 0
  && (await as(U.out, `select count(*)::int c from wod_leaderboard where wod_id=$1`, [pw.id])).rows[0].c === 0);
ok('AC-22: атлет другого зала не видит результаты и доску', (await as(N.b, `select count(*)::int c from results where wod_id=$1`, [pw.id])).rows[0].c === 0
  && (await as(N.b, `select count(*)::int c from wod_leaderboard where wod_id=$1`, [pw.id])).rows[0].c === 0);
const cand = (await as(P.p1, `select * from pair_candidates($1)`, [pf.id])).rows;
ok('AC-6: в кандидатах Fran p3/p4 «уже записаны», остальные свободны, свободные — первыми',
  cand.length === 8 && !cand.some(c => c.user_id === P.p1) && cand.find(c => c.user_id === P.p3).logged && cand.find(c => c.user_id === P.p4).logged
  && cand.filter(c => !c.logged).length === 6 && cand.findIndex(c => c.logged) === 6);

// check_badges: личный Fran даёт бейдж (регрессия); его удаление не делает парный Fran рекордом
const pfs = await mkWod(P.pc, `, p_benchmark_id => $3`, [fran]);
const prs3 = await plog(P.p3, pfs, 'RX', 290);
ok('личный Fran после парного: первый замер и бейдж «Fran»', prs3.baseline && prs3.badges.some(b => b.code === 'fran'));
await as(P.p3, `select delete_result($1)`, [prs3.result_id]);
ok('удаление личного Fran не восстанавливает PR из парного', (await cnt(`select count(*)::int c from personal_records where user_id=$1 and pr_key like $2`, [P.p3, `b:${fran}:%`])) === 0);

// Прямая запись в таблицу — как и раньше, запрещена
await expectErr('прямой insert парной строки атлетом запрещён', as(P.p5, `insert into results (wod_id, user_id, scale, score, partner_id) values ($1, auth.uid(), 'RX', 1, $2)`, [pn.id, P.p6]));

// AC-20: итоги дня и очки номинаций — обоим партнёрам
const podOf = async (u) => (await db.query(`select amount, ref_id from xp_events where user_id=$1 and reason='podium'`, [u])).rows;
const podN = (await db.query(`select daily_podium() n`)).rows[0].n;
ok(`AC-20: итоги дня — награждены 7 (пары «М» RX: 4, «Ж» RX: p7, p6, p5) (${podN})`, podN === 7);
const pod1 = await podOf(P.p1), pod2 = await podOf(P.p2), pod3 = await podOf(P.p3), pod4 = await podOf(P.p4);
ok('AC-20: 1-е место пары — +20 обоим (p1, p2)', pod1.length === 1 && pod1[0].amount === 20 && pod2.length === 1 && pod2[0].amount === 20
  && pod1[0].ref_id === `podium:${pw.id}:RX:m` && pod2[0].ref_id === pod1[0].ref_id);
ok('AC-20: 2-е место пары — +15 обоим (p3, p4)', pod3.length === 1 && pod3[0].amount === 15 && pod4.length === 1 && pod4[0].amount === 15);
ok('AC-20: «Женщины»: p7 и p6 — 1-е, p5 — 2-е', (await podOf(P.p7))[0]?.amount === 20 && (await podOf(P.p6))[0]?.amount === 20 && (await podOf(P.p5))[0]?.amount === 15);
ok('AC-20: доска «Смешанные» с одной парой не награждается', (await podOf(P.pc)).length === 0 && (await podOf(P.po)).length === 0);
ok('AC-20: «Чемпион дня» обоим из пары', (await cnt(`select count(*)::int c from user_badges where user_id = any($1) and code='champion'`, [[P.p1, P.p2]])) === 2);
ok('AC-20: уведомление напарнику — «в паре с p1»', (await db.query(`select text from notifications where user_id=$1 and kind='podium'`, [P.p2])).rows[0]?.text
  === '🥇 1-е место в «Pair Chipper» (RX) в паре с p1! +20 XP');
ok('AC-20: p4 с выключенными уведомлениями — без уведомления о месте', (await cnt(`select count(*)::int c from notifications where user_id=$1 and kind='podium'`, [P.p4])) === 0);
ok('AC-20: повторный запуск итогов ничего не дублирует', (await db.query(`select daily_podium() n`)).rows[0].n === 0);
const ptsP = Object.fromEntries((await db.query(`select * from athlete_points($1, $2::date, $2::date)`, [pg.id, today])).rows.map(r => [r.user_id, r]));
ok(`AC-20: очки напарника p2 = очкам p1 (день 1, блок 1, обогнал 1: ${ptsP[P.p2]?.points})`,
  ptsP[P.p2]?.days === 1 && ptsP[P.p2]?.blocks === 1 && ptsP[P.p2]?.beaten === 1 && ptsP[P.p2]?.points === 20
  && ptsP[P.p1]?.days === 1 && ptsP[P.p1]?.blocks === 1 && ptsP[P.p1]?.beaten === 1 && ptsP[P.p1]?.points === ptsP[P.p2]?.points);
ok('AC-20: напарник p6 обогнала p5 вместе с p7', ptsP[P.p6]?.beaten === 1 && ptsP[P.p5]?.beaten === 0);

// AC-15 / AC-23 / AC-22: кто не может удалить или отвязать общий результат
const fake = 'cccccccc-0000-0000-0000-000000000001';
await expectCode('AC-15: напарник p2 не удаляет общий результат', 'forbidden', as(P.p2, `select delete_result($1)`, [p2Row.id]));
await expectCode('AC-23: атлет зала p3 не удаляет чужой парный результат', 'forbidden', as(P.p3, `select delete_result($1)`, [p1Row.id]));
await expectCode('AC-23: атлет зала p3 не удаляет строку напарника', 'forbidden', as(P.p3, `select delete_result($1)`, [p2Row.id]));
await expectCode('AC-23: атлет зала p3 не отвязывает p2', 'forbidden', as(P.p3, `select unlink_pair_result($1)`, [p2Row.id]));
await expectCode('записавший p1 не «отвязывает» напарника', 'forbidden', as(P.p1, `select unlink_pair_result($1)`, [p2Row.id]));
await expectCode('записавший p1 не отвязывает свою строку', 'forbidden', as(P.p1, `select unlink_pair_result($1)`, [p1Row.id]));
await expectCode('тренер не отвязывает за напарника', 'forbidden', as(P.pc, `select unlink_pair_result($1)`, [p2Row.id]));
await expectCode('AC-22: посторонний не отвязывает', 'forbidden', as(U.out, `select unlink_pair_result($1)`, [p2Row.id]));
await expectCode('AC-22: посторонний не удаляет', 'forbidden', as(U.out, `select delete_result($1)`, [p1Row.id]));
await expectCode('AC-22: атлет другого зала не отвязывает', 'forbidden', as(N.b, `select unlink_pair_result($1)`, [p2Row.id]));
await expectCode('AC-22: атлет другого зала не удаляет', 'forbidden', as(N.b, `select delete_result($1)`, [p2Row.id]));
await expectCode('несуществующий результат — unlink', 'not_found', as(P.p2, `select unlink_pair_result($1)`, [fake]));
await expectCode('несуществующий результат — delete', 'not_found', as(P.p2, `select delete_result($1)`, [fake]));
ok('после отказов обе строки пары на месте', (await cnt(`select count(*)::int c from results where id = any($1)`, [[p1Row.id, p2Row.id]])) === 2);

// AC-16: p2 отвязывается — у него результат и XP за него пропадают, у p1 остаются
const p1BeforeUnlink = await stOf(P.p1), p2BeforeUnlink = await stOf(P.p2);
const p2Back = await cnt(`select coalesce(sum(amount),0)::int c from xp_events where user_id=$1 and ref_id=$2`, [P.p2, p2Row.id]);
await as(P.p2, `select unlink_pair_result($1)`, [p2Row.id]);
const p2AfterUnlink = await stOf(P.p2), p1AfterUnlink = await stOf(P.p1);
ok('AC-16: строки p2 нет', !(await rowOf(P.p2, pw)));
ok(`AC-16: XP p2 −${p2Back}, тренировка и неделя −1`, p2Back > 0 && p2AfterUnlink.xp === p2BeforeUnlink.xp - p2Back
  && p2AfterUnlink.workouts === p2BeforeUnlink.workouts - 1 && p2AfterUnlink.week_workouts === p2BeforeUnlink.week_workouts - 1
  && (await cnt(`select count(*)::int c from xp_events where ref_id=$1`, [p2Row.id])) === 0);
// Бейджи и место дня (итоги уже подведены) — отдельные награды, отвязка их не снимает, как и удаление результата
ok('AC-16: XP p2 вернулся к значению до записи (без учёта бейджей и места дня)', p2AfterUnlink.xp === p2St0.xp
  + (await cnt(`select coalesce(sum(amount),0)::int c from xp_events where user_id=$1 and reason in ('badge','podium') and created_at >= (select created_at from results where id=$2)`, [P.p2, p1Row.id])));
ok('AC-16: у p1 результат, XP и тренировка остались', (await rowOf(P.p1, pw))?.partner_id === null
  && p1AfterUnlink.xp === p1BeforeUnlink.xp && p1AfterUnlink.workouts === p1BeforeUnlink.workouts);
const solo = (await as(P.p1, `select * from wod_leaderboard where wod_id=$1 and user_id=$2`, [pw.id, P.p1])).rows[0];
ok('AC-16: на доске p1 один, «Мужчины»', solo.partner_id === null && solo.partner_name === null && solo.category === 'm');
ok('AC-16: записавшему — уведомление об отвязке', (await db.query(`select text from notifications where user_id=$1 and kind='pair_unlinked'`, [P.p1])).rows[0]?.text
  === 'p2 отвязался от общего результата в «Pair Chipper»');
const p1PostAfter = (await db.query(`select payload from feed_items where result_id=$1 and kind='result'`, [p1Row.id])).rows[0].payload;
ok('AC-16: из поста пары убран напарник', !('partner_name' in p1PostAfter) && !('partner_id' in p1PostAfter) && p1PostAfter.paired === true);
await expectCode('AC-16: повторная отвязка — строки уже нет', 'not_found', as(P.p2, `select unlink_pair_result($1)`, [p2Row.id]));
const p2Again = await plog(P.p2, pw, 'Scaled', 1100);
ok('AC-16: p2 может записать блок заново', p2Again.result_id && p2Again.paired === true);

// AC-17: записавший удаляет общий результат — у обоих
await db.query(`update profiles set notify = true where id = $1`, [P.p4]);
const p3Row = await rowOf(P.p3, pw), p4Row = await rowOf(P.p4, pw);
const p3B = await stOf(P.p3), p4B = await stOf(P.p4);
const p3Back = await cnt(`select coalesce(sum(amount),0)::int c from xp_events where ref_id=$1`, [p3Row.id]);
const p4Back = await cnt(`select coalesce(sum(amount),0)::int c from xp_events where ref_id=$1`, [p4Row.id]);
const counted = async (row) => cnt(`select count(*)::int c from xp_events where ref_id=$1 and reason='workout'`, [row.id]);
const p3Cnt = await counted(p3Row), p4Cnt = await counted(p4Row);
await as(P.p3, `select delete_result($1)`, [p3Row.id]);
const p3A = await stOf(P.p3), p4A = await stOf(P.p4);
ok('AC-17: строк пары p3+p4 нет', !(await rowOf(P.p3, pw)) && !(await rowOf(P.p4, pw)));
ok(`AC-17: XP откатился у обоих (−${p3Back} / −${p4Back})`, p3A.xp === p3B.xp - p3Back && p4A.xp === p4B.xp - p4Back
  && p3A.week_workouts === p3B.week_workouts - p3Cnt && p4A.week_workouts === p4B.week_workouts - p4Cnt
  && p3A.workouts === p3B.workouts - p3Cnt && p4A.workouts === p4B.workouts - p4Cnt);
ok('AC-17: напарнику — уведомление об удалении', (await db.query(`select text from notifications where user_id=$1 and kind='pair_deleted'`, [P.p4])).rows[0]?.text
  === 'p3 удалил ваш общий результат в «Pair Chipper»');
ok('AC-17: пост пары удалён', (await cnt(`select count(*)::int c from feed_items where result_id=$1`, [p3Row.id])) === 0);
ok('AC-17: p4 может записать блок заново', (await plog(P.p4, pw, 'RX', 820, P.p3)).partner_name === 'p3');

// AC-17: тренер удаляет пару по строке напарника — удаляются обе
const p7Row = await rowOf(P.p7, pw);
await as(P.pc, `select delete_result($1)`, [p6Row.id]);
ok('AC-17: тренер удалил пару p7+p6 по строке напарника', !(await rowOf(P.p6, pw)) && !(await rowOf(P.p7, pw))
  && (await cnt(`select count(*)::int c from xp_events where ref_id = any($1)`, [[p6Row.id, p7Row.id]])) === 0);
ok('AC-17: уведомление напарнику — с именем тренера', (await db.query(`select text from notifications where user_id=$1 and kind='pair_deleted'`, [P.p6])).rows[0]?.text
  === 'pc удалил ваш общий результат в «Pair Chipper»');

// Старые вызовы продолжают работать: одна версия каждой функции (без перегрузок),
// позиционный log_result из e2e/stand/seed.mjs и именованный create_wod из publish-day.mjs
const overloads = (await db.query(`select proname, count(*)::int c from pg_proc where pronamespace = 'public'::regnamespace
  and proname in ('create_wod','update_wod','log_result','delete_result','unlink_pair_result','pair_candidates') group by proname`)).rows;
ok('нет перегрузок create_wod / update_wod / log_result / …', overloads.length === 6 && overloads.every(r => r.c === 1));
const pSeed = await mkWod(P.pc, `, p_title => 'Seed-style', p_format => 'for_time', p_score_type => 'time', p_description => 'x', p_time_cap_sec => null, p_benchmark_id => null, p_exercise_id => null, p_rep_max => null, p_kind => 'wod'`);
ok('create_wod с именованными аргументами publish-day.mjs — обычный блок', pSeed.paired === false);
ok('позиционный log_result(wod, scale, score) как в seed.mjs', (await as(P.p5, `select log_result($1, $2, $3) r`, [pSeed.id, 'RX', 600])).rows[0].r.result_id);
