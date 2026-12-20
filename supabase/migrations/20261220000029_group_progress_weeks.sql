-- Этап 1b student-progress: «Прогресс группы» по неделям и статусы частей «Вовремя / Позже / Не дошёл»
-- (specs/student-progress.md AC-45…AC-54, план — раздел «Этап 1b»).
--   * hifz_part_reach — момент «дошёл до цели» одной оконной выборкой по прочтениям группы за диапазон недель;
--   * hifz_group_progress — тело из 027: lesson += status, reached_on; листание 16 частей вместо 8 (AC-51);
--   * hifz_group_progress_week / group_progress_week — вид «Недели» (две ячейки A/B на ученика).
-- Только функции: данные прода не меняются, индексы не добавляются (хватает readings_gym_part_idx из 025).
-- Зависит только от объектов 027 и старше, от 028 (план) не зависит.
--
-- Ручной откат:
--   drop function if exists public.group_progress_week(uuid, date);
--   drop function if exists public.hifz_group_progress_week(uuid, date, timestamptz, uuid, boolean);
--   -- hifz_group_progress: повторно выполнить определение из 20261219000027_student_progress.sql; затем
--   drop function if exists public.hifz_part_reach(uuid, date, date, timestamptz);
--   drop function if exists public.hifz_part_status(timestamptz, timestamptz, timestamptz);

-- ===== Момент «дошёл до цели» (AC-48) =====
-- Одна оконная выборка вместо подзапроса на каждую пару ученик × часть: n-е по порядку неотменённое прочтение,
-- где n = цель той недели (week_pages.reps), и есть момент «дошёл». Снимок на p_now — те же условия, что у итога
-- части (GP-12): отменённое после p_now и созданное до p_now ещё считается, поэтому прошлое воспроизводимо в тестах.
-- Порядок — read_at (время нажатия, офлайн засчитывается по нему), затем created_at; id — только для детерминизма.
create or replace function public.hifz_part_reach(g uuid, w_from date, w_to date, p_now timestamptz)
returns table (user_id uuid, week_start date, part text, n int, reps int, reached_at timestamptz)
language sql stable security definer set search_path = public as $$
  with rd as (
    select r.user_id, r.week_start, r.part, r.read_at,
           row_number() over (partition by r.user_id, r.week_start, r.part
                              order by r.read_at, r.created_at, r.id) rn
    from readings r
    where r.gym_id = g and r.kind = 'page' and r.week_start between w_from and w_to
      and (r.undone_at is null or r.undone_at > p_now) and r.created_at <= p_now
  )
  select rd.user_id, rd.week_start, rd.part, count(*)::int, wp.reps,
         max(rd.read_at) filter (where rd.rn = wp.reps)
  from rd
  join week_pages wp on wp.gym_id = g and wp.user_id = rd.user_id and wp.week_start = rd.week_start
  group by rd.user_id, rd.week_start, rd.part, wp.reps
$$;
revoke execute on function public.hifz_part_reach(uuid, date, date, timestamptz) from public, anon, authenticated;

-- Статус части. «Вовремя» — то же условие, что readings.on_time (read_at <= начала урока), поэтому ровно в начало
-- урока — ещё «Вовремя» (решение architect 17). До начала урока статуса нет — «running».
create or replace function public.hifz_part_status(p_end timestamptz, p_reached timestamptz, p_now timestamptz)
returns text
language sql immutable set search_path = public as $$
  select case when p_now < p_end then 'running'
              when p_reached is null then 'missed'
              when p_reached <= p_end then 'on_time'
              else 'late' end
$$;
revoke execute on function public.hifz_part_status(timestamptz, timestamptz, timestamptz) from public, anon, authenticated;

