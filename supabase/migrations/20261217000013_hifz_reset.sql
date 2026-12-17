-- Kazyk · Хифз, этап 0: снос CrossFit, роли owner / ustaz / student, группа (бывший зал).
-- План: specs/hifz.plan.md, «Этап 0». Данные пользователей (auth.users, profiles, gyms, gym_members)
-- миграция не удаляет: это делает отдельный скрипт wipe-legacy.mjs после «да» человека (решение 10 спеки).
-- Таблицы gyms / gym_members не переименовываются: на них завязаны вход, бот и RLS; «группа» — только в интерфейсе.

-- ===== 1. pg_cron: снять задания CrossFit =====
-- В PGlite (тесты) расширения нет — блок пропускается. Обращение к cron.job — через execute,
-- чтобы функция не требовала схемы cron при разборе.
do $do$
declare
  j text;
  found_job boolean;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  foreach j in array array['topteam-daily-podium','topteam-close-weeks','topteam-streak-reminders',
                           'topteam-notify-today','topteam-nominations'] loop
    execute 'select exists (select 1 from cron.job where jobname = $1)' into found_job using j;
    if found_job then
      execute 'select cron.unschedule($1)' using j;
    end if;
  end loop;
  -- topteam-notify-send и topteam-cleanup остаются: очередь уведомлений нужна напоминаниям хифза.
end
$do$;

-- ===== 2. Очередь: старые CrossFit-уведомления не досылаются (строки не удаляем) =====
update public.notifications set sent_at = now(), error = 'legacy_skipped' where sent_at is null;

-- ===== 3–4. Триггеры, представление, таблицы CrossFit =====
drop trigger if exists profiles_done on public.profiles;
drop trigger if exists profiles_create_stats on public.profiles;
drop view if exists public.wod_leaderboard;
drop table if exists
  public.user_badges, public.badges, public.xp_events, public.user_stats, public.game_config,
  public.comments, public.fires, public.feed_items, public.nominations, public.nomination_types,
  public.personal_records, public.results, public.wods, public.benchmarks, public.exercises
  cascade;

-- ===== 5. Функции CrossFit — все перегрузки =====
-- Часть функций с параметрами-типами снесённых таблиц (feed_item_label, apply_result_game …)
-- уже ушла каскадом; цикл удаляет то, что осталось. create_gym / join_gym заменяются create_group / join_group.
-- shares_gym_with нет в списке плана: после замены политики profiles (ниже) она не используется — удаляется в конце.
do $do$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (array[
      'tg_profiles_create_stats','tg_profiles_done','wod_gym','feed_item_gym','cfg','level_for_xp','format_score',
      'award_badge','roll_week','check_badges','grant_daily_xp','apply_result_game','revert_result_game',
      'create_wod','update_wod','move_wod','delete_wod','copy_week','set_day_visibility','log_result','delete_result',
      'pair_candidates','unlink_pair_result',
      'feed_item_label','toggle_fire','add_comment','delete_comment',
      'daily_podium','close_weeks','streak_reminders','notify_day','notify_today',
      'period_end','athlete_points','nomination_candidates','nomination_standings','award_nominations','award_due',
      'create_gym','join_gym'])
  loop
    execute format('drop function %s cascade', f);
  end loop;
end
$do$;

-- ===== 6. profiles: без пола, уровня и цели тренировок; язык интерфейса и бота =====
alter table public.profiles
  drop column if exists sex,
  drop column if exists default_scale,
  drop column if exists week_goal,
  add column if not exists lang text not null default 'ru' check (lang in ('ru','ky'));

revoke update on public.profiles from authenticated, anon;
grant update (display_name, notify, lang) on public.profiles to authenticated;

-- Запасное имя нового профиля: «Ученик» вместо «Атлет»
create or replace function public.upsert_tg_profile(
  p_user uuid, p_tg_id bigint, p_username text, p_name text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, tg_id, tg_username, display_name)
  values (p_user, p_tg_id, nullif(p_username, ''), left(coalesce(nullif(trim(p_name), ''), 'Ученик'), 64))
  on conflict (id) do update set tg_username = excluded.tg_username;
end $$;
revoke execute on function public.upsert_tg_profile(uuid, bigint, text, text) from public, anon, authenticated;

-- ===== 7. gym_members: роли student / ustaz / owner, одна группа на человека =====
alter table public.gym_members drop constraint if exists gym_members_role_check;
update public.gym_members set role = 'student' where role = 'athlete';
update public.gym_members set role = 'ustaz' where role = 'coach';
alter table public.gym_members
  add constraint gym_members_role_check check (role in ('student','ustaz','owner')),
  alter column role set default 'student';

-- Предполётная проверка: уникальный индекс не создастся при дублях, а понятное сообщение
-- подскажет, что делать (транзакция откатится, прод не изменится).
do $do$
begin
  if exists (select 1 from public.gym_members group by user_id having count(*) > 1) then
    raise exception 'hifz_reset: участник в нескольких группах — см. план, предполётная проверка';
  end if;
end
$do$;
create unique index if not exists gym_members_one_group on public.gym_members (user_id);  -- AC-5

-- ===== 8. gyms: время уроков, утреннего напоминания и цель повторений группы =====
alter table public.gyms
  add column if not exists lesson_sun time not null default '18:00',
  add column if not exists lesson_thu time not null default '21:00',
  add column if not exists morning_at time not null default '08:00',
  add column if not exists reps_default int not null default 30 check (reps_default between 1 and 200);

-- ===== 9. Владелец платформы и помощники прав =====
-- Владелец без группы (AC-3) — не роль в группе, а признак платформы. Заполняет только скрипт set-owner.mjs
-- под service_role: политик нет, у authenticated и anon прав нет.
create table if not exists public.app_owners (
  tg_id      bigint primary key,
  note       text,
  created_at timestamptz not null default now()
);
alter table public.app_owners enable row level security;
revoke all on public.app_owners from anon, authenticated;

