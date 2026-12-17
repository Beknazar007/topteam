-- Kazyk · Хифз, этап 2: устаз — настройки группы, список учеников, назначение страницы, личная цель, сдача частей
-- (план specs/hifz.plan.md, «Этап 2»; AC-7, 8, 10–16a, 19, 30, 42, 43).
-- Схема не меняется: всё хранится в gyms, student_settings и week_pages из миграций 13–14. Только RPC для staff.
-- Права: staff = ustaz и owner этой группы (is_group_staff). Ученик, посторонний и staff другой группы → forbidden.

-- Участник группы g с ролью student. Не член группы → forbidden (как посторонний, AC-20/44: не раскрываем,
-- существует ли человек); член, но не ученик (устаз, владелец) → not_a_student (у staff нет страниц, решение 8).
create or replace function public.hifz_require_student(g uuid, u uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_role text;
begin
  select role into v_role from gym_members where gym_id = g and user_id = u;
  if v_role is null then raise exception 'forbidden'; end if;
  if v_role <> 'student' then raise exception 'not_a_student'; end if;
end $$;
revoke execute on function public.hifz_require_student(uuid, uuid) from public, anon, authenticated;

-- ===== Настройки группы (AC-7, AC-8) =====
-- null в параметре — оставить как было. После сохранения пересчитывается текущая неделя:
-- цель (reps) у учеников без личной цели и признак «вовремя» у прочтений — по новому времени урока.
-- Сами прочтения не удаляются и не переносятся между неделями (AC-8).
create or replace function public.update_group_settings(
  p_gym uuid, p_lesson_sun time, p_lesson_thu time, p_morning_at time, p_reps int
) returns public.gyms
language plpgsql security definer set search_path = public as $$
declare
  gy gyms;
  old_w date; new_w date;
  m record;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  if p_reps is not null and (p_reps < 1 or p_reps > 200) then raise exception 'invalid_reps'; end if;

  old_w := hifz_week_at(p_gym, now());
  -- Промежуточные недели материализуются до смены цели: они прошли со старой целью группы (AC-15)
  for m in select user_id from gym_members where gym_id = p_gym and role = 'student' loop
    perform ensure_week(p_gym, m.user_id, old_w);
  end loop;

  update gyms set
    lesson_sun   = coalesce(p_lesson_sun, lesson_sun),
    lesson_thu   = coalesce(p_lesson_thu, lesson_thu),
    morning_at   = coalesce(p_morning_at, morning_at),
    reps_default = coalesce(p_reps, reps_default)
  where id = p_gym
  returning * into gy;

  new_w := hifz_week_at(p_gym, now());
  update week_pages wp set reps = gy.reps_default
  where wp.gym_id = p_gym and wp.week_start in (old_w, new_w)
    and not exists (select 1 from student_settings ss where ss.gym_id = p_gym and ss.user_id = wp.user_id and ss.reps is not null);
  -- «Вовремя» = до урока своей части; урок сдвинулся — пересчитать только текущую неделю (прошлые прошли по старому времени)
  update readings r set on_time = r.read_at <= hifz_part_end(p_gym, r.week_start, r.part)
  where r.gym_id = p_gym and r.kind = 'page' and r.week_start in (old_w, new_w);
  return gy;
end $$;

-- ===== Список учеников (AC-10, AC-11) =====
-- Одна строка на ученика: страницы и счётчики текущей недели. Сортирует фронтенд (lib/students-sort.ts).
-- open_marks (этап 3) и ready_goals (этап 4) добавят следующие миграции.
create or replace function public.group_students(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  w date;
  today date := bishkek_today();
  m record;
  a_from bigint; a_to bigint; b_from bigint; b_to bigint;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  w := hifz_week_at(p_gym, now());
  for m in select user_id from gym_members where gym_id = p_gym and role = 'student' loop
    perform ensure_week(p_gym, m.user_id, w);
  end loop;
  a_from := (extract(epoch from hifz_part_start(p_gym, w, 'A')) * 1000)::bigint;
  a_to   := (extract(epoch from hifz_part_end(p_gym, w, 'A')) * 1000)::bigint;
  b_from := a_to;
  b_to   := (extract(epoch from hifz_part_end(p_gym, w, 'B')) * 1000)::bigint;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', gm.user_id,
      'name', p.display_name,
      'avatar', p.avatar_url,
      'assigned', wp.page_a is not null,
      'page_a', wp.page_a,
      'page_b', wp.page_b,
      'reps', coalesce(wp.reps, ss.reps, gy.reps_default),
      'personal_reps', ss.reps,
      'week_start', w,
      'parts', jsonb_build_object(
        'A', jsonb_build_object('from', a_from, 'to', a_to, 'count', coalesce(c.a, 0), 'on_time', coalesce(c.a_on, 0),
                                'before_today', coalesce(c.a_before, 0), 'today', coalesce(c.a_today, 0)),
        'B', jsonb_build_object('from', b_from, 'to', b_to, 'count', coalesce(c.b, 0), 'on_time', coalesce(c.b_on, 0),
                                'before_today', coalesce(c.b_before, 0), 'today', coalesce(c.b_today, 0))))
      order by p.display_name)
    from gym_members gm
    join profiles p on p.id = gm.user_id
    join gyms gy on gy.id = gm.gym_id
    left join week_pages wp on wp.gym_id = gm.gym_id and wp.user_id = gm.user_id and wp.week_start = w
    left join student_settings ss on ss.gym_id = gm.gym_id and ss.user_id = gm.user_id
    left join lateral (
      -- Один проход по индексу readings_week_idx на ученика, а не построчные запросы из фронтенда
      select count(*) filter (where part = 'A') a,
             count(*) filter (where part = 'A' and on_time) a_on,
             count(*) filter (where part = 'A' and bishkek_date(read_at) < today) a_before,
             count(*) filter (where part = 'A' and bishkek_date(read_at) = today) a_today,
             count(*) filter (where part = 'B') b,
             count(*) filter (where part = 'B' and on_time) b_on,
             count(*) filter (where part = 'B' and bishkek_date(read_at) < today) b_before,
             count(*) filter (where part = 'B' and bishkek_date(read_at) = today) b_today
      from readings r
      where r.user_id = gm.user_id and r.gym_id = gm.gym_id and r.kind = 'page' and r.week_start = w and r.undone_at is null
    ) c on true
    where gm.gym_id = p_gym and gm.role = 'student'), '[]'::jsonb);
