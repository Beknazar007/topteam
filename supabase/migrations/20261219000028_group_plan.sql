-- Kazyk · Хифз: план страниц группы до Орозо, этап 2 (спека specs/student-progress.md, план specs/student-progress.plan.md).
-- План хранит только метаданные: название, первую неделю, необязательную дату «До», время напоминания. Страниц недель
-- он НЕ хранит: страница любой недели плана — та же ленивая цепочка группы, что в ensure_group_week (AC-23), поэтому
-- «Изменить для всех» на текущей неделе сам сдвигает весь план. Поправки будущих недель (другая страница или «повтор»)
-- лежат в group_week_overrides — это свойство цепочки группы, а не плана: после удаления плана они остаются (AC-28).
-- Шаг цепочки («+2», «повтор», «своя страница») — одна функция hifz_group_step: её вызывают и ensure_group_week
-- (запись прошлых и текущей недель), и чистый расчёт плана hifz_plan_parts (будущее, без записи) — они не расходятся.
-- Ежедневное напоминание о плане и недельный отчёт «Прочитали / Не прочитали» в Telegram-группу — по cron hifz-plan.
--
-- Решения человека 2026-12-19: «Удалить план» — мягкое удаление (deleted_at); время напоминания по умолчанию 13:00;
-- в отчёте в Telegram-группу имена отмечаются упоминанием (payload несёт tg_id, разметку делает chat-report-texts.ts).
-- ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ: формулировки ru/ky сообщений о плане (AC-27, AC-32, AC-33) и отчёта (AC-37).
--
-- Миграция только добавляет таблицы, колонку, индекс и функции; заменяет тела ensure_group_week и claim_notifications
-- и расширяет ограничение chat_reports.kind. Данные прода не меняет: пока у группы нет поправок, цепочка прежняя (+2).
-- Ручной откат:
--   select cron.unschedule('hifz-plan');
--   drop function if exists public.hifz_plan_tick(), public.hifz_plan_chat_reports(timestamptz), public.hifz_plan_reminders(timestamptz),
--     public.group_plan(uuid), public.group_plan_preview(uuid, date, int, date), public.create_group_plan(uuid, text, date, date, int, time),
--     public.update_group_plan(uuid, text, date, time), public.delete_group_plan(uuid), public.set_plan_week(uuid, date, text, int),
--     public.hifz_group_plan_json(uuid, uuid, timestamptz), public.hifz_plan_summary(uuid, date, int, date),
--     public.hifz_plan_notify(public.group_plans, text, text),
--     public.hifz_plan_state(public.group_plans, timestamptz, uuid), public.hifz_plan_check(uuid, text, date, date, int, timestamptz, boolean),
--     public.hifz_plan_parts(uuid, date, int, date);
--   -- ensure_group_week и claim_notifications: повторно выполнить определения из …023 и …020; затем
--   drop function if exists public.hifz_group_step(uuid, date, int);
--   drop index if exists public.notifications_plan_once;
--   delete from public.chat_reports where kind = 'plan';
--   alter table public.chat_reports drop constraint chat_reports_kind_check;
--   alter table public.chat_reports add constraint chat_reports_kind_check check (kind in ('daily', 'lesson'));
--   drop table if exists public.group_week_overrides, public.group_plans;
--   alter table public.profiles drop column if exists notify_plan;

-- ===== Таблицы =====
create table if not exists public.group_plans (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms on delete cascade,
  title       text not null check (char_length(btrim(title)) between 2 and 80),
  start_week  date not null check (extract(dow from start_week) = 0),
  due_date    date,                                   -- null = «Дата пока неизвестна» (решение человека 4)
  remind_at   time not null default '13:00' check (remind_at between '05:00' and '21:00'),
  created_by  uuid references public.profiles on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz                             -- «Удалить план» не стирает строку (метрика спеки, решение 13)
);
create index if not exists group_plans_gym_idx on public.group_plans (gym_id, created_at desc) where deleted_at is null;

-- Поправка недели группы: 'page' — страница A этой недели (дальше +2 от неё), 'repeat' — те же страницы, что на прошлой.
create table if not exists public.group_week_overrides (
  gym_id     uuid not null references public.gyms on delete cascade,
  week_start date not null check (extract(dow from week_start) = 0),
  kind       text not null check (kind in ('page', 'repeat')),
  page_a     int check (page_a between 1 and 604),
  check ((kind = 'page') = (page_a is not null)),
  set_by     uuid references public.profiles on delete set null,
  set_at     timestamptz not null default now(),
  primary key (gym_id, week_start)
);

-- План и поправки видят участники группы (AC-41); посторонний и чужая группа — ничего. Запись — только RPC.
alter table public.group_plans enable row level security;
alter table public.group_week_overrides enable row level security;
revoke all on public.group_plans, public.group_week_overrides from anon;
revoke insert, update, delete on public.group_plans, public.group_week_overrides from authenticated;
grant select on public.group_plans, public.group_week_overrides to authenticated;
drop policy if exists "group_plans: участники группы" on public.group_plans;
create policy "group_plans: участники группы" on public.group_plans
  for select to authenticated using (public.is_gym_member(gym_id));
