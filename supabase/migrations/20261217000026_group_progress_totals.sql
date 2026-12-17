-- Kazyk · Хифз: «Прогресс группы» — итог части считает все прочтения части (поправка человека 2026-12-17).
-- Было (миграция 025): «итог к уроку» — снимок на начало урока сдачи, и у ученика, дочитавшего часть на уроке,
-- в прогрессе группы стояло 23/30 «не дошёл», а в карточке ученика — 30/30 «готов». Устаз смотрит прогресс во время
-- урока, поэтому итог части теперь совпадает со student_week: все неотменённые прочтения части на момент запроса.
-- Урочное сообщение бота в чат (hifz_chat_reports) по-прежнему снимок на начало урока — не меняется.
--
-- Меняется только тело hifz_group_progress (сигнатура и права те же), данные прода не трогаются.
-- Ручной откат: повторно выполнить определение hifz_group_progress из 20261217000025_group_progress.sql.

-- ===== Прогресс части (внутренняя; время — параметр, как у hifz_chat_reports) =====
-- p_week = null — часть по умолчанию (GP-9): в день урока после его начала — только что сданная часть и «итог к уроку»,
-- иначе текущая часть и «сегодня». Явная часть — не в будущем и не старше 8 частей (4 недели, GP-14).
-- Прочтения — снимок на p_now теми же условиями, что в ростере бота (совпадает со student_week на now(), GP-8);
-- «итог части» (lesson, после начала урока сдачи) — все прочтения части на p_now, включая дочитанные на уроке (GP-12).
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

  -- Одна выборка прочтений части по группе: по дням и итог части (оба — на p_now)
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
    -- Итог части — все неотменённые прочтения части на момент запроса, как «count» в student_week (карточка ученика):
    -- ученики дочитывают часть прямо на уроке, и устаз смотрит итог во время урока (поправка 2026-12-17).
    -- Снимок на начало урока остаётся только в урочном сообщении бота (hifz_chat_reports).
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
