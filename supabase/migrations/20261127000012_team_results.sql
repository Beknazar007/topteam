-- TopTeam: парные результаты («В парах», specs/team-results.md, план specs/team-results.plan.md).
-- Парный результат — две строки results (записавший и напарник) с одинаковыми scale/score/capped:
-- на unique (wod_id, user_id) держится правило «одна пара на блок», а XP, серия, профиль и номинации
-- считаются по строкам пользователя без переделки.
--   строка записавшего: logged_by is null, partner_id = напарник (null — без напарника или он отвязался);
--   строка напарника:   logged_by = записавший, partner_id = записавший, rpe/note = null.
-- Данные прода не переносятся: у старых строк paired = false, partner_id = logged_by = null.

-- ===== Шаг 1: колонки, ограничения, форматирование результата, доска =====
alter table public.wods add column if not exists paired boolean not null default false;

alter table public.results
  add column if not exists partner_id uuid constraint results_partner_id_fkey references public.profiles on delete set null,
  add column if not exists logged_by  uuid constraint results_logged_by_fkey  references public.profiles on delete set null;
alter table public.results drop constraint if exists results_partner_not_self;
alter table public.results add constraint results_partner_not_self check (partner_id is distinct from user_id);
alter table public.results drop constraint if exists results_logged_by_not_self;
alter table public.results add constraint results_logged_by_not_self check (logged_by is distinct from user_id);
create index if not exists results_partner_idx on public.results (partner_id) where partner_id is not null;

-- Текст результата для уведомлений — то же, что formatScore в apps/web/src/lib/format.ts
create or replace function public.format_score(p_type text, p_score numeric, p_capped boolean) returns text
language sql immutable set search_path = public as $$
  select case
    when coalesce(p_capped, false) then 'CAP · ' || trunc(p_score)::bigint || ' повт.'
    when p_type = 'time' then
      case when round(p_score) >= 3600
           then (round(p_score)::bigint / 3600) || ':' || lpad(((round(p_score)::bigint % 3600) / 60)::text, 2, '0')
                || ':' || lpad((round(p_score)::bigint % 60)::text, 2, '0')
           else (round(greatest(p_score, 0))::bigint / 60) || ':' || lpad((round(greatest(p_score, 0))::bigint % 60)::text, 2, '0') end
    when p_type = 'rounds_reps' then
      (trunc(p_score)::bigint / 1000) || ' р.'
      || case when trunc(p_score)::bigint % 1000 > 0 then ' + ' || (trunc(p_score)::bigint % 1000) else '' end
    when p_type = 'reps' then trunc(p_score)::bigint || ' повт.'
    when p_type = 'weight' then
      case when p_score = trunc(p_score) then trunc(p_score)::bigint::text else round(p_score, 1)::text end || ' кг'
    else '✓'
  end
$$;

-- Доска: одна строка на запись (строки напарников скрыты, их данные — в колонках partner_*).
-- Категория: в обычном блоке — пол; в парном — пол пары (m+m → m, f+f → f, m+f → x),
-- у записи без напарника — пол записавшего. Места считаются внутри (блок × уровень × категория);
-- в обычных блоках category = sex, поэтому места не меняются.
-- create or replace: прежние колонки в том же порядке, новые — в конце, гранты сохраняются.
create or replace view public.wod_leaderboard with (security_invoker = true) as
select r.id as result_id, r.wod_id, r.user_id, r.scale, r.score, r.capped, r.is_pr, r.created_at,
       p.display_name, p.avatar_url, p.sex,
       rank() over (
         partition by r.wod_id, r.scale,
           case when not w.paired or r.partner_id is null then p.sex
                when p.sex is null or pp.sex is null then null
                when p.sex = pp.sex then p.sex else 'x' end
         order by r.capped,
                  case when w.score_type = 'time' and not r.capped then r.score end asc,
                  case when w.score_type <> 'time' or r.capped then r.score end desc
       ) as place,
       w.paired,
       r.partner_id,
       pp.display_name as partner_name,
       pp.avatar_url as partner_avatar_url,
       pp.sex as partner_sex,
       pr.id as partner_result_id,
       case when not w.paired or r.partner_id is null then p.sex
            when p.sex is null or pp.sex is null then null
            when p.sex = pp.sex then p.sex else 'x' end as category
from public.results r
join public.wods w on w.id = r.wod_id
join public.profiles p on p.id = r.user_id
left join public.profiles pp on pp.id = r.partner_id
left join public.results pr on pr.wod_id = r.wod_id and pr.user_id = r.partner_id and pr.logged_by = r.user_id
where not r.hidden and r.logged_by is null;

-- ===== Шаг 2: игровая часть записи и удаления результата — во внутренних функциях =====
-- Перенесено из log_result / delete_result (20261119000010_week_plan.sql) один в один, чтобы вызывать
-- для каждого из пары. Отличие одно: личный рекорд (PR, «Первый замер») не считается в парном блоке —
-- там сделана половина работы (спека, «Принятые решения» п. 7).