drop policy if exists "group_week_overrides: участники группы" on public.group_week_overrides;
create policy "group_week_overrides: участники группы" on public.group_week_overrides
  for select to authenticated using (public.is_gym_member(gym_id));

-- Переключатель «План группы» в «Ещё» (AC-36): по умолчанию включён; ученик правит только себе (политика «правлю себя»)
alter table public.profiles add column if not exists notify_plan boolean not null default true;
grant update (notify_plan) on public.profiles to authenticated;

-- Отчёт плана в Telegram-группу — третий вид строки журнала (AC-37)
alter table public.chat_reports drop constraint if exists chat_reports_kind_check;
alter table public.chat_reports add constraint chat_reports_kind_check check (kind in ('daily', 'lesson', 'plan'));

-- Не больше одного сообщения о плане каждого вида на ссылку (день, план, дата) — повторный cron упирается в индекс
create unique index if not exists notifications_plan_once on public.notifications (user_id, kind, ref)
  where kind in ('hifz_plan_new', 'hifz_plan_due', 'hifz_plan_day');

-- ===== Шаг цепочки страниц группы (внутренняя) =====
-- Неделя w после недели со страницей A = prev_a: поправка 'page' — её страница, 'repeat' — та же prev_a,
-- без поправки — +2 (после 604 — 1, то же, что ((prev_a + 2 − 1) % 604) + 1 в миграции 023).
create or replace function public.hifz_group_step(g uuid, w date, prev_a int)
returns table (page_a int, kind text, set_by uuid)
language sql stable security definer set search_path = public as $$
  select case o.kind when 'page' then o.page_a when 'repeat' then prev_a else ((prev_a + 1) % 604) + 1 end,
         o.kind, o.set_by
  from (select 1) x left join group_week_overrides o on o.gym_id = g and o.week_start = w
$$;
revoke execute on function public.hifz_group_step(uuid, date, int) from public, anon, authenticated;

-- ===== Ленивая неделя группы: тело из 023, шаг — hifz_group_step =====
-- Пока поправок нет, поведение прежнее (+2). Запись — только прошлых и текущей недель; поправки ставятся только на
-- недели позже текущей, поэтому поправка не может переписать уже записанную неделю.
create or replace function public.ensure_group_week(g uuid, w date) returns public.group_week_pages
language plpgsql security definer set search_path = public as $$
declare
  r group_week_pages;
  st record;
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
    select * into st from hifz_group_step(g, r.week_start, r.page_a);
    r.page_a := st.page_a;
    r.page_b := (r.page_a % 604) + 1;
    r.auto := st.kind is null; r.set_by := st.set_by; r.set_at := now();
    if r.week_start <= cur then
      insert into group_week_pages select r.* on conflict do nothing;
    end if;
  end loop;
  return r;
end $$;
revoke execute on function public.ensure_group_week(uuid, date) from public, anon, authenticated;

