-- Kazyk · Хифз: «Прогресс группы» — кто сколько прочитал (спека specs/group-progress.md, план specs/group-progress.plan.md).
-- Один RPC group_progress(p_gym, p_week, p_part) отдаёт всю выбранную часть: дни до сегодня, по каждому ученику
-- «прочитано за день / накоплено на конец дня / норма / выполнил», живой итог и «итог к уроку».
-- Ученик видит одногруппников только через этот RPC: RLS таблиц не меняется (GP-19), в ответе ученику нет user_id,
-- страниц, tg и прочего (GP-17).
--
-- Миграция только добавляет индекс, таблицу и функции, данные прода не меняет.
-- Ручной откат:
--   drop function if exists public.group_progress(uuid, date, text);
--   drop function if exists public.hifz_group_progress(uuid, date, text, timestamptz, uuid, boolean);
--   drop function if exists public.hifz_progress_roster(uuid, date, text, timestamptz);
--   drop table if exists public.progress_views;
--   drop index if exists public.readings_gym_part_idx;

-- ===== Индекс: прочтения части по всей группе одной выборкой =====
-- Без условия на undone_at: «итог к уроку» учитывает и отменённые после начала урока.
create index if not exists readings_gym_part_idx on public.readings (gym_id, week_start, part) where kind = 'page';

-- ===== Метрика охвата (спека, «Зачем»): открыл экран — одна строка на человека в день =====
-- Пишет только RPC (первое открытие экрана, p_week = null); читает аналитика из SQL-консоли.
create table if not exists public.progress_views (
  user_id uuid not null references public.profiles on delete cascade,
  gym_id  uuid not null references public.gyms on delete cascade,
  day     date not null,
  primary key (user_id, day)
);
alter table public.progress_views enable row level security;
revoke all on public.progress_views from anon, authenticated;