-- XP, серия, PR, бейджи и уровень за уже вставленную строку r пользователя p_user.
create or replace function public.apply_result_game(p_user uuid, r public.results, w public.wods) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := p_user;
  today date := bishkek_today();
  prof profiles;
  s user_stats;
  old_pr personal_records;
  items jsonb := '[]';
  total int;
  counted boolean;
  same_day boolean;
  v_pr_key text;
  is_pr boolean := false;
  baseline boolean := false;
  old_score numeric;
  streak_up boolean := false;
  lvl_before int;
  lvl_after int;
  xp_now int;
  badges_got jsonb;
begin
  perform roll_week(uid);
  select * into s from user_stats where user_id = uid for update;
  select * into prof from profiles where id = uid;
  lvl_before := level_for_xp(s.xp);

  -- Один тренировочный день = одна тренировка (блоки дня: Сила, WOD…), плюс дневной лимит тренировок
  same_day := exists (select 1 from results r2 join wods w2 on w2.id = r2.wod_id
                      where r2.user_id = uid and r2.id <> r.id and w2.gym_id = w.gym_id and w2.wod_date = w.wod_date);
  counted := not same_day and (select count(*) from xp_events
              where user_id = uid and reason = 'workout' and bishkek_date(created_at) = today) < cfg('xp.workout_daily_limit');
  if counted then
    items := items || jsonb_build_object('reason', 'workout', 'label', 'Тренировка', 'amount', cfg('xp.workout'));
    items := items || jsonb_build_object('reason', 'scale', 'label', r.scale, 'amount', cfg('xp.scale_' || lower(r.scale)));
  elsif same_day then
    items := items || jsonb_build_object('reason', 'block', 'label', 'Ещё блок дня', 'amount', cfg('xp.extra_block'));
  end if;
  if (counted or same_day) and w.benchmark_id is not null then
    items := items || jsonb_build_object('reason', 'benchmark', 'label', 'Бенчмарк', 'amount', cfg('xp.benchmark'));
  end if;

  -- Личный рекорд: бенчмарк + уровень, или упражнение + NRM. Капнутые и парные результаты не участвуют.
  if not r.capped and not w.paired then
    v_pr_key := case
      when w.benchmark_id is not null then 'b:' || w.benchmark_id || ':' || r.scale
      when w.exercise_id is not null and w.score_type = 'weight' then 'e:' || w.exercise_id || ':' || w.rep_max
    end;
  end if;
  if v_pr_key is not null then
    select * into old_pr from personal_records where user_id = uid and personal_records.pr_key = v_pr_key for update;
    if not found then
      insert into personal_records (user_id, pr_key, result_id, score, achieved_at) values (uid, v_pr_key, r.id, r.score, now());
      baseline := true;
      items := items || jsonb_build_object('reason', 'baseline', 'label', 'Первый замер', 'amount', cfg('xp.baseline'));
    elsif (w.score_type = 'time' and r.score < old_pr.score) or (w.score_type <> 'time' and r.score > old_pr.score) then
      is_pr := true;
      old_score := old_pr.score;
      update personal_records set result_id = r.id, score = r.score, achieved_at = now()
      where user_id = uid and personal_records.pr_key = v_pr_key;
      update results set is_pr = true where id = r.id;
      if (select count(*) from xp_events where user_id = uid and reason = 'pr'
          and bishkek_date(created_at) = today) < cfg('xp.pr_daily_limit') then
        items := items || jsonb_build_object('reason', 'pr', 'label', 'Личный рекорд', 'amount', cfg('xp.pr'));
      end if;
      s.pr_count := s.pr_count + 1;
    end if;
  end if;

  -- Недельная серия
  if counted then
    s.workouts := s.workouts + 1;
    s.week_workouts := s.week_workouts + 1;
    if s.week_workouts = prof.week_goal then
      s.streak_weeks := s.streak_weeks + 1;
      s.best_streak := greatest(s.best_streak, s.streak_weeks);
      streak_up := true;
      if s.streak_weeks % cfg('streak.freeze_every') = 0 then
        s.freezes := least(s.freezes + 1, cfg('streak.freeze_max'));
      end if;
    end if;
    if s.streak_weeks > 0 then
      items := items || jsonb_build_object('reason', 'streak', 'label', 'Серия ×' || s.streak_weeks,
        'amount', least(cfg('xp.streak_per_week') * s.streak_weeks, cfg('xp.streak_max')));
    end if;
  end if;

  insert into xp_events (user_id, reason, amount, ref_id)
  select uid, i->>'reason', (i->>'amount')::int, r.id::text
  from jsonb_array_elements(items) i where (i->>'amount')::int > 0;
  select coalesce(sum((i->>'amount')::int), 0) into total from jsonb_array_elements(items) i;

  update user_stats set
    xp = xp + total, workouts = s.workouts, week_workouts = s.week_workouts, streak_weeks = s.streak_weeks,
    best_streak = s.best_streak, freezes = s.freezes, pr_count = s.pr_count
  where user_id = uid;

  -- Пост результата ставит вызывающий (до этой функции, чтобы порядок постов в ленте остался прежним)
  if streak_up then
    insert into feed_items (gym_id, user_id, kind, payload)
    values (w.gym_id, uid, 'streak', jsonb_build_object('weeks', s.streak_weeks));
  end if;

  badges_got := check_badges(uid, w.gym_id); -- начисляет XP за бейджи сама

  select xp into xp_now from user_stats where user_id = uid;
  lvl_after := level_for_xp(xp_now);
  update user_stats set level = lvl_after where user_id = uid;
  if lvl_after > lvl_before then
    insert into feed_items (gym_id, user_id, kind, payload)
    values (w.gym_id, uid, 'level', jsonb_build_object('level', lvl_after));
  end if;

  return jsonb_build_object(
    'items', items, 'total', total, 'is_pr', is_pr, 'baseline', baseline, 'old_score', old_score,
    'xp', xp_now, 'level_before', lvl_before, 'level_after', lvl_after,
    'streak', s.streak_weeks, 'streak_up', streak_up, 'week_workouts', s.week_workouts, 'week_goal', prof.week_goal,
    'badges', badges_got);