create or replace function public.is_app_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_owners a join profiles p on p.tg_id = a.tg_id where p.id = auth.uid())
$$;

create or replace function public.is_group_staff(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select has_gym_role(g, array['ustaz','owner'])
$$;

-- Единственная точка доступа к данным ученика (RLS новых таблиц этапов 1–6).
-- Удалённый из группы теряет доступ сам и для устаза; после возвращения по коду данные снова видны (AC-45).
create or replace function public.can_read_student(g uuid, u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from gym_members where gym_id = g and user_id = u)
     and (u = auth.uid() or has_gym_role(g, array['ustaz','owner']))
$$;

-- Свой профиль; staff видит участников своей группы; участник видит staff своей группы.
-- Одногруппников-учеников ученик не видит (AC-42).
create or replace function public.can_see_profile(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select other = auth.uid() or exists (
    select 1 from gym_members a join gym_members b on a.gym_id = b.gym_id
    where a.user_id = auth.uid() and b.user_id = other
      and (a.role in ('ustaz','owner') or b.role in ('ustaz','owner'))
  )
$$;

revoke execute on function public.is_app_owner() from public, anon;
revoke execute on function public.is_group_staff(uuid) from public, anon;
revoke execute on function public.can_read_student(uuid, uuid) from public, anon;
revoke execute on function public.can_see_profile(uuid) from public, anon;
grant execute on function public.is_app_owner() to authenticated;
grant execute on function public.is_group_staff(uuid) to authenticated;
grant execute on function public.can_read_student(uuid, uuid) to authenticated;
grant execute on function public.can_see_profile(uuid) to authenticated;

drop policy if exists "profiles: я и мой зал" on public.profiles;
create policy "profiles: я и моя группа" on public.profiles
  for select to authenticated using (public.can_see_profile(id));

drop policy if exists "gym_members: члены зала" on public.gym_members;
create policy "gym_members: своя строка, staff — все, ученик — staff" on public.gym_members
  for select to authenticated using (
    user_id = auth.uid()
    or public.is_group_staff(gym_id)
    or (role in ('ustaz','owner') and public.is_gym_member(gym_id))
  );

drop function if exists public.shares_gym_with(uuid);

-- ===== 10. RPC группы =====

-- Создать группу: только владелец платформы без группы (решение 2, AC-2, AC-3)
create or replace function public.create_group(p_name text) returns public.gyms
language plpgsql security definer set search_path = public as $$
declare
  g gyms;
  v_name text := trim(coalesce(p_name, ''));
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_app_owner() then raise exception 'forbidden'; end if;
  if exists (select 1 from gym_members where user_id = auth.uid()) then raise exception 'already_in_group'; end if;
  if length(v_name) not between 2 and 80 then raise exception 'invalid_name'; end if;
  insert into gyms (name, invite_code) values (v_name, gen_invite_code()) returning * into g;
  insert into gym_members (gym_id, user_id, role) values (g.id, auth.uid(), 'owner');
  return g;
end $$;

-- Вступить по коду: всегда ученик; одна группа на человека (AC-4, AC-5).
-- Повтор в ту же группу — без ошибки (QR-ссылку могут открыть дважды).
create or replace function public.join_group(p_code text) returns public.gyms
language plpgsql security definer set search_path = public as $$
declare
  g gyms;
  cur_name text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into g from gyms where invite_code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'invalid_invite_code'; end if;
  select gy.name into cur_name from gym_members m join gyms gy on gy.id = m.gym_id
  where m.user_id = auth.uid() and m.gym_id <> g.id;
  if cur_name is not null then
    raise exception 'already_in_group' using detail = cur_name;
  end if;
  insert into gym_members (gym_id, user_id, role) values (g.id, auth.uid(), 'student') on conflict do nothing;
  return g;
end $$;

-- Роль ученик ↔ устаз: только владелец группы (AC-9). Роль owner так не выдаётся.
create or replace function public.set_member_role(p_gym uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not has_gym_role(p_gym, array['owner']) then raise exception 'forbidden'; end if;
  if p_user = auth.uid() then raise exception 'cannot_change_own_role'; end if;
  if p_role is null or p_role not in ('student','ustaz') then raise exception 'invalid_role'; end if;
  update gym_members set role = p_role
  where gym_id = p_gym and user_id = p_user and role in ('student','ustaz');
  if not found then
    if exists (select 1 from gym_members where gym_id = p_gym and user_id = p_user) then
      raise exception 'forbidden';  -- другой владелец
    end if;
    raise exception 'not_a_member';
  end if;
end $$;

-- Убрать участника: владелец — любого, кроме себя; устаз — только учеников (AC-9).
-- Данные ученика не удаляются: после возвращения по коду они снова видны (AC-45).
create or replace function public.remove_member(p_gym uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  my_role text;
  their_role text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select role into my_role from gym_members where gym_id = p_gym and user_id = auth.uid();
  if my_role is null or my_role not in ('ustaz','owner') then raise exception 'forbidden'; end if;
  if p_user = auth.uid() then raise exception 'cannot_change_own_role'; end if;
  select role into their_role from gym_members where gym_id = p_gym and user_id = p_user;
  if their_role is null then raise exception 'not_a_member'; end if;
  if my_role = 'ustaz' and their_role <> 'student' then raise exception 'forbidden'; end if;
  delete from gym_members where gym_id = p_gym and user_id = p_user;
end $$;

revoke execute on function public.create_group(text) from public, anon;
revoke execute on function public.join_group(text) from public, anon;
revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.create_group(text) to authenticated;
grant execute on function public.join_group(text) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