-- ===== «Прогресс группы» по частям: статусы в «Итоге части» и 16 частей назад =====
-- Тело — из 027. Изменения: (1) окно 0..16 частей (AC-51, меняет GP-14); (2) итог к уроку берётся из hifz_part_reach
-- (то же число read, что прежний CTE lesson: условия снимка совпадают); (3) lesson += status, reached_on (дата по
-- Бишкеку без времени, AC-53). lesson.reached остаётся для старых мест (решение 24).
create or replace function public.hifz_group_progress(g uuid, p_week date, p_part text, p_now timestamptz,
                                                      p_viewer uuid, p_staff boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  cur_w date := hifz_week_at(g, p_now);
  cur_pt text := hifz_current_part(g, p_now);
  today date := bishkek_date(p_now);
  w date; pt text; lw date; lp text;
  v_focus text := 'today';
  seq_cur int; seq_sel int;
  v_from timestamptz; v_to timestamptz; v_done boolean;
  v_days jsonb; v_students jsonb; v_prev jsonb; v_next jsonb;
  v_assigned boolean;
begin
  if p_week is null then
    if cur_pt = 'B' then lw := cur_w; lp := 'A'; else lw := cur_w - 7; lp := 'B'; end if;
    if p_now >= hifz_part_end(g, lw, lp) and bishkek_date(hifz_part_end(g, lw, lp)) = today then
      w := lw; pt := lp; v_focus := 'lesson';
    else
      w := cur_w; pt := cur_pt;
    end if;
    if p_viewer is not null then
      insert into progress_views (user_id, gym_id, day) values (p_viewer, g, today) on conflict do nothing;
    end if;
  else
    if p_part is null or p_part not in ('A', 'B') then raise exception 'bad_part'; end if;
    if extract(dow from p_week) <> 0 then raise exception 'bad_week'; end if;
    w := p_week; pt := p_part;
  end if;

  seq_cur := (cur_w - date '2000-01-02') / 7 * 2 + (cur_pt = 'B')::int;
  seq_sel := (w - date '2000-01-02') / 7 * 2 + (pt = 'B')::int;
  if seq_cur - seq_sel not between 0 and 16 then raise exception 'out_of_range'; end if;
  v_prev := case when seq_cur - seq_sel < 16 then
    case when pt = 'B' then jsonb_build_object('week', w, 'part', 'A') else jsonb_build_object('week', w - 7, 'part', 'B') end end;
  v_next := case when seq_sel < seq_cur then
    case when pt = 'A' then jsonb_build_object('week', w, 'part', 'B') else jsonb_build_object('week', w + 7, 'part', 'A') end end;

  v_from := hifz_part_start(g, w, pt);
  v_to := hifz_part_end(g, w, pt);
  v_done := p_now >= v_to;
  v_assigned := (ensure_group_week(g, w)).page_a is not null;

  select coalesce(jsonb_agg(d::date order by d), '[]'::jsonb) into v_days
  from generate_series(bishkek_date(v_from), least(bishkek_date(v_to), today), interval '1 day') d;

  with ros as (
    select * from hifz_progress_roster(g, w, pt, p_now)
  ), rd as (
    select r.user_id, r.read_at, r.created_at, r.undone_at
    from readings r
    where r.gym_id = g and r.kind = 'page' and r.week_start = w and r.part = pt
      and r.user_id in (select user_id from ros)
  ), per_day as (
    select rd.user_id, bishkek_date(rd.read_at) dd, count(*)::int n
    from rd
    where (rd.undone_at is null or rd.undone_at > p_now) and rd.read_at <= p_now and rd.created_at <= p_now
    group by 1, 2
  ), reach as (
    select x.user_id, x.n, x.reached_at from hifz_part_reach(g, w, w, p_now) x where x.part = pt
  ), grid as (
    select ros.user_id, gs.d,
           coalesce((select sum(p.n) from per_day p where p.user_id = ros.user_id and p.dd < gs.d), 0)::int before,
           coalesce((select p.n from per_day p where p.user_id = ros.user_id and p.dd = gs.d), 0)::int day_n,
           ros.reps,
           least(case when gs.d = today then p_now
                      else (gs.d + time '23:59') at time zone 'Asia/Bishkek' end,
                 v_to - interval '1 second') t_d
    from ros, lateral (select x::date d from generate_series(bishkek_date(v_from), least(bishkek_date(v_to), today),
                                                               interval '1 day') x) gs
  ), st as (
    select ros.user_id, coalesce(x.n, 0) n, x.reached_at, hifz_part_status(v_to, x.reached_at, p_now) status
    from ros left join reach x on x.user_id = ros.user_id
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'user_id', ros.user_id,
             'name', ros.name,
             'me', ros.user_id is not distinct from p_viewer,
             'reps', ros.reps,
             'total', coalesce((select sum(n) from per_day p where p.user_id = ros.user_id), 0)::int,
             'lesson', case when v_done then jsonb_build_object(
                          'read', st.n,
                          'reached', st.status in ('on_time', 'late'),
                          'status', st.status,
                          'reached_on', case when st.status in ('on_time', 'late') then bishkek_date(st.reached_at) end) end,
             'days', (select coalesce(jsonb_agg(jsonb_build_object(
                         'date', gr.d,
                         'read', gr.day_n,
                         'total', gr.before + gr.day_n,
                         'norm', hifz_pace_target(gr.reps, gr.before + gr.day_n, gr.before, gr.t_d, v_from, v_to),
                         'done', gr.day_n >= hifz_pace_target(gr.reps, gr.before + gr.day_n, gr.before, gr.t_d, v_from, v_to),
                         'goal', gr.before >= gr.reps) order by gr.d), '[]'::jsonb)
                      from grid gr where gr.user_id = ros.user_id))
           order by ros.name, ros.user_id), '[]'::jsonb)
  into v_students
  from ros join st on st.user_id = ros.user_id;

  return jsonb_build_object(
    'week_start', w,
    'part', pt,
    'from', (extract(epoch from v_from) * 1000)::bigint,
    'to', (extract(epoch from v_to) * 1000)::bigint,
    'today', today,
    'server_now', (extract(epoch from p_now) * 1000)::bigint,
    'focus', v_focus,
    'lesson_done', v_done,
    'lesson_at', (extract(epoch from v_to) * 1000)::bigint,
    'prev', v_prev,
    'next', v_next,
    'days', v_days,
    'group_assigned', v_assigned,
    'staff', coalesce(p_staff, false),
    'students', v_students);