end $$;

-- ===== Назначить страницу (AC-13, AC-14) =====
-- Текущая неделя: A = p, B = p + 1 (после 604 — 1), auto = false — пересчёт после «Не сдал» её не трогает.
-- Следующие недели считаются от неё (ensure_week). Прочтения текущей недели остаются в своих частях.
create or replace function public.assign_page(p_gym uuid, p_user uuid, p_page int) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  w date; r week_pages; v_reps int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_require_student(p_gym, p_user);
  if p_page is null or p_page < 1 or p_page > 604 then raise exception 'invalid_page'; end if;
  w := hifz_week_at(p_gym, now());
  perform ensure_week(p_gym, p_user, w);  -- пропущенные недели остаются в истории
  select coalesce(ss.reps, gy.reps_default) into v_reps
  from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = p_user where gy.id = p_gym;
  insert into week_pages as x (gym_id, user_id, week_start, page_a, page_b, reps, auto, set_by, set_at)
  values (p_gym, p_user, w, p_page, (p_page % 604) + 1, v_reps, false, auth.uid(), now())
  on conflict (gym_id, user_id, week_start) do update
    set page_a = excluded.page_a, page_b = excluded.page_b, auto = false, set_by = excluded.set_by, set_at = excluded.set_at
  returning * into r;
  return r;
end $$;

