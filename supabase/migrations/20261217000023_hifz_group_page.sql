-- Kazyk · Хифз: страница недели — одна на группу (решение человека 2026-12-17, фича group-page).
-- Было: страница A/B хранилась у каждого ученика (week_pages), следующая неделя выводилась от его прошлой (+2),
-- а «Не сдал» задерживала страницу (AC-16a). Устазу приходилось назначать страницу каждому.
-- Стало:
--   * устаз или владелец ставит странице группы A (B = A + 1, после 604 — 1) на текущую неделю — она сразу
--     действует у всех учеников, включая вступивших позже;
--   * каждая следующая неделя группы — +2 от прошлой недели группы, пока устаз не поставит другую;
--   * «Сдал / Не сдал» — только отметки, страницу не меняют (группа идёт вместе);
--   * личная страница ученика — исключение только на текущую неделю (assign_page), «Как у группы» снимает его
--     (clear_student_page). Со следующей недели ученик снова на странице группы.
--
-- Почему отдельная таблица group_week_pages (строка на группу и неделю), а не поле в gyms:
--   * история по неделям: прошлые недели ученика (итоги, «Прошлые недели») материализуются из страницы группы
--     той недели, а не из сегодняшней;
--   * та же ленивая схема, что у week_pages: строка недели создаётся при первом обращении от последней известной
--     (+2), будущие недели только считаются — не нужен cron и не ломается смена времени урока;
--   * правка «Изменить для всех» трогает одну строку текущей недели, прошлые недели не меняются.
-- week_pages остаётся «снимком» недели ученика: страницы, цель той недели, отметки сдачи. Новый флаг personal
-- отличает исключение от страницы группы; строки без personal при смене страницы группы обновляются.

-- ===== Схема =====
create table if not exists public.group_week_pages (
  gym_id     uuid not null references public.gyms on delete cascade,
  week_start date not null check (extract(dow from week_start) = 0),
  page_a     int not null check (page_a between 1 and 604),
  page_b     int not null check (page_b between 1 and 604),
  auto       boolean not null default true,  -- false = поставлено устазом вручную
  set_by     uuid references public.profiles on delete set null,
  set_at     timestamptz not null default now(),
  primary key (gym_id, week_start)
);
alter table public.group_week_pages enable row level security;
revoke all on public.group_week_pages from anon;
revoke insert, update, delete on public.group_week_pages from authenticated;
grant select on public.group_week_pages to authenticated;
-- Страницу группы видят её участники; посторонний и чужая группа — ничего (AC-20, AC-44). Запись — только RPC.
drop policy if exists "group_week_pages: участники группы" on public.group_week_pages;
create policy "group_week_pages: участники группы" on public.group_week_pages
  for select to authenticated using (public.is_gym_member(gym_id));

alter table public.week_pages add column if not exists personal boolean not null default false;

-- ===== Перенос данных прода (до замены ensure_week: старая логика ещё действует) =====
-- Для каждой группы без страницы группы: закрепить текущую неделю учеников по старым правилам, взять самую частую
-- страницу A как страницу группы (при равенстве — назначенную последней), остальные страницы — исключения недели.
-- Группа, где ни у кого нет страницы, остаётся без страницы («Назначить страницу для группы»).
do $$
declare
  gy record; m record; w date;
  v_a int; v_by uuid;