end $$;
revoke execute on function public.hifz_group_progress(uuid, date, text, timestamptz, uuid, boolean) from public, anon, authenticated;

-- ===== «Прогресс группы» по неделям (внутренняя; время — параметр) =====
-- p_week = null — неделя по умолчанию (решение 21, AC-52): в воскресенье после начала урока — только что сданная
-- неделя, иначе текущая. Явная неделя — воскресенье, не в будущем и не старше 8 недель (AC-51).
-- Состав и цель — hifz_progress_roster той недели (GP-15). Ученику по каждому отдаются только n, цель, статус и
-- дата «дошёл» без времени (AC-53): ни страниц, ни сдачи, ни времени прочтений.
create or replace function public.hifz_group_progress_week(g uuid, p_week date, p_now timestamptz,
                                                           p_viewer uuid, p_staff boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  cur_w date := hifz_week_at(g, p_now);
  today date := bishkek_date(p_now);
  w date;
  a_from timestamptz; a_to timestamptz; b_from timestamptz; b_to timestamptz;
  v_students jsonb;
begin
  if p_week is null then
    if p_now >= hifz_part_end(g, cur_w - 7, 'B') and bishkek_date(hifz_part_end(g, cur_w - 7, 'B')) = today then
      w := cur_w - 7;
    else
      w := cur_w;
    end if;
    if p_viewer is not null then
      insert into progress_views (user_id, gym_id, day) values (p_viewer, g, today) on conflict do nothing;
    end if;
  else
    if extract(dow from p_week) <> 0 then raise exception 'bad_week'; end if;
    w := p_week;
  end if;
  if cur_w - w not between 0 and 56 then raise exception 'out_of_range'; end if;

  a_from := hifz_part_start(g, w, 'A'); a_to := hifz_part_end(g, w, 'A');
  b_from := hifz_part_start(g, w, 'B'); b_to := hifz_part_end(g, w, 'B');

  with ros as (
    select * from hifz_progress_roster(g, w, 'A', p_now)
  ), reach as (
    select * from hifz_part_reach(g, w, w, p_now)
  ), cells as (
    select ros.user_id, pt.part,
           coalesce(x.n, 0) n, x.reached_at,
           hifz_part_status(case pt.part when 'A' then a_to else b_to end, x.reached_at, p_now) status
    from ros
    cross join (values ('A'), ('B')) pt(part)
    left join reach x on x.user_id = ros.user_id and x.part = pt.part
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'user_id', ros.user_id,
             'name', ros.name,
             'me', ros.user_id is not distinct from p_viewer,
             'reps', ros.reps,
             'parts', (select jsonb_object_agg(c.part, jsonb_build_object(
                          'n', c.n,
                          'status', c.status,
                          'reached_on', case when c.status in ('on_time', 'late') then bishkek_date(c.reached_at) end))
                       from cells c where c.user_id = ros.user_id))
           order by ros.name, ros.user_id), '[]'::jsonb)
  into v_students
  from ros;

  return jsonb_build_object(
    'week_start', w,
    'week_end', w + 7,
    'today', today,
    'server_now', (extract(epoch from p_now) * 1000)::bigint,
    'prev', case when cur_w - w < 56 then w - 7 end,
    'next', case when w < cur_w then w + 7 end,
    'parts', jsonb_build_object(
      'A', jsonb_build_object('from', (extract(epoch from a_from) * 1000)::bigint,
                              'to', (extract(epoch from a_to) * 1000)::bigint, 'done', p_now >= a_to),
      'B', jsonb_build_object('from', (extract(epoch from b_from) * 1000)::bigint,
                              'to', (extract(epoch from b_to) * 1000)::bigint, 'done', p_now >= b_to)),
    'group_assigned', (ensure_group_week(g, w)).page_a is not null,
    'staff', coalesce(p_staff, false),
    'students', v_students);
end $$;
revoke execute on function public.hifz_group_progress_week(uuid, date, timestamptz, uuid, boolean) from public, anon, authenticated;

-- ===== Публичный RPC: права как у group_progress (любой участник своей группы, AC-53) =====
create or replace function public.group_progress_week(p_gym uuid, p_week date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not exists (select 1 from gym_members where gym_id = p_gym and user_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  return hifz_group_progress_week(p_gym, p_week, now(), auth.uid(), is_group_staff(p_gym));
end $$;
revoke execute on function public.group_progress_week(uuid, date) from public, anon;
grant execute on function public.group_progress_week(uuid, date) to authenticated;