-- ===== Личная цель повторений (AC-15) =====
-- p_reps = null — «Как у группы». Действует с текущей недели; прошлые недели хранят свою цель в week_pages.reps.
create or replace function public.set_student_reps(p_gym uuid, p_user uuid, p_reps int) returns void
language plpgsql security definer set search_path = public as $$
declare w date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_require_student(p_gym, p_user);
  if p_reps is not null and (p_reps < 1 or p_reps > 200) then raise exception 'invalid_reps'; end if;
  w := hifz_week_at(p_gym, now());
  perform ensure_week(p_gym, p_user, w);  -- пропущенные недели — со старой целью
  insert into student_settings (gym_id, user_id, reps, updated_by, updated_at)
  values (p_gym, p_user, p_reps, auth.uid(), now())
  on conflict (gym_id, user_id) do update set reps = excluded.reps, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  update week_pages set reps = coalesce(p_reps, (select reps_default from gyms where id = p_gym))
  where gym_id = p_gym and user_id = p_user and week_start = w;
end $$;

-- ===== Сдача части (AC-16, AC-16a) =====
-- p_passed: true — «Сдал», false — «Не сдал», null — снять отметку. Комментарий необязателен, до 300 символов.
-- Отметку недели W можно менять до конца недели W+1. После правки следующая неделя W+1 (если она уже есть
-- и не назначена вручную) пересчитывается: «Не сдал» хотя бы у одной части — те же страницы, иначе +2.
create or replace function public.set_part_verdict(
  p_gym uuid, p_user uuid, p_week date, p_part text, p_passed boolean, p_comment text
) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  cur date; r week_pages; v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  na int; nb int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_require_student(p_gym, p_user);
  if p_part is null or p_part not in ('A','B') then raise exception 'invalid_part'; end if;
  if length(v_comment) > 300 then raise exception 'comment_too_long'; end if;
  cur := hifz_week_at(p_gym, now());
  if p_week is null or p_week > cur then raise exception 'no_page'; end if;  -- будущая неделя ещё не началась
  if p_week < cur - 7 then raise exception 'verdict_closed'; end if;     -- AC-16: до конца следующей недели
  r := ensure_week(p_gym, p_user, p_week);
  if r.page_a is null then raise exception 'no_page'; end if;

  if p_part = 'A' then
    update week_pages set a_passed = p_passed, a_comment = v_comment, verdict_by = auth.uid(), verdict_at = now()
    where gym_id = p_gym and user_id = p_user and week_start = p_week returning * into r;
  else
    update week_pages set b_passed = p_passed, b_comment = v_comment, verdict_by = auth.uid(), verdict_at = now()
    where gym_id = p_gym and user_id = p_user and week_start = p_week returning * into r;
  end if;

  -- AC-16a: та же логика, что в ensure_week; ручное назначение (auto = false) не перезаписывается
  if coalesce(r.a_passed, true) and coalesce(r.b_passed, true) then
    na := ((r.page_a + 2 - 1) % 604) + 1;
  else
    na := r.page_a;
  end if;
  nb := (na % 604) + 1;
  update week_pages set page_a = na, page_b = nb, set_at = now()
  where gym_id = p_gym and user_id = p_user and week_start = p_week + 7 and auto
    and (page_a <> na or page_b <> nb);
  return r;
end $$;

revoke execute on function public.update_group_settings(uuid, time, time, time, int) from public, anon;
revoke execute on function public.group_students(uuid) from public, anon;
revoke execute on function public.assign_page(uuid, uuid, int) from public, anon;
revoke execute on function public.set_student_reps(uuid, uuid, int) from public, anon;
revoke execute on function public.set_part_verdict(uuid, uuid, date, text, boolean, text) from public, anon;
grant execute on function public.update_group_settings(uuid, time, time, time, int) to authenticated;
grant execute on function public.group_students(uuid) to authenticated;
grant execute on function public.assign_page(uuid, uuid, int) to authenticated;
grant execute on function public.set_student_reps(uuid, uuid, int) to authenticated;
grant execute on function public.set_part_verdict(uuid, uuid, date, text, boolean, text) to authenticated;