-- ===== Состав и цель части (внутренняя) =====
-- Текущая неделя (и будущих тут не бывает) — hifz_chat_roster: тот же состав и цель, что в отчёте бота (GP-15, CR-26);
-- его ensure_week дописывает строку недели так же, как student_week / group_students / напоминания.
-- Прошлая неделя — только чтение существующих строк week_pages: ensure_week для прошлой недели создал бы строку
-- ученику, вступившему позже (у него нет строки той недели), и он появился бы в прошлой части с «0/30» и в своих
-- итогах (GP-15). Строки прошлых недель у остальных учеников дописывает ensure_week текущей недели (бэкфилл от
-- последней своей строки) — его group_progress выполняет перед чтением прошлой части.
create or replace function public.hifz_progress_roster(g uuid, w date, pt text, p_now timestamptz)
returns table (user_id uuid, name text, reps int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  cur_w date := hifz_week_at(g, p_now);
  m record;
begin
  if w >= cur_w then
    return query select x.user_id, x.name, x.reps from hifz_chat_roster(g, w, pt, p_now, null) x;
    return;
  end if;
  for m in select gm.user_id uid from gym_members gm where gm.gym_id = g and gm.role = 'student' loop
    perform ensure_week(g, m.uid, cur_w);
  end loop;
  return query
    select gm.user_id, p.display_name, coalesce(wp.reps, ss.reps, gy.reps_default)
    from gym_members gm
    join profiles p on p.id = gm.user_id
    join gyms gy on gy.id = gm.gym_id
    join week_pages wp on wp.gym_id = gm.gym_id and wp.user_id = gm.user_id and wp.week_start = w and wp.page_a is not null
    left join student_settings ss on ss.gym_id = gm.gym_id and ss.user_id = gm.user_id
    where gm.gym_id = g and gm.role = 'student'
    order by p.display_name;
end $$;
revoke execute on function public.hifz_progress_roster(uuid, date, text, timestamptz) from public, anon, authenticated;

-- ===== Прогресс части (внутренняя; время — параметр, как у hifz_chat_reports) =====
-- p_week = null — часть по умолчанию (GP-9): в день урока после его начала — только что сданная часть и «итог к уроку»,
-- иначе текущая часть и «сегодня». Явная часть — не в будущем и не старше 8 частей (4 недели, GP-14).
-- Прочтения — снимок на p_now теми же условиями, что в ростере бота (совпадает со student_week на now(), GP-8);
-- «итог к уроку» — снимок на начало урока сдачи (как урочное сообщение бота, CR-14 / GP-12).
-- Норма дня D — hifz_pace_target с «прочитано до D» на момент D (сегодня — p_now, прошлый день — 23:59, но не позже
-- начала урока: день урока считается внутри сдаваемой части).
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

  -- Порядковый номер части: 2 на неделю, B после A
  seq_cur := (cur_w - date '2000-01-02') / 7 * 2 + (cur_pt = 'B')::int;
  seq_sel := (w - date '2000-01-02') / 7 * 2 + (pt = 'B')::int;
  if seq_cur - seq_sel not between 0 and 8 then raise exception 'out_of_range'; end if;
  v_prev := case when seq_cur - seq_sel < 8 then
    case when pt = 'B' then jsonb_build_object('week', w, 'part', 'A') else jsonb_build_object('week', w - 7, 'part', 'B') end end;
  v_next := case when seq_sel < seq_cur then
    case when pt = 'A' then jsonb_build_object('week', w, 'part', 'B') else jsonb_build_object('week', w + 7, 'part', 'A') end end;

  v_from := hifz_part_start(g, w, pt);
  v_to := hifz_part_end(g, w, pt);
  v_done := p_now >= v_to;
  v_assigned := (ensure_group_week(g, w)).page_a is not null;

  select coalesce(jsonb_agg(d::date order by d), '[]'::jsonb) into v_days
  from generate_series(bishkek_date(v_from), least(bishkek_date(v_to), today), interval '1 day') d;

  -- Одна выборка прочтений части по группе: по дням (снимок на p_now) и итог к уроку (снимок на v_to)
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
  ), lesson as (
    select rd.user_id, count(*)::int n
    from rd
    where (rd.undone_at is null or rd.undone_at > v_to) and rd.read_at <= v_to and rd.created_at <= v_to
    group by 1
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
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'name', ros.name,
             'me', ros.user_id is not distinct from p_viewer,
             'reps', ros.reps,
             'total', coalesce((select sum(n) from per_day p where p.user_id = ros.user_id), 0)::int,
             'lesson', case when v_done then jsonb_build_object(
                          'read', coalesce(l.n, 0),
                          'reached', coalesce(l.n, 0) >= ros.reps) end,
             'days', (select coalesce(jsonb_agg(jsonb_build_object(
                         'date', gr.d,
                         'read', gr.day_n,
                         'total', gr.before + gr.day_n,
                         'norm', hifz_pace_target(gr.reps, gr.before + gr.day_n, gr.before, gr.t_d, v_from, v_to),
                         'done', gr.day_n >= hifz_pace_target(gr.reps, gr.before + gr.day_n, gr.before, gr.t_d, v_from, v_to),
                         'goal', gr.before >= gr.reps) order by gr.d), '[]'::jsonb)
                      from grid gr where gr.user_id = ros.user_id))
           -- user_id — только устазу и владельцу: переход в карточку ученика (GP-21); ученику не отдаётся (GP-17)
           || case when p_staff then jsonb_build_object('user_id', ros.user_id) else '{}'::jsonb end
           order by ros.name, ros.user_id), '[]'::jsonb)
  into v_students
  from ros left join lesson l on l.user_id = ros.user_id;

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

-- ===== Публичный RPC экрана «Прогресс группы» =====
-- Любой текущий участник своей группы (ученик, устаз, владелец). Чужая группа, посторонний, удалённый (строки
-- gym_members нет, AC-45) → forbidden (GP-20…23). Аноним — гранта нет.
create or replace function public.group_progress(p_gym uuid, p_week date default null, p_part text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not exists (select 1 from gym_members where gym_id = p_gym and user_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  return hifz_group_progress(p_gym, p_week, p_part, now(), auth.uid(), is_group_staff(p_gym));
end $$;
revoke execute on function public.group_progress(uuid, date, text) from public, anon;
grant execute on function public.group_progress(uuid, date, text) to authenticated;
