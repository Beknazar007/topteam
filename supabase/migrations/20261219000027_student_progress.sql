-- Kazyk · Хифз: прогресс ученика за период, этап 1 (спека specs/student-progress.md, план specs/student-progress.plan.md).
-- Один RPC student_progress(p_user, p_from, p_to) отдаёт плитки итогов, ряд по дням для графика и — только самому
-- ученику, устазу и владельцу — «Задания за период». Прогресс видят все участники группы (решение человека 1), но
-- одногруппнику — только цифры (решение 2): ответ ему собирается из отдельного набора ключей, а не вырезается из
-- полного, чтобы новое поле не утекло случайно. RLS readings / week_pages / hifz_goals / word_marks не меняется.
-- «Прогресс группы» теперь отдаёт user_id всем ролям: строка ведёт на /progress/<id> (AC-2, меняет GP-17).
--
-- Миграция только добавляет таблицу и функции и заменяет тело hifz_group_progress; данные прода не меняет.
-- Ручной откат:
--   drop function if exists public.student_progress(uuid, date, date);
--   drop function if exists public.hifz_student_progress(uuid, uuid, date, date, timestamptz, boolean, boolean);
--   drop table if exists public.student_progress_views;
--   -- hifz_group_progress: повторно выполнить определение из 20261217000026_group_progress_totals.sql

-- ===== Метрика охвата этапа 1: кто чей прогресс открыл, одна строка на (кто, кого, день) =====
-- Отдельно от progress_views: у той PK (user_id, day), менять PK на проде — лишний риск.
create table if not exists public.student_progress_views (
  viewer_id  uuid not null references public.profiles on delete cascade,
  student_id uuid not null references public.profiles on delete cascade,
  gym_id     uuid not null references public.gyms on delete cascade,
  day        date not null,
  primary key (viewer_id, student_id, day)
);
alter table public.student_progress_views enable row level security;
revoke all on public.student_progress_views from anon, authenticated;

-- ===== «Прогресс группы»: user_id в строке у всех ролей (AC-2) =====
-- Тело — из миграции 026; единственное изменение — user_id отдаётся всегда, а не только staff. UUID без RLS-доступа
-- ничего не открывает, а нужен ученику для перехода на прогресс одногруппника. tg, страницы и сдача по-прежнему не отдаются.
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
    where (rd.undone_at is null or rd.undone_at > p_now) and rd.created_at <= p_now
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
             'user_id', ros.user_id,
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