end $$;

-- Откатить XP и счётчики за результат r (строку не удаляет, PR не восстанавливает).
create or replace function public.revert_result_game(r public.results, w public.wods) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_back int;
  v_counted boolean;
begin
  perform 1 from user_stats where user_id = r.user_id for update;
  select coalesce(sum(amount), 0), bool_or(reason = 'workout') into v_back, v_counted
  from xp_events where user_id = r.user_id and ref_id = r.id::text
    and reason in ('workout','scale','benchmark','baseline','pr','streak','block');
  delete from xp_events where user_id = r.user_id and ref_id = r.id::text
    and reason in ('workout','scale','benchmark','baseline','pr','streak','block');

  update user_stats set
    xp = greatest(xp - v_back, 0),
    level = level_for_xp(greatest(xp - v_back, 0)),
    workouts = greatest(workouts - (coalesce(v_counted, false))::int, 0),
    week_workouts = case when coalesce(v_counted, false) and week_start = bishkek_week_start()
                          and bishkek_date(r.created_at) >= week_start
                         then greatest(week_workouts - 1, 0) else week_workouts end,
    pr_count = greatest(pr_count - r.is_pr::int, 0)
  where user_id = r.user_id;
end $$;

revoke execute on function public.format_score(text, numeric, boolean) from public, anon, authenticated;
revoke execute on function public.apply_result_game(uuid, public.results, public.wods) from public, anon, authenticated;
revoke execute on function public.revert_result_game(public.results, public.wods) from public, anon, authenticated;