begin
  for gy in select id from public.gyms loop
    continue when exists (select 1 from public.group_week_pages x where x.gym_id = gy.id);
    w := public.hifz_week_at(gy.id, now());
    for m in select user_id from public.gym_members where gym_id = gy.id and role = 'student' loop
      perform public.ensure_week(gy.id, m.user_id, w);
    end loop;
    select wp.page_a, (array_agg(wp.set_by order by wp.set_at desc))[1] into v_a, v_by
    from public.week_pages wp
    join public.gym_members gm on gm.gym_id = wp.gym_id and gm.user_id = wp.user_id and gm.role = 'student'
    where wp.gym_id = gy.id and wp.week_start = w and not wp.imported
    group by wp.page_a
    order by count(*) desc, max(wp.set_at) desc, wp.page_a
    limit 1;
    continue when v_a is null;
    insert into public.group_week_pages (gym_id, week_start, page_a, page_b, auto, set_by, set_at)
    values (gy.id, w, v_a, (v_a % 604) + 1, false, v_by, now());
    update public.week_pages set personal = true, auto = false
    where gym_id = gy.id and week_start = w and not imported and page_a <> v_a;
  end loop;
end $$;

-- ===== Ленивая неделя группы =====
-- Строка недели группы создаётся при первом обращении от последней известной: +2 за каждую неделю (после 604 — 1).
-- Нет ни одной строки — null («Страница группы не назначена»). Будущие недели только считаются, не записываются.
create or replace function public.ensure_group_week(g uuid, w date) returns public.group_week_pages
language plpgsql security definer set search_path = public as $$
declare
  r group_week_pages;
  cur date := hifz_week_at(g, now());
  n int := 0;
begin
  select * into r from group_week_pages where gym_id = g and week_start = w;
  if found then return r; end if;
  select * into r from group_week_pages where gym_id = g and week_start < w order by week_start desc limit 1;
  if not found then return null; end if;
  while r.week_start < w loop
    n := n + 1;
    if n > 520 then raise exception 'ensure_group_week: слишком большой разрыв'; end if;  -- предохранитель (10 лет)
    r.week_start := r.week_start + 7;
    r.page_a := ((r.page_a + 2 - 1) % 604) + 1;
    r.page_b := (r.page_a % 604) + 1;
    r.auto := true; r.set_by := null; r.set_at := now();
    if r.week_start <= cur then
      insert into group_week_pages select r.* on conflict do nothing;
    end if;
  end loop;
  return r;
end $$;
revoke execute on function public.ensure_group_week(uuid, date) from public, anon, authenticated;

-- ===== Ленивая неделя ученика: от страницы группы =====
-- Есть строка недели (исключение, отметки, прошлая история) — она. Иначе — страница группы этой недели; у группы
-- страницы нет — null (AC-11, AC-22). Прошлые недели после последней своей строки дописываются из страниц группы
-- тех недель (история для итогов). Импортированные недели (imported) — только история: основой не служат.
create or replace function public.ensure_week(g uuid, u uuid, w date) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  r week_pages;
  gp group_week_pages;
  cur date := hifz_week_at(g, now());
  v_reps int;
  k date;
begin
  select * into r from week_pages where gym_id = g and user_id = u and week_start = w;
  if found then return r; end if;
  gp := ensure_group_week(g, w);
  if gp.page_a is null then return null; end if;
  select coalesce(ss.reps, gy.reps_default) into v_reps
  from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = u where gy.id = g;

  select max(week_start) + 7 into k from week_pages where gym_id = g and user_id = u and week_start < w and not imported;
  if k is not null then
    insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, auto, set_by, set_at)
    select g, u, x.week_start, x.page_a, x.page_b, v_reps, true, x.set_by, now()
    from group_week_pages x
    where x.gym_id = g and x.week_start >= k and x.week_start < w and x.week_start <= cur
    on conflict do nothing;
  end if;

  r.gym_id := g; r.user_id := u; r.week_start := w;
  r.page_a := gp.page_a; r.page_b := gp.page_b; r.reps := v_reps;
  r.auto := true; r.set_by := gp.set_by; r.set_at := now();
  r.imported := false; r.personal := false;
  if w <= cur then
    insert into week_pages select r.* on conflict do nothing;
    select * into r from week_pages where gym_id = g and user_id = u and week_start = w;
  end if;
  return r;
end $$;
revoke execute on function public.ensure_week(uuid, uuid, date) from public, anon, authenticated;