-- ===== Прогресс ученика за период (внутренняя; время — параметр, чтобы тесты шли на фиксированных датах) =====
-- p_full — «Задания за период» (сам ученик, устаз, владелец); без него — только цифры (одногруппник, AC-14).
-- Прочтения попадают в период по read_at по Бишкеку (а не по неделе части); границы — timestamptz, чтобы работал
-- индекс readings_time_idx (user_id, read_at). Части периода — те, чей урок сдачи в периоде и уже начался (AC-12).
create or replace function public.hifz_student_progress(g uuid, u uuid, p_from date, p_to date, p_now timestamptz,
                                                        p_full boolean, p_me boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  today date := bishkek_date(p_now);
  t0 timestamptz; t1 timestamptz;
  v_name text;
  v_page int; v_goal int; v_days int;
  v_chart jsonb;
  v_pt int; v_pon int; v_pps int;
  v_ayahs int; v_mnew int; v_mfix int;
  v_base jsonb; v_parts jsonb; v_goals jsonb;
begin
  -- Проверки периода в порядке AC-7
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_range'; end if;
  if p_to > today then raise exception 'invalid_range'; end if;
  if p_to - p_from + 1 > 366 or p_from < today - 366 then raise exception 'range_too_long'; end if;

  t0 := p_from::timestamp at time zone 'Asia/Bishkek';
  t1 := (p_to + 1)::timestamp at time zone 'Asia/Bishkek';
  select display_name into v_name from profiles where id = u;

  -- Прочтения периода: страница и заучивание раздельно, дни с чтением и ряд по дням
  with rd as (
    select r.kind, bishkek_date(r.read_at) d
    from readings r
    where r.user_id = u and r.gym_id = g and r.undone_at is null and r.read_at >= t0 and r.read_at < t1
  ), per_day as (
    select d, count(*) filter (where kind = 'page')::int pg, count(*) filter (where kind = 'goal')::int gl
    from rd group by d
  )
  select coalesce((select sum(pg) from per_day), 0)::int,
         coalesce((select sum(gl) from per_day), 0)::int,
         (select count(*) from per_day)::int,
         (select jsonb_agg(jsonb_build_object('date', x.d::date, 'page', coalesce(p.pg, 0), 'goal', coalesce(p.gl, 0)) order by x.d)
          from generate_series(p_from, p_to, interval '1 day') x(d) left join per_day p on p.d = x.d::date)
  into v_page, v_goal, v_days, v_chart;

  -- Части периода: урок сдачи (конец части) внутри периода и уже начался; только недели, где у ученика есть строка
  -- Собираем части один раз в jsonb (без временной таблицы: безопасно для пула соединений), из него — плитки и список
  select coalesce(jsonb_agg(jsonb_build_object(
           'week', x.week, 'part', x.part, 'lesson_at', (extract(epoch from x.lesson_at) * 1000)::bigint, 'page', x.page,
           'reps', x.reps, 'count', x.cnt, 'on_time', x.on_cnt >= x.reps, 'passed', x.passed, 'comment', x.comment)
           order by x.lesson_at desc), '[]'::jsonb),
         count(*)::int, count(*) filter (where x.on_cnt >= x.reps)::int, count(*) filter (where x.passed is true)::int
  into v_parts, v_pt, v_pon, v_pps
  from (
    select wp.week_start week, pt.p part, hifz_part_end(g, wp.week_start, pt.p) lesson_at,
           case pt.p when 'A' then wp.page_a else wp.page_b end page, wp.reps,
           (select count(*) from readings r where r.user_id = u and r.gym_id = g and r.kind = 'page'
              and r.week_start = wp.week_start and r.part = pt.p and r.undone_at is null)::int cnt,
           (select count(*) from readings r where r.user_id = u and r.gym_id = g and r.kind = 'page'
              and r.week_start = wp.week_start and r.part = pt.p and r.undone_at is null and r.on_time)::int on_cnt,
           case pt.p when 'A' then wp.a_passed else wp.b_passed end passed,
           case pt.p when 'A' then wp.a_comment else wp.b_comment end comment
    from week_pages wp cross join (values ('A'), ('B')) pt(p)
    where wp.gym_id = g and wp.user_id = u and wp.week_start between p_from - 7 and p_to
      and bishkek_date(hifz_part_end(g, wp.week_start, pt.p)) between p_from and p_to
      and hifz_part_end(g, wp.week_start, pt.p) <= p_now
  ) x;

  -- Новые аяты: аяты фрагментов со «Сдал» в период минус уже покрытые «Сдал» до «С»
  with ps as (
    select gl.surah, gl.ayah_from, gl.ayah_to, bishkek_date(gl.verdict_at) vd
    from hifz_goals gl
    where gl.gym_id = g and gl.user_id = u and gl.status = 'passed' and gl.verdict_at is not null
  ), inside as (
    select distinct ps.surah, a.n from ps, generate_series(ps.ayah_from, ps.ayah_to) a(n) where ps.vd between p_from and p_to
  ), before as (
    select distinct ps.surah, a.n from ps, generate_series(ps.ayah_from, ps.ayah_to) a(n) where ps.vd < p_from
  )
  select count(*)::int into v_ayahs from (select * from inside except select * from before) x;

  -- Ошибки: созданные в период; исправленные в период (сейчас «Исправлено»). Удалённые строки не существуют.
  select count(*) filter (where bishkek_date(m.created_at) between p_from and p_to)::int,
         count(*) filter (where m.fixed and m.fixed_at is not null and bishkek_date(m.fixed_at) between p_from and p_to)::int
  into v_mnew, v_mfix
  from word_marks m where m.gym_id = g and m.user_id = u;

  -- Базовый ответ — только имя и цифры; его видит и одногруппник (AC-14). user_id, tg, страниц здесь нет никогда.
  v_base := jsonb_build_object(
    'name', v_name,
    'me', coalesce(p_me, false),
    'full', coalesce(p_full, false),
    'from', p_from,
    'to', p_to,
    'today', today,
    'server_now', (extract(epoch from p_now) * 1000)::bigint,
    'days_total', p_to - p_from + 1,
    'page_reads', v_page,
    'goal_reads', v_goal,
    'days_read', v_days,
    'parts_total', v_pt,
    'parts_on_time', v_pon,
    'parts_passed', v_pps,
    'new_ayahs', v_ayahs,
    'marks_new', v_mnew,
    'marks_fixed', v_mfix,
    'chart', coalesce(v_chart, '[]'::jsonb));
  if not coalesce(p_full, false) then return v_base; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', gl.id, 'surah', gl.surah, 'surah_name', s.name_ru, 'ayah_from', gl.ayah_from, 'ayah_to', gl.ayah_to,
           'due_date', gl.due_date, 'status', gl.status,
           'count', (select count(*) from readings r where r.user_id = gl.user_id and r.goal_id = gl.id and r.undone_at is null))
           order by gl.due_date desc, gl.created_at desc), '[]'::jsonb)
  into v_goals
  from hifz_goals gl join surahs s on s.n = gl.surah
  where gl.gym_id = g and gl.user_id = u and gl.due_date between p_from and p_to;

  return v_base || jsonb_build_object('tasks', jsonb_build_object('parts', v_parts, 'goals', v_goals));
end $$;
revoke execute on function public.hifz_student_progress(uuid, uuid, date, date, timestamptz, boolean, boolean)
  from public, anon, authenticated;

-- ===== Публичный RPC экрана /progress/:id =====
-- Право — «вызывающий состоит в той же группе, что и ученик» (решение 1). Несуществующий ученик, чужая группа,
-- посторонний и удалённый получают одно и то же forbidden: по ответу нельзя узнать, есть ли такой ученик.
create or replace function public.student_progress(p_user uuid, p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid; v_role text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id, role into g, v_role from gym_members where user_id = p_user;
  if g is null or not exists (select 1 from gym_members where gym_id = g and user_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  if v_role <> 'student' then raise exception 'not_a_student'; end if;
  perform ensure_week(g, p_user, hifz_week_at(g, now()));  -- бэкфилл прошлых недель, как в student_stats
  insert into student_progress_views (viewer_id, student_id, gym_id, day)
  values (auth.uid(), p_user, g, bishkek_today()) on conflict do nothing;
  return hifz_student_progress(g, p_user, p_from, p_to, now(),
                               p_user = auth.uid() or is_group_staff(g), p_user = auth.uid());
end $$;
revoke execute on function public.student_progress(uuid, date, date) from public, anon;
grant execute on function public.student_progress(uuid, date, date) to authenticated;