-- ===== Части плана (внутренняя, чистая — без записи) =====
-- Старт: p_start_page (предпросмотр или «Изменить для всех» при создании), иначе записанная неделя p_start, иначе
-- шаги hifz_group_step от последней записанной недели до p_start. Дальше: записанная неделя — как есть, иначе шаг.
-- Страницы группы нет вовсе — пусто. Не больше 70 недель (план ≤ 366 дней + до 8 недель назад).
create or replace function public.hifz_plan_parts(g uuid, p_start date, p_start_page int, p_until date)
returns table (week_start date, part text, page int, override text, part_end timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  a int; w date := p_start; lw date; ov text; st record; n int := 0;
begin
  if p_start is null or p_until is null or p_until < p_start then return; end if;
  if p_start_page is not null then
    a := p_start_page;
  else
    select x.page_a into a from group_week_pages x where x.gym_id = g and x.week_start = p_start;
    if a is null then
      select x.week_start, x.page_a into lw, a from group_week_pages x where x.gym_id = g and x.week_start < p_start
      order by x.week_start desc limit 1;
      if a is null then return; end if;
      while lw < p_start loop
        lw := lw + 7;
        select * into st from hifz_group_step(g, lw, a);
        a := st.page_a;
      end loop;
    end if;
  end if;
  select o.kind into ov from group_week_overrides o where o.gym_id = g and o.week_start = w;
  loop
    week_start := w; override := ov;
    part := 'A'; page := a; part_end := hifz_part_end(g, w, 'A'); return next;
    part := 'B'; page := (a % 604) + 1; part_end := hifz_part_end(g, w, 'B'); return next;
    n := n + 1;
    w := w + 7;
    exit when w > p_until or n >= 70;
    if exists (select 1 from group_week_pages x where x.gym_id = g and x.week_start = w) then
      select x.page_a into a from group_week_pages x where x.gym_id = g and x.week_start = w;
      select o.kind into ov from group_week_overrides o where o.gym_id = g and o.week_start = w;
    else
      select * into st from hifz_group_step(g, w, a);
      a := st.page_a; ov := st.kind;
    end if;
  end loop;
end $$;
revoke execute on function public.hifz_plan_parts(uuid, date, int, date) from public, anon, authenticated;

-- ===== Итог плана для текстов и предпросмотра (внутренняя): W недель, N страниц, первая и последняя =====
-- Без даты — только первая страница (W, N, последняя — null): итог появится, когда будет дата.
create or replace function public.hifz_plan_summary(g uuid, p_start date, p_page int, p_due date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_cut timestamptz := (p_due + time '23:59') at time zone 'Asia/Bishkek';
  v_first int; v jsonb;
begin
  select page into v_first from hifz_plan_parts(g, p_start, p_page, p_start) where part = 'A';
  if p_due is null then
    return jsonb_build_object('w', null, 'n', null, 'first', v_first, 'last', null);
  end if;
  select jsonb_build_object(
           'w', count(distinct x.week_start),
           'n', count(distinct x.page),
           'first', v_first,
           'last', (array_agg(x.page order by x.part_end desc))[1])
  into v
  from hifz_plan_parts(g, p_start, p_page, p_due - extract(dow from p_due)::int) x
  where x.part_end <= v_cut;
  return v;
end $$;
revoke execute on function public.hifz_plan_summary(uuid, date, int, date) from public, anon, authenticated;

-- ===== Проверки плана (внутренняя) — порядок кодов как в AC-20 =====
-- p_new = false — правка: первая неделя и страница не проверяются (они не меняются, AC-27).
create or replace function public.hifz_plan_check(g uuid, p_title text, p_due date, p_start date, p_page int,
                                                  p_now timestamptz, p_new boolean) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  cur_w date := hifz_week_at(g, p_now);
  today date := bishkek_date(p_now);
  v_page int;
begin
  if p_title is null or char_length(btrim(p_title)) not between 2 and 80 then raise exception 'invalid_name'; end if;
  if p_new then
    if p_start is null or extract(dow from p_start) <> 0 or p_start > cur_w or p_start < cur_w - 56 then
      raise exception 'invalid_week';
    end if;
    if p_start < cur_w and not exists (select 1 from hifz_plan_parts(g, p_start, null, p_start)) then
      raise exception 'invalid_week';  -- на прошлой неделе у группы не было страницы (AC-21)
    end if;
    if p_start = cur_w then
      if p_page is not null and (p_page < 1 or p_page > 604) then raise exception 'invalid_page'; end if;
      if p_page is null and not exists (select 1 from hifz_plan_parts(g, p_start, null, p_start)) then
        raise exception 'invalid_page';  -- у группы нет страницы — поле обязательно (AC-19)
      end if;
      v_page := p_page;
    end if;
  end if;
  if p_due is not null then
    if p_due <= today then raise exception 'invalid_due'; end if;
    if p_due > today + 366 then raise exception 'range_too_long'; end if;
    if not exists (select 1 from hifz_plan_parts(g, p_start, v_page, p_due - extract(dow from p_due)::int) x
                   where x.part_end <= (p_due + time '23:59') at time zone 'Asia/Bishkek') then
      raise exception 'invalid_due';  -- до этой даты нет ни одного урока
    end if;
  end if;
end $$;
revoke execute on function public.hifz_plan_check(uuid, text, date, date, int, timestamptz, boolean) from public, anon, authenticated;

-- ===== Состояние плана: недели, P, N, W, X и цифры учеников (внутренняя; время — параметр) =====
-- «Прочитана» (r) — страница пройденной части, где у ученика была эта же страница и набрана его цель (все неотменённые
-- прочтения части). «Сдана» (s) — «Сдал» в части плана с той же страницей. Своя страница ученика не засчитывается.
-- Сравниваем номер страницы, а не флаг personal: так верно считаются импортированные недели и совпавшая «своя» страница.
-- В ответе строки учеников — только имя и цифры (решение 2); tg_id не отдаётся.
create or replace function public.hifz_plan_state(p_plan public.group_plans, p_now timestamptz, p_viewer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid := p_plan.gym_id;
  cur_w date := hifz_week_at(g, p_now);
  today date := bishkek_date(p_now);
  v_due date := p_plan.due_date;
  v_until date;
  v_cut timestamptz;
  v_parts jsonb; v_weeks jsonb; v_students jsonb;
  v_p int; v_n int; v_w int; v_x int; v_first int; v_last int; v_last_passed int;
begin
  if v_due is not null then
    v_until := v_due - extract(dow from v_due)::int;
    v_cut := (v_due + time '23:59') at time zone 'Asia/Bishkek';
  else
    v_until := cur_w + 56;  -- прошедшие недели, текущая и 8 следующих (AC-24)
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'week_start', x.week_start, 'part', x.part, 'page', x.page, 'override', x.override,
           'part_end', x.part_end,
           'in_plan', v_cut is null or x.part_end <= v_cut,
           'passed', (v_cut is null or x.part_end <= v_cut) and x.part_end <= p_now)
           order by x.part_end), '[]'::jsonb)
  into v_parts
  from hifz_plan_parts(g, p_plan.start_week, null, v_until) x;

  with pt as (
    select * from jsonb_to_recordset(v_parts) as t(week_start date, part text, page int, override text,
                                                   part_end timestamptz, in_plan boolean, passed boolean)
  )
  select count(distinct page) filter (where passed),
         count(distinct page) filter (where in_plan),
         count(distinct week_start) filter (where in_plan),
         count(distinct week_start) filter (where in_plan and not passed),
         (array_agg(page order by part_end) filter (where part = 'A'))[1],
         (array_agg(page order by part_end desc) filter (where in_plan))[1],
         (array_agg(page order by part_end desc) filter (where passed))[1]
  into v_p, v_n, v_w, v_x, v_first, v_last, v_last_passed
  from pt;

  -- Недели: с датой — только недели хотя бы с одной частью плана; без даты — все до cur_w + 8 недель
  with pt as (
    select * from jsonb_to_recordset(v_parts) as t(week_start date, part text, page int, override text,
                                                   part_end timestamptz, in_plan boolean, passed boolean)
  ), wk as (
    select week_start,
           max(page) filter (where part = 'A') page_a, max(page) filter (where part = 'B') page_b,
           bool_or(in_plan) filter (where part = 'A') a_in, bool_or(in_plan) filter (where part = 'B') b_in,
           max(part_end) filter (where part = 'A') a_end, max(part_end) filter (where part = 'B') b_end,
           max(override) override
    from pt group by week_start
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'week_start', week_start, 'page_a', page_a, 'page_b', page_b, 'a_in', a_in, 'b_in', b_in,
           'a_end', (extract(epoch from a_end) * 1000)::bigint, 'b_end', (extract(epoch from b_end) * 1000)::bigint,
           'current', week_start = cur_w, 'past', week_start < cur_w, 'override', override) order by week_start), '[]'::jsonb)
  into v_weeks
  from wk where a_in or b_in;

  -- Ученики — текущие участники с ролью «ученик»; одна выборка прочтений по группе (readings_gym_part_idx)
  with pp as (
    select * from jsonb_to_recordset(v_parts) as t(week_start date, part text, page int, override text,
                                                   part_end timestamptz, in_plan boolean, passed boolean)
    where in_plan and week_start <= cur_w
  ), st as (
    select gm.user_id, p.display_name name from gym_members gm join profiles p on p.id = gm.user_id
    where gm.gym_id = g and gm.role = 'student'
  ), rd as (
    select r.user_id, r.week_start, r.part, count(*)::int n
    from readings r
    where r.gym_id = g and r.kind = 'page' and r.undone_at is null
      and r.week_start between p_plan.start_week and cur_w
    group by 1, 2, 3
  ), x as (
    select st.user_id, st.name, pp.page, pp.passed pdone, wp.reps, coalesce(rd.n, 0) n,
           case pp.part when 'A' then wp.page_a else wp.page_b end wpage,
           case pp.part when 'A' then wp.a_passed else wp.b_passed end vpassed
    from st cross join pp
    left join week_pages wp on wp.gym_id = g and wp.user_id = st.user_id and wp.week_start = pp.week_start
    left join rd on rd.user_id = st.user_id and rd.week_start = pp.week_start and rd.part = pp.part
  ), agg as (
    select st.user_id, st.name,
           (select count(distinct x.page) from x where x.user_id = st.user_id and x.pdone and x.wpage = x.page and x.n >= x.reps)::int r,
           (select count(distinct x.page) from x where x.user_id = st.user_id and x.wpage = x.page and x.vpassed is true)::int s
    from st
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'name', name, 'r', r, 's', s,
                                               'me', user_id is not distinct from p_viewer) order by name, user_id), '[]'::jsonb)
  into v_students from agg;

  return jsonb_build_object(
    'weeks', v_weeks,
    'more_after', v_due is null,
    'p', coalesce(v_p, 0),
    'n', case when v_due is not null then coalesce(v_n, 0) end,
    'w', case when v_due is not null then coalesce(v_w, 0) end,
    'x', case when v_due is not null then coalesce(v_x, 0) end,
    'first', v_first,
    'last', case when v_due is not null then v_last end,
    'last_passed', v_last_passed,
    'cur_week', cur_w,
    'today', today,
    'students', v_students);