-- Запись результата. Игра (XP, серия, PR, бейджи) — в apply_result_game, для каждого из пары.
-- p_partner — напарник в парном блоке (null — без напарника). Сигнатура меняется: старую удаляем,
-- чтобы вызовы с именованными аргументами не стали неоднозначными.
drop function if exists public.log_result(uuid, text, numeric, boolean, int, text);
create or replace function public.log_result(
  p_wod uuid,
  p_scale text,
  p_score numeric,
  p_capped boolean default false,
  p_rpe int default null,
  p_note text default null,
  p_partner uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := bishkek_today();
  w wods;
  prof profiles;
  partner profiles;
  r results;
  pr results;
  g jsonb;
  v_feed bigint;
  v_place int;
  u uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select * into w from wods where id = p_wod;
  if not found or not is_gym_member(w.gym_id) then raise exception 'wod_not_found'; end if;
  if w.wod_date > today or w.wod_date < today - cfg('result.max_age_days') then raise exception 'wod_closed'; end if;
  if w.kind in ('warmup','cooldown') then raise exception 'not_loggable'; end if;
  if p_scale is null or p_scale not in ('RX','Scaled','Beginner') then raise exception 'invalid_scale'; end if;

  p_capped := coalesce(p_capped, false) and w.score_type = 'time';
  if w.score_type = 'none' then p_score := 1; end if;
  if p_score is null or p_score < 0
     or (w.score_type <> 'weight' and p_score <> trunc(p_score))
     or (w.score_type = 'time' and not p_capped and (p_score < 1 or p_score > 10800))
     or (w.score_type = 'time' and p_capped and p_score > 10000)
     or (w.score_type = 'weight' and (p_score <= 0 or p_score > 400))
     or (w.score_type = 'reps' and p_score > 10000)
     or (w.score_type = 'rounds_reps' and (p_score <= 0 or p_score > 999999))
  then raise exception 'invalid_score'; end if;
  if p_rpe is not null and (p_rpe < 1 or p_rpe > 10) then raise exception 'invalid_rpe'; end if;

  -- Напарник: только в парном блоке, не сам атлет и только участник зала этого блока (AC-12, AC-13, AC-22)
  if p_partner is not null then
    if not w.paired or p_partner = uid then raise exception 'invalid_partner'; end if;
    select * into partner from profiles where id = p_partner;
    if not found or not exists (select 1 from gym_members where gym_id = w.gym_id and user_id = p_partner) then
      raise exception 'invalid_partner';
    end if;
  end if;
  select * into prof from profiles where id = uid;

  -- Понятные ошибки заранее; гонку (двое записывают одного напарника одновременно) ловит unique (wod_id, user_id) ниже
  if exists (select 1 from results where wod_id = p_wod and user_id = uid) then raise exception 'already_logged'; end if;
  if p_partner is not null and exists (select 1 from results where wod_id = p_wod and user_id = p_partner) then
    raise exception 'partner_already_logged';
  end if;

  -- Строки вставляем в порядке возрастания user_id: два встречных запроса (А записывает Б, Б записывает А)
  -- ждут друг друга на одной и той же строке, а не блокируют взаимно; второй получит понятную ошибку.
  -- Любая ошибка откатывает всю транзакцию — ни у кого ничего не сохраняется (AC-11).
  for u in select x from unnest(array[uid, p_partner]) x where x is not null order by x loop
    if u = uid then
      begin
        insert into results (wod_id, user_id, scale, score, capped, rpe, note, partner_id)
        values (p_wod, uid, p_scale, p_score, p_capped, p_rpe, nullif(left(trim(coalesce(p_note, '')), 500), ''), p_partner)
        returning * into r;
      exception when unique_violation then
        raise exception 'already_logged';
      end;
    else
      begin
        insert into results (wod_id, user_id, scale, score, capped, partner_id, logged_by)
        values (p_wod, p_partner, p_scale, p_score, p_capped, uid, uid)
        returning * into pr;
      exception when unique_violation then
        raise exception 'partner_already_logged';
      end;
    end if;
  end loop;

  -- Пост результата — один, от записавшего; ставится до игры, как раньше (результат, затем серия/бейджи/уровень)
  insert into feed_items (gym_id, user_id, kind, result_id, payload)
  values (w.gym_id, uid, 'result', r.id, jsonb_build_object(
    'wod_id', w.id, 'title', w.title, 'score_type', w.score_type, 'score', p_score, 'capped', p_capped,
    'scale', p_scale, 'is_pr', false, 'old_score', null)
    || case when w.paired then jsonb_build_object('paired', true, 'partner_id', p_partner, 'partner_name', partner.display_name)
            else '{}'::jsonb end)
  returning id into v_feed;

  -- Игра — каждому из пары, в том же порядке user_id (блокировки user_stats в одном порядке)
  for u in select x from unnest(array[uid, p_partner]) x where x is not null order by x loop
    if u = uid then g := apply_result_game(uid, r, w);
    else perform apply_result_game(p_partner, pr, w);
    end if;
  end loop;

  if (g->>'is_pr')::boolean then
    update feed_items set payload = payload || jsonb_build_object('is_pr', true, 'old_score', g->'old_score')
    where id = v_feed;
  end if;

  -- Напарнику — уведомление в Telegram (AC-14)
  if p_partner is not null and partner.notify then
    insert into notifications (user_id, kind, text, ref)
    values (p_partner, 'pair_logged',
            '🤝 ' || prof.display_name || ' записал ваш общий результат в «' || w.title || '»: '
            || format_score(w.score_type, p_score, p_capped) || ' (' || p_scale
            || '). Не тренировались вместе — нажмите «Отвязаться» в приложении',
            'pair:' || r.id);
  end if;

  select place into v_place from wod_leaderboard where result_id = r.id;

  return jsonb_build_object(
    'result_id', r.id, 'score', p_score, 'score_type', w.score_type, 'capped', p_capped, 'scale', p_scale,
    'is_pr', g->'is_pr', 'baseline', g->'baseline', 'old_score', g->'old_score', 'place', v_place,
    'xp_items', g->'items', 'xp_total', g->'total', 'badges', g->'badges',
    'xp', g->'xp', 'level_before', g->'level_before', 'level_after', g->'level_after',
    'streak', g->'streak', 'streak_up', g->'streak_up', 'week_workouts', g->'week_workouts', 'week_goal', g->'week_goal',
    'paired', w.paired, 'partner_id', p_partner, 'partner_name', partner.display_name);
end $$;

-- Удаление результата: автор (исправить и перезаписать) или тренер/владелец (ошибочный результат).
-- Общий результат пары удаляет записавший или тренер — у обоих (AC-17); напарник может только отвязаться
-- (unlink_pair_result), удалить общий результат он не может (AC-15). Тренер может передать строку любого из пары.
-- Строки пары блокируются всегда в одном порядке — сначала строка записавшего, затем напарника
-- (так же в unlink_pair_result), чтобы встречные удаление и отвязка не блокировали друг друга.
create or replace function public.delete_result(p_result uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r results;
  pr results;
  w wods;
  v_target uuid;
  v_key text;
  best record;
  v_name text;
begin
  select * into r from results where id = p_result;
  if not found then raise exception 'not_found'; end if;
  select * into w from wods where id = r.wod_id;
  if r.logged_by is not null then
    if not has_gym_role(w.gym_id, array['coach','owner']) then raise exception 'forbidden'; end if;
    select id into v_target from results where wod_id = r.wod_id and user_id = r.logged_by;
  else
    if r.user_id is distinct from auth.uid() and not has_gym_role(w.gym_id, array['coach','owner']) then
      raise exception 'forbidden';
    end if;
    v_target := r.id;
  end if;

  select * into r from results where id = v_target for update;
  if not found then raise exception 'not_found'; end if;
  if r.partner_id is not null then
    select * into pr from results where wod_id = r.wod_id and user_id = r.partner_id and logged_by = r.user_id for update;
  end if;

  if pr.id is not null then
    -- Пара: откат у обоих, блокировки user_stats в порядке user_id (как в log_result)
    perform 1 from user_stats where user_id in (r.user_id, pr.user_id) order by user_id for update;
    perform revert_result_game(r, w);
    perform revert_result_game(pr, w);
    delete from results where id = pr.id;
    delete from results where id = r.id; -- каскадом: пост ленты пары
    if (select notify from profiles where id = pr.user_id) then
      select display_name into v_name from profiles where id = auth.uid();
      insert into notifications (user_id, kind, text, ref)
      values (pr.user_id, 'pair_deleted',
              coalesce(v_name, 'Тренер') || ' удалил ваш общий результат в «' || w.title || '»', 'pair_deleted:' || r.id);
    end if;
    return; -- парный блок рекордов не даёт — восстанавливать нечего
  end if;

  perform revert_result_game(r, w);

  if not r.capped and not w.paired then
    v_key := case
      when w.benchmark_id is not null then 'b:' || w.benchmark_id || ':' || r.scale
      when w.exercise_id is not null and w.score_type = 'weight' then 'e:' || w.exercise_id || ':' || w.rep_max
    end;
  end if;

  delete from results where id = r.id; -- каскадом: посты ленты, PR со ссылкой на результат

  -- Лучший оставшийся PR — только из личных результатов (парные рекордом не считаются)
  if v_key is not null and not exists (select 1 from personal_records where user_id = r.user_id and pr_key = v_key) then
    select r2.id, r2.score, r2.created_at into best
    from results r2 join wods w2 on w2.id = r2.wod_id
    where r2.user_id = r.user_id and not r2.capped and not w2.paired
      and (case when w.benchmark_id is not null
                then w2.benchmark_id = w.benchmark_id and r2.scale = r.scale
                else w2.exercise_id = w.exercise_id and w2.rep_max = w.rep_max and w2.score_type = 'weight' end)
    order by case when w.score_type = 'time' then r2.score end asc,
             case when w.score_type <> 'time' then r2.score end desc,
             r2.created_at
    limit 1;
    if best.id is not null then
      insert into personal_records (user_id, pr_key, result_id, score, achieved_at)
      values (r.user_id, v_key, best.id, best.score, best.created_at);
    end if;
  end if;
end $$;

-- ===== Шаг 3: отметка блока «В парах» =====
-- Сигнатуры меняются: старые версии удаляем, иначе появятся перегрузки и вызовы с именованными
-- аргументами (фронтенд, publish-day.mjs, e2e/stand/seed.mjs) станут неоднозначными.
drop function if exists public.create_wod(uuid, date, text, text, text, text, int, int, int, int, text, text, boolean);
create or replace function public.create_wod(
  p_gym uuid,
  p_date date,
  p_title text default null,
  p_format text default null,
  p_score_type text default null,
  p_description text default null,
  p_time_cap_sec int default null,
  p_benchmark_id int default null,
  p_exercise_id int default null,
  p_rep_max int default null,
  p_coach_note text default null,
  p_kind text default null,
  p_show_early boolean default null,
  p_paired boolean default false
) returns public.wods
language plpgsql security definer set search_path = public as $$
declare
  bm benchmarks;
  w wods;
  v_kind text;
begin
  if not has_gym_role(p_gym, array['coach','owner']) then raise exception 'forbidden'; end if;
  if p_date < bishkek_today() - 14 or p_date > bishkek_today() + 60 then raise exception 'invalid_date'; end if;

  if p_benchmark_id is not null then
    select * into bm from benchmarks where id = p_benchmark_id;
    if not found then raise exception 'invalid_benchmark'; end if;
  end if;
  v_kind := coalesce(p_kind, case when coalesce(p_format, bm.format) = 'max_weight' then 'strength' else 'wod' end);
  if v_kind not in ('warmup','skill','strength','wod','accessory','cooldown') then raise exception 'invalid_kind'; end if;
  -- В разминку и заминку результаты не пишутся — парной она быть не может
  if coalesce(p_paired, false) and v_kind in ('warmup','cooldown') then raise exception 'invalid_paired'; end if;

  insert into wods (gym_id, wod_date, title, format, score_type, description, time_cap_sec,
                    benchmark_id, exercise_id, rep_max, coach_note, created_by, kind, position, show_early, paired)
  values (
    p_gym, p_date,
    coalesce(nullif(trim(p_title), ''), bm.name),
    coalesce(p_format, bm.format),
    coalesce(p_score_type, bm.score_type, case when p_format = 'max_weight' then 'weight' end),
    coalesce(nullif(trim(p_description), ''), bm.description, ''),
    coalesce(p_time_cap_sec, bm.time_cap_sec),
    p_benchmark_id, p_exercise_id, p_rep_max, nullif(trim(p_coach_note), ''), auth.uid(),
    v_kind,
    (select coalesce(max(position) + 1, 0) from wods where gym_id = p_gym and wod_date = p_date),
    coalesce(p_show_early, (select bool_or(show_early) from wods where gym_id = p_gym and wod_date = p_date), false),
    coalesce(p_paired, false)
  )
  returning * into w;
  return w;
end $$;

-- p_paired = null — не менять. Режим нельзя переключить, когда в блоке уже есть результаты:
-- личные и парные строки устроены по-разному (AC-2).
drop function if exists public.update_wod(uuid, text, text, text, int, text);
create or replace function public.update_wod(
  p_wod uuid, p_title text, p_description text, p_coach_note text, p_time_cap_sec int, p_kind text,
  p_paired boolean default null
) returns public.wods
language plpgsql security definer set search_path = public as $$
declare
  w wods;
begin
  select * into w from wods where id = p_wod;
  if not found then raise exception 'wod_not_found'; end if;
  if not has_gym_role(w.gym_id, array['coach','owner']) then raise exception 'forbidden'; end if;
  if coalesce(p_kind, w.kind) not in ('warmup','skill','strength','wod','accessory','cooldown') then raise exception 'invalid_kind'; end if;
  if coalesce(p_kind, w.kind) in ('warmup','cooldown') and exists (select 1 from results where wod_id = p_wod) then
    raise exception 'wod_has_results';
  end if;
  if p_paired is not null and p_paired <> w.paired and exists (select 1 from results where wod_id = p_wod) then
    raise exception 'paired_locked';
  end if;
  if coalesce(p_paired, w.paired) and coalesce(p_kind, w.kind) in ('warmup','cooldown') then
    raise exception 'invalid_paired';
  end if;
  update wods set
    title = coalesce(nullif(trim(p_title), ''), title),
    description = coalesce(p_description, ''),
    coach_note = nullif(trim(coalesce(p_coach_note, '')), ''),
    time_cap_sec = p_time_cap_sec,
    kind = coalesce(p_kind, kind),
    paired = coalesce(p_paired, paired)
  where id = p_wod returning * into w;
  return w;
end $$;

-- Скопировать неделю: + отметка «В парах»
create or replace function public.copy_week(p_gym uuid, p_from date, p_to date) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int := 0;
  k int;
  c int;
begin
  if not has_gym_role(p_gym, array['coach','owner']) then raise exception 'forbidden'; end if;
  if p_to < bishkek_week_start() - 7 or p_to > bishkek_today() + 60 or p_from = p_to then raise exception 'invalid_date'; end if;
  for k in 0..6 loop
    continue when exists (select 1 from wods where gym_id = p_gym and wod_date = p_to + k);
    insert into wods (gym_id, wod_date, title, format, score_type, description, time_cap_sec,
                      benchmark_id, exercise_id, rep_max, coach_note, created_by, kind, position, show_early, paired)
    select gym_id, p_to + k, title, format, score_type, description, time_cap_sec,
           benchmark_id, exercise_id, rep_max, coach_note, auth.uid(), kind, position, false, paired
    from wods where gym_id = p_gym and wod_date = p_from + k;
    get diagnostics c = row_count;
    n := n + c;
  end loop;
  return n;
end $$;

revoke execute on function public.create_wod(uuid, date, text, text, text, text, int, int, int, int, text, text, boolean, boolean) from public, anon;
revoke execute on function public.update_wod(uuid, text, text, text, int, text, boolean) from public, anon;
grant execute on function public.create_wod(uuid, date, text, text, text, text, int, int, int, int, text, text, boolean, boolean) to authenticated;
grant execute on function public.update_wod(uuid, text, text, text, int, text, boolean) to authenticated;

-- ===== Шаг 4: парная запись — кандидаты в напарники, бейджи =====
revoke execute on function public.log_result(uuid, text, numeric, boolean, int, text, uuid) from public, anon;
grant execute on function public.log_result(uuid, text, numeric, boolean, int, text, uuid) to authenticated;

-- Кого можно выбрать напарником: все участники зала блока, кроме вызывающего.
-- logged = у человека уже есть результат в блоке (в шторке — неактивен, «уже записан»). Сначала свободные.
create or replace function public.pair_candidates(p_wod uuid)
returns table (user_id uuid, display_name text, avatar_url text, sex text, logged boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  w wods;
begin
  select * into w from wods where id = p_wod;
  -- Как в log_result: постороннему и атлету другого зала блок «не найден» (AC-22)
  if not found or not is_gym_member(w.gym_id) then raise exception 'wod_not_found'; end if;
  return query
  select p.id, p.display_name, p.avatar_url, p.sex,
         exists (select 1 from results r where r.wod_id = p_wod and r.user_id = p.id) as logged
  from gym_members m join profiles p on p.id = m.user_id
  where m.gym_id = w.gym_id and m.user_id <> auth.uid()
  order by 5, p.display_name;
end $$;
revoke execute on function public.pair_candidates(uuid) from public, anon;
grant execute on function public.pair_candidates(uuid) to authenticated;

-- Бейджи: за конкретный бенчмарк (Fran, Murph, первый Hero, «Девушки») и «Переход на RX»
-- парный результат не засчитывается — сделана половина работы. Бейджи за тренировки и серию — как раньше.
create or replace function public.check_badges(p_user uuid, p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s user_stats;
  got jsonb := '[]';
  c text;
  cond boolean;
begin
  select * into s from user_stats where user_id = p_user;
  for c, cond in
    select t.code, t.ok from (values
      ('first_result', s.workouts >= 1),
      ('workouts_10',  s.workouts >= 10),
      ('workouts_50',  s.workouts >= 50),
      ('workouts_100', s.workouts >= 100),
      ('first_pr',     s.pr_count >= 1),
      ('prs_10',       s.pr_count >= 10),
      ('streak_4',     s.streak_weeks >= 4),
      ('streak_12',    s.streak_weeks >= 12),
      ('streak_26',    s.streak_weeks >= 26),
      ('fires_given_50', s.fires_given >= 50),
      ('fires_got_100',  s.fires_received >= 100),
      ('double_pr', (select count(*) from results
                     where user_id = p_user and is_pr and bishkek_date(created_at) = bishkek_today()) >= 2),
      ('fran', exists (select 1 from results r join wods w on w.id = r.wod_id join benchmarks b on b.id = w.benchmark_id
                       where r.user_id = p_user and b.name = 'Fran' and not w.paired)),
      ('murph', exists (select 1 from results r join wods w on w.id = r.wod_id join benchmarks b on b.id = w.benchmark_id
                        where r.user_id = p_user and b.name = 'Murph' and not w.paired)),
      ('first_hero', exists (select 1 from results r join wods w on w.id = r.wod_id join benchmarks b on b.id = w.benchmark_id
                             where r.user_id = p_user and b.category = 'hero' and not w.paired)),
      ('girls_5', (select count(distinct w.benchmark_id) from results r join wods w on w.id = r.wod_id
                   join benchmarks b on b.id = w.benchmark_id where r.user_id = p_user and b.category = 'girl' and not w.paired) >= 5),
      ('rx_upgrade', (select count(*) from results r join wods w on w.id = r.wod_id
                      where r.user_id = p_user and r.scale = 'Scaled' and not w.paired
                        and r.created_at < (select min(r2.created_at) from results r2 join wods w2 on w2.id = r2.wod_id
                                            where r2.user_id = p_user and r2.scale = 'RX' and not w2.paired)) >= 5)
    ) as t(code, ok)
  loop
    if cond and award_badge(p_user, c, p_gym) then
      got := got || (select jsonb_build_object('code', code, 'name', name, 'emoji', emoji, 'rarity', rarity,
                                               'xp', cfg('xp.badge_r' || rarity))
                     from badges where code = c);
    end if;
  end loop;
  if jsonb_array_length(got) > 0 then
    update user_stats set level = level_for_xp(xp) where user_id = p_user;
  end if;
  return got;
end $$;
revoke execute on function public.check_badges(uuid, uuid) from public, anon, authenticated;

-- ===== Шаг 5: отвязка напарника =====
-- Напарник убирает общий результат у себя (AC-16): у него откатываются XP и тренировка, строка удаляется;
-- у записавшего результат, XP и серия остаются (он тренировался), на доске — «<Имя> (без напарника)».
-- Право — только у самого напарника (user_id = auth.uid()), а не по роли: тренер удаляет через delete_result.
create or replace function public.unlink_pair_result(p_result uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r results;
  lr results;
  w wods;
  v_name text;
begin
  select * into r from results where id = p_result;
  if not found then raise exception 'not_found'; end if;
  if r.user_id is distinct from auth.uid() or r.logged_by is null then raise exception 'forbidden'; end if;
  select * into w from wods where id = r.wod_id;

  -- Порядок блокировок как в delete_result: строка записавшего, затем строка напарника
  select * into lr from results where wod_id = r.wod_id and user_id = r.logged_by for update;
  select * into r from results where id = p_result for update;
  if not found then raise exception 'not_found'; end if; -- записавший успел удалить общий результат

  perform revert_result_game(r, w);
  delete from results where id = r.id;
  if lr.id is not null then
    update results set partner_id = null where id = lr.id;
    -- Пост пары остаётся у записавшего (с 🔥 и комментариями), но уже без напарника
    update feed_items set payload = payload - 'partner_id' - 'partner_name' where result_id = lr.id and kind = 'result';
    select display_name into v_name from profiles where id = r.user_id;
    if (select notify from profiles where id = lr.user_id) then
      insert into notifications (user_id, kind, text, ref)
      values (lr.user_id, 'pair_unlinked', v_name || ' отвязался от общего результата в «' || w.title || '»', 'pair_unlinked:' || r.id);
    end if;
  end if;
end $$;
revoke execute on function public.unlink_pair_result(uuid) from public, anon;
grant execute on function public.unlink_pair_result(uuid) to authenticated;

-- ===== Шаг 6: итоги дня и очки номинаций — обоим партнёрам =====
-- Доска = блок × уровень × категория (в обычных блоках категория = пол, поведение прежнее).
-- Размер доски — число записей (пар); место записи получают оба: записавший и напарник (partner_result_id).
create or replace function public.daily_podium(p_date date default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  d date := coalesce(p_date, bishkek_today());
  x record;
  n int := 0;
  amt int;
  v_ref text;
begin
  for x in
    select b.wod_id, b.scale, b.category, b.place, b.gym_id, b.title, u.uid as user_id,
           case when u.uid = b.user_id then b.partner_name else b.display_name end as mate
    from (
      select lb.user_id, lb.wod_id, lb.scale, lb.category, lb.place, lb.partner_result_id, lb.partner_name, lb.display_name,
             w.gym_id, w.title,
             count(*) over (partition by lb.wod_id, lb.scale, lb.category) as board_size
      from wod_leaderboard lb join wods w on w.id = lb.wod_id
      where w.wod_date = d and w.score_type <> 'none'
    ) b
    left join results pr on pr.id = b.partner_result_id
    cross join lateral unnest(array[b.user_id, pr.user_id]) as u(uid)
    where b.place <= 3 and b.board_size >= 2 and u.uid is not null
  loop
    v_ref := 'podium:' || x.wod_id || ':' || x.scale || ':' || coalesce(x.category, '-');
    continue when exists (select 1 from xp_events where user_id = x.user_id and reason = 'podium' and ref_id = v_ref);

    amt := cfg('xp.podium_' || x.place);
    insert into xp_events (user_id, reason, amount, ref_id) values (x.user_id, 'podium', amt, v_ref);
    update user_stats set xp = xp + amt, podiums = podiums + 1, wins = wins + (x.place = 1)::int
    where user_id = x.user_id;
    perform award_badge(x.user_id, 'podium', x.gym_id);
    if x.place = 1 then perform award_badge(x.user_id, 'champion', x.gym_id); end if;
    update user_stats set level = level_for_xp(xp) where user_id = x.user_id;

    if (select notify from profiles where id = x.user_id) then
      insert into notifications (user_id, kind, text, ref)
      values (x.user_id, 'podium',
              (array['🥇','🥈','🥉'])[x.place] || ' ' || x.place || '-е место в «' || x.title || '» (' || x.scale || ')'
              || coalesce(' в паре с ' || x.mate, '') || '! +' || amt || ' XP',
              v_ref);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Очки атлетов: места считаются внутри категории; напарник получает то же «обогнал(а)», что и запись пары,
-- а день и «+5 за результат в блоке» — по своей строке results (AC-20).
create or replace function public.athlete_points(p_gym uuid, p_from date, p_to date)
returns table (user_id uuid, sex text, days int, blocks int, prs int, beaten int, points int)
language sql stable security definer set search_path = public as $$
  with ranked as (
    select lb.result_id, lb.partner_result_id,
           (count(*) over (partition by lb.wod_id, lb.scale, lb.category)
            - count(*) over (partition by lb.wod_id, lb.scale, lb.category order by lb.place))::int as beaten
    from wod_leaderboard lb join wods w on w.id = lb.wod_id
    where w.gym_id = p_gym and w.wod_date between p_from and p_to
      and w.score_type <> 'none' and w.kind not in ('warmup','cooldown')
  ),
  ranked_all as (
    select result_id, beaten from ranked
    union all
    select partner_result_id, beaten from ranked where partner_result_id is not null
  ),
  res as (
    select r.id, r.user_id, r.is_pr, w.wod_date
    from results r join wods w on w.id = r.wod_id
    where w.gym_id = p_gym and w.wod_date between p_from and p_to and not r.hidden
  )
  select p.id, p.sex,
         count(distinct res.wod_date)::int,
         count(res.id)::int,
         (count(*) filter (where res.is_pr))::int,
         coalesce(sum(rk.beaten), 0)::int,
         (10 * count(distinct res.wod_date) + 5 * count(rk.result_id)
          + 5 * coalesce(sum(rk.beaten), 0) + 5 * count(*) filter (where res.is_pr))::int
  from res
  join profiles p on p.id = res.user_id
  left join ranked_all rk on rk.result_id = res.id
  group by p.id, p.sex
$$;
revoke execute on function public.daily_podium(date) from public, anon, authenticated;
revoke execute on function public.athlete_points(uuid, date, date) from public, anon, authenticated;