-- Ответ «страница группы» для экрана «Ученики» и RPC ниже
create or replace function public.hifz_group_page_json(g uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w date := hifz_week_at(g, now());
  gp group_week_pages := ensure_group_week(g, w);
begin
  return jsonb_build_object(
    'week_start', w,
    'assigned', gp.page_a is not null,
    'page_a', gp.page_a,
    'page_b', gp.page_b,
    'auto', gp.auto,
    'set_at', gp.set_at,
    'personal', (select count(*) from week_pages wp join gym_members gm on gm.gym_id = wp.gym_id and gm.user_id = wp.user_id
                 where wp.gym_id = g and wp.week_start = w and wp.personal and gm.role = 'student'));
end $$;
revoke execute on function public.hifz_group_page_json(uuid) from public, anon, authenticated;

-- ===== Страница группы на эту неделю (экран «Ученики», устаз и владелец) =====
create or replace function public.group_page(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  return hifz_group_page_json(p_gym);
end $$;

-- ===== «Изменить для всех»: страница группы на текущую неделю =====
-- A = p, B = p + 1 (после 604 — 1). Сразу у всех учеников без исключения на эту неделю, следующие недели — +2 от неё.
-- Прочтения текущей недели остаются в своих частях (они привязаны к неделе и части, а не к номеру страницы).
create or replace function public.set_group_page(p_gym uuid, p_page int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w date;
  v_b int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  if p_page is null or p_page < 1 or p_page > 604 then raise exception 'invalid_page'; end if;
  w := hifz_week_at(p_gym, now());
  v_b := (p_page % 604) + 1;
  perform ensure_group_week(p_gym, w);  -- пропущенные недели группы остаются в истории со старыми страницами
  insert into group_week_pages as x (gym_id, week_start, page_a, page_b, auto, set_by, set_at)
  values (p_gym, w, p_page, v_b, false, auth.uid(), now())
  on conflict (gym_id, week_start) do update
    set page_a = excluded.page_a, page_b = excluded.page_b, auto = false, set_by = excluded.set_by, set_at = excluded.set_at;
  -- Уже записанные недели учеников без исключения — на новую страницу; исключение, совпавшее с группой, — снято
  update week_pages set page_a = p_page, page_b = v_b, auto = true, set_by = auth.uid(), set_at = now(), personal = false
  where gym_id = p_gym and week_start = w and not imported and (not personal or page_a = p_page);
  return hifz_group_page_json(p_gym);
end $$;

-- ===== Личная страница ученика на эту неделю (исключение, AC-13, AC-14) =====
-- Совпала со страницей группы — это не исключение. Со следующей недели ученик снова на странице группы.
create or replace function public.assign_page(p_gym uuid, p_user uuid, p_page int) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  w date; r week_pages; v_reps int; gp group_week_pages; v_personal boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_require_student(p_gym, p_user);
  if p_page is null or p_page < 1 or p_page > 604 then raise exception 'invalid_page'; end if;
  w := hifz_week_at(p_gym, now());
  perform ensure_week(p_gym, p_user, w);  -- пропущенные недели остаются в истории
  gp := ensure_group_week(p_gym, w);
  v_personal := gp.page_a is distinct from p_page;
  select coalesce(ss.reps, gy.reps_default) into v_reps
  from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = p_user where gy.id = p_gym;
  insert into week_pages as x (gym_id, user_id, week_start, page_a, page_b, reps, auto, set_by, set_at, personal)
  values (p_gym, p_user, w, p_page, (p_page % 604) + 1, v_reps, not v_personal, auth.uid(), now(), v_personal)
  on conflict (gym_id, user_id, week_start) do update
    set page_a = excluded.page_a, page_b = excluded.page_b, auto = excluded.auto, set_by = excluded.set_by,
        set_at = excluded.set_at, personal = excluded.personal
  returning * into r;
  return r;
end $$;

-- ===== «Как у группы»: снять личную страницу этой недели =====
create or replace function public.clear_student_page(p_gym uuid, p_user uuid) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  w date; r week_pages; gp group_week_pages;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_require_student(p_gym, p_user);
  w := hifz_week_at(p_gym, now());
  gp := ensure_group_week(p_gym, w);
  if gp.page_a is null then raise exception 'no_group_page'; end if;
  perform ensure_week(p_gym, p_user, w);
  update week_pages set page_a = gp.page_a, page_b = gp.page_b, personal = false, auto = true, set_by = auth.uid(), set_at = now()
  where gym_id = p_gym and user_id = p_user and week_start = w
  returning * into r;
  return r;
end $$;

-- ===== Сдача части (AC-16; AC-16a изменено): только отметка, страницы не меняет =====
create or replace function public.set_part_verdict(
  p_gym uuid, p_user uuid, p_week date, p_part text, p_passed boolean, p_comment text
) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  cur date; r week_pages; v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_require_student(p_gym, p_user);
  if p_part is null or p_part not in ('A','B') then raise exception 'invalid_part'; end if;
  if length(v_comment) > 300 then raise exception 'comment_too_long'; end if;
  if p_week is not null and extract(dow from p_week) <> 0 then raise exception 'bad_week'; end if;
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
  return r;
end $$;

-- ===== Неделя ученика: как в миграции 14, плюс personal и страница группы (для rollWeek на телефоне) =====
create or replace function public.student_week(p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_user uuid := coalesce(p_user, auth.uid());
  g uuid; v_role text; gy gyms;
  w date; r week_pages; gp group_week_pages; v_reps int;
  today date := bishkek_today();
  parts jsonb := '{}'::jsonb; days jsonb;
  pt text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id, role into g, v_role from gym_members where user_id = v_user;
  if g is null or not can_read_student(g, v_user) then raise exception 'forbidden'; end if;
  if v_role <> 'student' then raise exception 'not_a_student'; end if;
  select * into gy from gyms where id = g;
  w := hifz_week_at(g, now());
  r := ensure_week(g, v_user, w);
  gp := ensure_group_week(g, w);
  select coalesce(r.reps, ss.reps, gy.reps_default) into v_reps
  from (select 1) x left join student_settings ss on ss.gym_id = g and ss.user_id = v_user;

  foreach pt in array array['A','B'] loop
    parts := parts || jsonb_build_object(pt, (
      select jsonb_build_object(
        'from', (extract(epoch from hifz_part_start(g, w, pt)) * 1000)::bigint,
        'to', (extract(epoch from hifz_part_end(g, w, pt)) * 1000)::bigint,
        'count', count(*),
        'on_time', count(*) filter (where on_time),
        'before_today', count(*) filter (where bishkek_date(read_at) < today),
        'today', count(*) filter (where bishkek_date(read_at) = today))
      from readings
      where user_id = v_user and gym_id = g and kind = 'page' and week_start = w and part = pt and undone_at is null));
  end loop;

  select jsonb_agg(jsonb_build_object(
           'date', d::date,
           'a', (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = w
                   and x.part = 'A' and x.undone_at is null and bishkek_date(x.read_at) = d::date),
           'b', (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = w
                   and x.part = 'B' and x.undone_at is null and bishkek_date(x.read_at) = d::date),
           'any', (select count(*) from readings x where x.user_id = v_user and x.gym_id = g
                   and x.undone_at is null and bishkek_date(x.read_at) = d::date))
         order by d)
  into days
  from generate_series(w, w + 7, interval '1 day') d;

  return jsonb_build_object(
    'week_start', w,
    'assigned', r.page_a is not null,
    'page_a', r.page_a,
    'page_b', r.page_b,
    'personal', coalesce(r.personal, false),
    'group_page_a', gp.page_a,
    'group_page_b', gp.page_b,
    'reps', v_reps,
    'lesson_sun', to_char(gy.lesson_sun, 'HH24:MI'),
    'lesson_thu', to_char(gy.lesson_thu, 'HH24:MI'),
    'parts', parts,
    'days', days,
    'verdicts', jsonb_build_object('a_passed', r.a_passed, 'a_comment', r.a_comment,
                                   'b_passed', r.b_passed, 'b_comment', r.b_comment),
    'server_now', (extract(epoch from now()) * 1000)::bigint);
end $$;

-- ===== Список учеников: как в миграции 17, плюс personal (исключение недели) =====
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
      'personal', coalesce(wp.personal, false),
      'reps', coalesce(wp.reps, ss.reps, gy.reps_default),
      'personal_reps', ss.reps,
      'week_start', w,
      'open_marks', (select count(*) from word_marks wm where wm.gym_id = gm.gym_id and wm.user_id = gm.user_id and not wm.fixed),
      'ready_goals', (select count(*) from hifz_goals hg where hg.gym_id = gm.gym_id and hg.user_id = gm.user_id and hg.status = 'ready'),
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

-- ===== Напоминания: как в миграции 20; ученик без своих строк, но в группе со страницей — получает =====
create or replace function public.hifz_reminders(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_today date := (p_now at time zone 'Asia/Bishkek')::date;
  t_m timestamptz; t_m_end timestamptz;
  t_e timestamptz := (v_today + time '20:00') at time zone 'Asia/Bishkek';
  t_e_end timestamptz := (v_today + time '22:00') at time zone 'Asia/Bishkek';
  w date; pt text; wp week_pages;
  v_from timestamptz; v_to timestamptz; v_lesson date;
  v_reps int; v_page int; v_assigned boolean;
  v_cnt int; v_before int; v_today_cnt int; v_target int; v_days int;
  v_want_m boolean; v_want_e boolean; v_want_l boolean;
  v_goals text; v_lesson_goals text; v_ky boolean;
  v_text text; v_n int := 0; k int;
begin
  for r in
    select m.gym_id, m.user_id, p.lang, gy.morning_at
    from gym_members m
    join profiles p on p.id = m.user_id
    join gyms gy on gy.id = m.gym_id
    where m.role = 'student' and p.notify
  loop
    w := hifz_week_at(r.gym_id, p_now);
    pt := hifz_current_part(r.gym_id, p_now);
    v_from := hifz_part_start(r.gym_id, w, pt);
    v_to := hifz_part_end(r.gym_id, w, pt);
    t_m := (v_today + r.morning_at) at time zone 'Asia/Bishkek';
    t_m_end := least(t_m + interval '3 hours', t_e);

    v_want_m := p_now >= t_m and p_now < t_m_end and v_from <= t_m
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_morning' and n.ref = v_today::text);
    v_want_e := p_now >= t_e and p_now < t_e_end and bishkek_date(v_from) < v_today
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_evening' and n.ref = v_today::text);
    v_want_l := p_now >= v_to - interval '2 hours' and p_now < v_to
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_lesson' and n.ref = w || ':' || pt);
    continue when not (v_want_m or v_want_e or v_want_l);
    -- Ни своих строк недели, ни страницы у группы — страница не назначена: утро и вечер не нужны,
    -- урочное — только о фрагментах (м1). Страница группы действует и у вступившего позже (без своих строк).
    if not v_want_l
       and not exists (select 1 from week_pages x where x.gym_id = r.gym_id and x.user_id = r.user_id)
       and not exists (select 1 from group_week_pages x where x.gym_id = r.gym_id) then
      continue;
    end if;

    wp := ensure_week(r.gym_id, r.user_id, w);
    v_assigned := wp.page_a is not null;
    v_page := case when pt = 'A' then wp.page_a else wp.page_b end;
    select coalesce(wp.reps, ss.reps, gy.reps_default) into v_reps
    from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = r.user_id where gy.id = r.gym_id;

    select count(*), count(*) filter (where bishkek_date(read_at) < v_today), count(*) filter (where bishkek_date(read_at) = v_today)
    into v_cnt, v_before, v_today_cnt
    from readings
    where user_id = r.user_id and gym_id = r.gym_id and kind = 'page' and week_start = w and part = pt
      and undone_at is null and read_at <= p_now;

    v_target := hifz_pace_target(v_reps, v_cnt, v_before, p_now, v_from, v_to);
    v_days := greatest(0, bishkek_date(v_to) - greatest(v_today, bishkek_date(v_from)) + 1);
    v_lesson := bishkek_date(v_to);
    v_ky := r.lang = 'ky';

    select string_agg(case when v_ky then 'Жаттоо: ' else 'Заучивание: ' end || hifz_goal_label(gl), e'\n' order by gl.due_date, gl.created_at),
           string_agg(case when v_ky then 'Жаттоо: ' else 'Заучивание: ' end || hifz_goal_label(gl), e'\n' order by gl.created_at)
             filter (where gl.due_date = v_lesson)
    into v_goals, v_lesson_goals
    from hifz_goals gl
    where gl.gym_id = r.gym_id and gl.user_id = r.user_id and gl.status = 'active';

    if v_want_m and v_assigned and v_cnt < v_reps then
      v_text := case when v_ky
        then '☀️ Бүгүн: ' || v_page || '-бет — ' || v_target || ' жолу. Сабакка чейин ' || v_days || ' күн, окулду ' || v_cnt || '/' || v_reps
        else '☀️ Сегодня: стр. ' || v_page || ' — ' || v_target || ' раз. До урока ' || v_days || ' дн., прочитано ' || v_cnt || '/' || v_reps end;
      if v_goals is not null then v_text := v_text || e'\n' || v_goals; end if;
      insert into notifications (user_id, kind, text, ref, expires_at) values (r.user_id, 'hifz_morning', v_text, v_today::text, t_m_end)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;

    if v_want_e and v_assigned and v_today_cnt < v_target then
      v_text := case when v_ky
        then '📖 Бүгүн ' || v_target || ' ичинен ' || v_today_cnt || ' окулду. ' || v_page || '-бет, сабакка чейин ' || (v_reps - v_cnt) || ' калды'
        else '📖 Сегодня прочитано ' || v_today_cnt || ' из ' || v_target || '. Стр. ' || v_page || ', осталось ' || (v_reps - v_cnt) || ' до урока' end;
      insert into notifications (user_id, kind, text, ref, expires_at) values (r.user_id, 'hifz_evening', v_text, v_today::text, t_e_end)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;

    if v_want_l and ((v_assigned and v_cnt < v_reps) or v_lesson_goals is not null) then
      v_text := case when v_ky then '⏰ Сабакка 2 саат калды.' else '⏰ До урока 2 ч.' end;
      if v_assigned and v_cnt < v_reps then
        v_text := v_text || case when v_ky then ' ' || v_page || '-бет: ' else ' Стр. ' || v_page || ': ' end || v_cnt || '/' || v_reps;
      end if;
      if v_lesson_goals is not null then v_text := v_text || e'\n' || v_lesson_goals; end if;
      insert into notifications (user_id, kind, text, ref, expires_at) values (r.user_id, 'hifz_lesson', v_text, w || ':' || pt, v_to)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;
  end loop;
  return v_n;
end $$;
revoke execute on function public.hifz_reminders(timestamptz) from public, anon, authenticated;

-- ===== Права новых RPC =====
revoke execute on function public.group_page(uuid) from public, anon;
revoke execute on function public.set_group_page(uuid, int) from public, anon;
revoke execute on function public.clear_student_page(uuid, uuid) from public, anon;
grant execute on function public.group_page(uuid) to authenticated;
grant execute on function public.set_group_page(uuid, int) to authenticated;
grant execute on function public.clear_student_page(uuid, uuid) to authenticated;