end $$;
revoke execute on function public.hifz_plan_state(public.group_plans, timestamptz, uuid) from public, anon, authenticated;

-- ===== Ответ экрана /plan (внутренняя) =====
-- План — последний не удалённый: действующий (без даты или «До» не раньше сегодня) или завершённый ≤ 90 дней назад.
-- start_options (текущая и до 8 прошлых недель со страницей группы) и group_page — только устазу и владельцу
-- и только когда действующего плана нет (для шторки создания).
create or replace function public.hifz_group_plan_json(g uuid, p_viewer uuid, p_now timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pl group_plans;
  today date := bishkek_date(p_now);
  cur_w date := hifz_week_at(g, p_now);
  v_staff boolean := p_viewer is not null and exists (select 1 from gym_members where gym_id = g and user_id = p_viewer
                                                       and role in ('ustaz', 'owner'));
  v_active boolean;
  v jsonb;
begin
  select * into pl from group_plans
  where gym_id = g and deleted_at is null and (due_date is null or due_date >= today - 90)
  order by created_at desc limit 1;
  v_active := pl.id is not null and (pl.due_date is null or pl.due_date >= today);
  v := jsonb_build_object(
    'staff', v_staff,
    'cur_week', cur_w,
    'today', today,
    'plan', case when pl.id is not null then jsonb_build_object(
              'id', pl.id, 'title', pl.title, 'due_date', pl.due_date, 'remind_at', to_char(pl.remind_at, 'HH24:MI'),
              'start_week', pl.start_week, 'status', case when v_active then 'active' else 'done' end) end,
    'state', case when pl.id is not null then hifz_plan_state(pl, p_now, p_viewer) end);
  if v_staff and not v_active then
    v := v || jsonb_build_object(
      'group_page', (select page from hifz_plan_parts(g, cur_w, null, cur_w) where part = 'A'),
      'start_options', (
        select coalesce(jsonb_agg(jsonb_build_object('week', w::date, 'page_a',
                 (select page from hifz_plan_parts(g, w::date, null, w::date) where part = 'A')) order by w desc), '[]'::jsonb)
        from generate_series(cur_w - 56, cur_w, interval '7 days') w
        where w::date = cur_w or exists (select 1 from group_week_pages x where x.gym_id = g and x.week_start = w::date)));
  end if;
  return v;
end $$;
revoke execute on function public.hifz_group_plan_json(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ===== Сообщение о плане ученикам (внутренняя): AC-32 (новый план) и AC-27 (дата) =====
-- Получатели — ученики группы с включёнными «Напоминаниями» и «Планом группы» (AC-36); устазу и владельцу — нет.
create or replace function public.hifz_plan_notify(p_plan public.group_plans, p_kind text, p_ref text) returns int
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := hifz_plan_summary(p_plan.gym_id, p_plan.start_week, null, p_plan.due_date);
  v_due text := to_char(p_plan.due_date, 'DD.MM');
  v_ru text; v_ky text; k int;
begin
  if p_kind = 'hifz_plan_new' and p_plan.due_date is not null then
    v_ru := format('📅 План группы «%s»: до %s — %s нед., %s стр. (стр. %s → %s).', p_plan.title, v_due, s->>'w', s->>'n', s->>'first', s->>'last');
    v_ky := format('📅 Топтун планы «%s»: %s чейин — %s апта, %s бет (%s-беттен %s-бетке чейин).', p_plan.title, v_due, s->>'w', s->>'n', s->>'first', s->>'last');
  elsif p_kind = 'hifz_plan_new' then
    v_ru := format('📅 План группы «%s»: каждую неделю 2 страницы, начиная со стр. %s. Дату окончания устаз поставит позже.', p_plan.title, s->>'first');
    v_ky := format('📅 Топтун планы «%s»: ар апта 2 бет, %s-беттен баштап. Аяктоо күнүн устаз кийин коёт.', p_plan.title, s->>'first');
  else
    v_ru := format('📅 %s: дата — %s. К ней — %s стр. (стр. %s → %s).', p_plan.title, v_due, s->>'n', s->>'first', s->>'last');
    v_ky := format('📅 %s: күнү — %s. Ага чейин — %s бет (%s-беттен %s-бетке чейин).', p_plan.title, v_due, s->>'n', s->>'first', s->>'last');
  end if;
  insert into notifications (user_id, kind, text, ref)
  select p.id, p_kind, case when p.lang = 'ky' then v_ky else v_ru end, p_ref
  from gym_members gm join profiles p on p.id = gm.user_id
  where gm.gym_id = p_plan.gym_id and gm.role = 'student' and p.notify and p.notify_plan
  on conflict do nothing;
  get diagnostics k = row_count;
  return k;
end $$;
revoke execute on function public.hifz_plan_notify(public.group_plans, text, text) from public, anon, authenticated;

-- ===== RPC: план группы (все участники группы) =====
-- Несуществующая и чужая группа — одинаковый forbidden (AC-42).
create or replace function public.group_plan(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not exists (select 1 from gym_members where gym_id = p_gym and user_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  return hifz_group_plan_json(p_gym, auth.uid(), now());
end $$;
revoke execute on function public.group_plan(uuid) from public, anon;
grant execute on function public.group_plan(uuid) to authenticated;

-- ===== RPC: живой итог в шторке создания (устаз и владелец) =====
create or replace function public.group_plan_preview(p_gym uuid, p_start date, p_page int, p_due date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur_w date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_plan_check(p_gym, 'ok', p_due, p_start, p_page, now(), true);
  cur_w := hifz_week_at(p_gym, now());
  return hifz_plan_summary(p_gym, p_start, case when p_start = cur_w then p_page end, p_due);
end $$;
revoke execute on function public.group_plan_preview(uuid, date, int, date) from public, anon;
grant execute on function public.group_plan_preview(uuid, date, int, date) to authenticated;

-- ===== RPC: создать план (AC-18…AC-21, AC-32) =====
-- Текущая первая неделя со страницей, отличной от страницы группы, — это «Изменить для всех» (AC-21): set_group_page
-- сам проверяет права ещё раз (auth.uid() тот же). Прошлые строки group_week_pages не меняются.
create or replace function public.create_group_plan(p_gym uuid, p_title text, p_due date, p_start date, p_page int, p_remind time)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur_w date; pl group_plans; v_group int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform 1 from gyms where id = p_gym for update;  -- два устаза одновременно не создадут два плана
  perform hifz_plan_check(p_gym, p_title, p_due, p_start, p_page, now(), true);
  if p_remind is not null and (p_remind < time '05:00' or p_remind > time '21:00') then raise exception 'invalid_time'; end if;
  if exists (select 1 from group_plans where gym_id = p_gym and deleted_at is null
             and (due_date is null or due_date >= bishkek_today())) then
    raise exception 'plan_exists';
  end if;
  cur_w := hifz_week_at(p_gym, now());
  if p_start = cur_w and p_page is not null then
    v_group := (ensure_group_week(p_gym, cur_w)).page_a;
    if v_group is distinct from p_page then perform set_group_page(p_gym, p_page); end if;
  end if;
  insert into group_plans (gym_id, title, start_week, due_date, remind_at, created_by)
  values (p_gym, btrim(p_title), p_start, p_due, coalesce(p_remind, time '13:00'), auth.uid())
  returning * into pl;
  perform hifz_plan_notify(pl, 'hifz_plan_new', pl.id::text);
  return hifz_group_plan_json(p_gym, auth.uid(), now());
end $$;
revoke execute on function public.create_group_plan(uuid, text, date, date, int, time) from public, anon;
grant execute on function public.create_group_plan(uuid, text, date, date, int, time) to authenticated;

-- ===== RPC: изменить план — название, «До» (null = «Дата пока неизвестна»), время (AC-27) =====
create or replace function public.update_group_plan(p_gym uuid, p_title text, p_due date, p_remind time) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pl group_plans; v_old date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  select * into pl from group_plans where gym_id = p_gym and deleted_at is null order by created_at desc limit 1 for update;
  if pl.id is null then raise exception 'no_plan'; end if;
  if pl.due_date is not null and pl.due_date < bishkek_today() then raise exception 'plan_closed'; end if;
  perform hifz_plan_check(p_gym, p_title, p_due, pl.start_week, null, now(), false);
  if p_remind is null or p_remind < time '05:00' or p_remind > time '21:00' then raise exception 'invalid_time'; end if;
  v_old := pl.due_date;
  update group_plans set title = btrim(p_title), due_date = p_due, remind_at = p_remind, updated_at = now()
  where id = pl.id returning * into pl;
  if p_due is not null and p_due is distinct from v_old then
    perform hifz_plan_notify(pl, 'hifz_plan_due', pl.id || ':' || p_due);
  end if;
  return hifz_group_plan_json(p_gym, auth.uid(), now());
end $$;
revoke execute on function public.update_group_plan(uuid, text, date, time) from public, anon;
grant execute on function public.update_group_plan(uuid, text, date, time) to authenticated;

-- ===== RPC: удалить план (AC-28) — только скрыть: поправки недель и страницы группы остаются =====
create or replace function public.delete_group_plan(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  select id into v_id from group_plans where gym_id = p_gym and deleted_at is null order by created_at desc limit 1;
  if v_id is null then raise exception 'no_plan'; end if;
  update group_plans set deleted_at = now(), updated_at = now() where id = v_id;
  return hifz_group_plan_json(p_gym, auth.uid(), now());
end $$;
revoke execute on function public.delete_group_plan(uuid) from public, anon;
grant execute on function public.delete_group_plan(uuid) to authenticated;

-- ===== RPC: поправка будущей недели (AC-26) =====
-- p_mode: 'page' — страница A (следующие недели +2 от неё), 'repeat' — те же страницы, что на прошлой неделе,
-- 'auto' — «Как по плану» (снять поправку). Текущая и прошедшие недели — week_closed: их меняет «Изменить для всех».
create or replace function public.set_plan_week(p_gym uuid, p_week date, p_mode text, p_page int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur_w date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  if p_week is null or extract(dow from p_week) <> 0 then raise exception 'bad_week'; end if;
  cur_w := hifz_week_at(p_gym, now());
  if p_week <= cur_w then raise exception 'week_closed'; end if;
  if p_week > cur_w + 371 then raise exception 'range_too_long'; end if;
  if p_mode is null or p_mode not in ('page', 'repeat', 'auto') then raise exception 'invalid_mode'; end if;
  if p_mode = 'page' and (p_page is null or p_page < 1 or p_page > 604) then raise exception 'invalid_page'; end if;
  if p_mode = 'auto' then
    delete from group_week_overrides where gym_id = p_gym and week_start = p_week;
  else
    insert into group_week_overrides (gym_id, week_start, kind, page_a, set_by, set_at)
    values (p_gym, p_week, p_mode, case when p_mode = 'page' then p_page end, auth.uid(), now())
    on conflict (gym_id, week_start) do update
      set kind = excluded.kind, page_a = excluded.page_a, set_by = excluded.set_by, set_at = excluded.set_at;
  end if;
  return hifz_group_plan_json(p_gym, auth.uid(), now());
end $$;
revoke execute on function public.set_plan_week(uuid, date, text, int) from public, anon;
grant execute on function public.set_plan_week(uuid, date, text, int) to authenticated;

-- ===== Ежедневное напоминание о плане (AC-33; только cron) =====
-- Окно — [время напоминания, +3 ч): сервер опоздал больше чем на 3 часа — в этот день сообщения нет.
-- Не больше одного в день (ref = план:дата, уникальный индекс). Состояние плана считается один раз на план.
create or replace function public.hifz_plan_reminders(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  pl group_plans;
  today date; t timestamptz; v_ref text;
  st jsonb; wk jsonb; v_p int; v_left int;
  v_n int := 0; k int;
begin
  for pl in
    select * from group_plans where deleted_at is null and (due_date is null or due_date >= bishkek_date(p_now))
  loop
    today := bishkek_date(p_now);
    t := (today + pl.remind_at) at time zone 'Asia/Bishkek';
    continue when p_now < t or p_now >= t + interval '3 hours';
    v_ref := pl.id || ':' || today;
    continue when not exists (
      select 1 from gym_members gm join profiles p on p.id = gm.user_id
      where gm.gym_id = pl.gym_id and gm.role = 'student' and p.notify and p.notify_plan
        and not exists (select 1 from notifications n where n.user_id = gm.user_id and n.kind = 'hifz_plan_day' and n.ref = v_ref));
    st := hifz_plan_state(pl, p_now, null);
    select x into wk from jsonb_array_elements(st->'weeks') x where (x->>'current')::boolean limit 1;
    continue when wk is null;
    v_p := (st->>'p')::int;
    v_left := coalesce((st->>'n')::int, 0) - v_p;
    insert into notifications (user_id, kind, text, ref, expires_at)
    select p.id, 'hifz_plan_day',
           case when pl.due_date is not null then
             case when p.lang = 'ky' then
               format('📅 %s: %s чейин %s апта, %s бет калды. Бул апта — %s–%s-беттер. Сен %s беттен %s окудуң.',
                      pl.title, to_char(pl.due_date, 'DD.MM'), st->>'x', v_left, wk->>'page_a', wk->>'page_b', v_p, s->>'r')
             else
               format('📅 %s: до %s осталось %s нед., %s стр. Эта неделя — стр. %s–%s. Вы прочитали %s из %s.',
                      pl.title, to_char(pl.due_date, 'DD.MM'), st->>'x', v_left, wk->>'page_a', wk->>'page_b', s->>'r', v_p)
             end
           else
             case when p.lang = 'ky' then
               format('📅 %s: бул апта — %s–%s-беттер. Сен пландын %s бетинен %s окудуң.', pl.title, wk->>'page_a', wk->>'page_b', v_p, s->>'r')
             else
               format('📅 %s: эта неделя — стр. %s–%s. Вы прочитали %s из %s стр. плана.', pl.title, wk->>'page_a', wk->>'page_b', s->>'r', v_p)
             end
           end,
           v_ref, t + interval '3 hours'
    from gym_members gm
    join profiles p on p.id = gm.user_id
    join jsonb_array_elements(st->'students') s on (s->>'user_id')::uuid = gm.user_id
    where gm.gym_id = pl.gym_id and gm.role = 'student' and p.notify and p.notify_plan
    on conflict do nothing;
    get diagnostics k = row_count;
    v_n := v_n + k;
  end loop;
  return v_n;
end $$;
revoke execute on function public.hifz_plan_reminders(timestamptz) from public, anon, authenticated;

-- ===== Недельный отчёт по плану в Telegram-группу (AC-37, AC-38, AC-43; только cron) =====
-- Отсечка — воскресенье 23:59 по Бишкеку, окно 16 минут (до 00:15). Только группы с привязанным и включённым отчётом
-- и действующим на отсечку планом. Не больше одного на группу и неделю (unique (gym_id, kind, ref)).
-- В payload — только имена и tg_id для упоминания (решение человека 13), без чисел и страниц учеников.
-- P = 0 (ещё не пройдена ни одна часть плана) — skipped / no_parts.
create or replace function public.hifz_plan_chat_reports(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Bishkek';
  v_day date; t_cut timestamptz;
  r group_plans; st jsonb; v_done jsonb; v_missed jsonb; v_p int; v_total int;
  v_n int := 0; k int;
begin
  if extract(dow from v_local) = 0 and v_local::time >= time '23:59' then v_day := v_local::date;
  elsif extract(dow from v_local) = 1 and v_local::time < time '00:16' then v_day := v_local::date - 1;
  else return 0;
  end if;
  t_cut := (v_day + time '23:59') at time zone 'Asia/Bishkek';
  if p_now < t_cut or p_now >= t_cut + interval '16 minutes' then return 0; end if;

  for r in
    select distinct on (pl.gym_id) pl.*
    from group_plans pl join group_chats gc on gc.gym_id = pl.gym_id and gc.enabled
    where pl.deleted_at is null and (pl.due_date is null or pl.due_date >= v_day) and pl.start_week <= v_day
      and not exists (select 1 from chat_reports c where c.gym_id = pl.gym_id and c.kind = 'plan' and c.ref = to_char(v_day, 'YYYY-MM-DD'))
    order by pl.gym_id, pl.created_at desc
  loop
    st := hifz_plan_state(r, t_cut, null);
    v_p := (st->>'p')::int;
    select coalesce(jsonb_agg(jsonb_build_object('name', s->>'name', 'tg_id', p.tg_id) order by s->>'name')
                    filter (where (s->>'r')::int = v_p), '[]'::jsonb),
           coalesce(jsonb_agg(jsonb_build_object('name', s->>'name', 'tg_id', p.tg_id) order by s->>'name')
                    filter (where (s->>'r')::int <> v_p), '[]'::jsonb),
           count(*)
    into v_done, v_missed, v_total
    from jsonb_array_elements(st->'students') s join profiles p on p.id = (s->>'user_id')::uuid;
    insert into chat_reports (gym_id, kind, ref, payload, status, error, expires_at)
    values (r.gym_id, 'plan', to_char(v_day, 'YYYY-MM-DD'),
            jsonb_build_object('kind', 'plan', 'title', r.title, 'first', st->'first', 'last', st->'last_passed',
                               'done', v_done, 'missed', v_missed),
            case when v_p = 0 or v_total = 0 then 'skipped' else 'pending' end,
            case when v_p = 0 then 'no_parts' when v_total = 0 then 'no_students' end,
            t_cut + interval '16 minutes')
    on conflict do nothing;
    get diagnostics k = row_count;
    if v_p > 0 and v_total > 0 then v_n := v_n + k; end if;
  end loop;
  return v_n;
end $$;
revoke execute on function public.hifz_plan_chat_reports(timestamptz) from public, anon, authenticated;

create or replace function public.hifz_plan_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform hifz_plan_reminders(now());
  perform hifz_plan_chat_reports(now());
end $$;
revoke execute on function public.hifz_plan_tick() from public, anon, authenticated;

-- ===== pg_cron: раз в минуту (в PGlite расширения нет — блок пропускается) =====
-- Без действующих планов задание — один пустой select.
do $do$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron не установлен — задание hifz-plan не создаётся';
    return;
  end if;
  execute $s$select cron.schedule('hifz-plan', '* * * * *', 'select public.hifz_plan_tick()')$s$;
end
$do$;

-- ===== Очередь для notify-send: тело из 020 плюс «План группы» выключен (plan_off, AC-36) =====
create or replace function public.claim_notifications(p_limit int default 25)
returns table (id bigint, tg_id bigint, text text, lang text)
language sql security definer set search_path = public as $$
  with c as (
    select n.id from notifications n
    where n.sent_at is null and n.created_at > now() - interval '1 day'
      and (n.kind not in ('hifz_morning', 'hifz_evening', 'hifz_lesson') or n.created_at > now() - interval '2 hours')
      and (n.expires_at is null or n.expires_at > now())
    order by n.created_at
    limit p_limit
    for update skip locked
  ), u as (
    update notifications n
    set sent_at = now(),
        error = case when not p.notify then 'notify_off'
                     when n.kind like 'hifz\_%' and not exists (select 1 from gym_members gm where gm.user_id = n.user_id and gm.role = 'student')
                       then 'not_member'
                     when n.kind like 'hifz\_plan\_%' and not p.notify_plan then 'plan_off'
                end
    from c, profiles p
    where n.id = c.id and p.id = n.user_id
    returning n.id, p.tg_id, n.text, p.lang, n.error
  )
  select u.id, u.tg_id, u.text, u.lang from u where u.error is null
$$;
revoke execute on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;
