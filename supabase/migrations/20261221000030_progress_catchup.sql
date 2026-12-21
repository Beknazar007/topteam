-- Kazyk · Хифз: дочитывание прошлых недель и статусы частей (спека specs/progress-catchup.md, план specs/progress-catchup.plan.md).
--   * sync_reps — +1 в прошлую неделю ученика (только в уже существующую строку week_pages), отмена там — только
--     прочтений после урока (on_time = false) (AC-10…AC-12);
--   * student_reading_weeks, student_week_at — недели ученика и данные прошлой недели для «Чтения» (AC-8, AC-9);
--   * student_stats, hifz_student_progress — статус каждой части «Вовремя / Позже · дата / Не дошёл» (AC-17, AC-18);
--   * hifz_chat_reports — в отчёт 23:59 поле caught_up: кто дочитал прошлые недели с прошлого отчёта (AC-22, уточнено
--     2026-12-21: в дни урока отчёта нет, поэтому дочитанное в Вс/Чт попадает в ближайший следующий отчёт).
-- Расчёт статусов (hifz_part_reach / hifz_part_status из 029) не меняется. Новых таблиц и колонок нет, RLS readings
-- и week_pages не меняется, данные прода не меняются (только функции и один индекс).
--
-- Ручной откат:
--   -- sync_reps и student_stats: повторно выполнить определения из 20261217000017_hifz_goals.sql;
--   -- hifz_student_progress: из 20261219000027_student_progress.sql; hifz_chat_reports: из 20261217000024_chat_report.sql;
--   drop function if exists public.student_week_at(date), public.student_reading_weeks(),
--     public.hifz_chat_caught_up(uuid, timestamptz, timestamptz),
--     public.hifz_user_part_reach(uuid, uuid, date, date, timestamptz);
--   drop index if exists public.readings_gym_created_idx;
-- Прочтения, записанные в прошлые недели, — обычные строки readings; при откате их удалять не нужно.

-- ===== Индекс для отчёта 23:59: «что пришло в группу с прошлого отчёта» =====
-- Кандидаты в блок дочитавших ищутся по created_at (момент прихода на сервер), а не по read_at: офлайн-нажатие,
-- пришедшее после прошлого отчёта, должно попасть в следующий (уточнение AC-22). Отклонение от плана (там read_at) —
-- в отчёте developer. Таблица небольшая, блокировка записи — секунды.
create index if not exists readings_gym_created_idx on public.readings (gym_id, created_at) where kind = 'page';

-- ===== Момент «дошёл» по одному ученику (внутренняя) =====
-- То же, что hifz_part_reach (029), но по одному ученику: student_week_at, student_stats, hifz_student_progress.
-- Импортированные недели (imported) не берутся: у них нет уроков в этой группе, статус по ним не считается.
-- on_cnt — прочтения вовремя (readings.on_time), для «Отмены» в прошлой неделе и плитки «Части вовремя».
create or replace function public.hifz_user_part_reach(g uuid, u uuid, w_from date, w_to date, p_now timestamptz)
returns table (week_start date, part text, n int, on_cnt int, reps int, reached_at timestamptz)
language sql stable security definer set search_path = public as $$
  with rd as (
    select r.week_start, r.part, r.read_at, r.on_time,
           row_number() over (partition by r.week_start, r.part order by r.read_at, r.created_at, r.id) rn
    from readings r
    where r.user_id = u and r.gym_id = g and r.kind = 'page' and r.week_start between w_from and w_to
      and (r.undone_at is null or r.undone_at > p_now) and r.created_at <= p_now
  )
  select rd.week_start, rd.part, count(*)::int, count(*) filter (where rd.on_time)::int, wp.reps,
         max(rd.read_at) filter (where rd.rn = wp.reps)
  from rd
  join week_pages wp on wp.gym_id = g and wp.user_id = u and wp.week_start = rd.week_start and not wp.imported
  group by rd.week_start, rd.part, wp.reps
$$;
revoke execute on function public.hifz_user_part_reach(uuid, uuid, date, date, timestamptz) from public, anon, authenticated;

-- ===== sync_reps: дочитывание прошлых недель (AC-10…AC-12) =====
-- Тело — из 017; ветка goal без изменений. В ветке page:
--   * неделя — не «та же, что момент нажатия», а «не будущая»: прошлая неделя ученика принимается (решение 2: без
--     ограничения давности; invalid_time по-прежнему режет нажатия старше 14 дней от прихода);
--   * в прошлую неделю пишем только в уже существующую строку week_pages (не импортированную, со страницей):
--     ensure_week для прошлой недели не зовём, иначе вступивший позже получил бы строку недели до вступления и
--     появился бы в «Прогрессе группы» той недели с «Не дошёл» (AC-12, риск спеки «Строки прошлых недель»);
--   * отмена в прошлой неделе — только последнего прочтения, сделанного после урока (on_time = false): так ученик
--     не превратит «Вовремя» в «Не дошёл» (AC-11, решение 6).
create or replace function public.sync_reps(p_ops jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid;
  op jsonb;
  v_id uuid; v_op text; v_kind text; v_week date; v_part text; v_at timestamptz; v_goal uuid;
  v_target uuid; v_target_on boolean;
  v_status text;
  res jsonb := '[]'::jsonb;
  cur date;
  k int;
  v_done boolean;
  gl hifz_goals;
  v_goals uuid[] := '{}';
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id into g from gym_members where user_id = auth.uid() and role = 'student';
  if g is null then raise exception 'forbidden'; end if;  -- устаз, владелец, посторонний, удалённый (AC-19, AC-44, AC-60, AC-15)
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then raise exception 'invalid_ops'; end if;
  if jsonb_array_length(p_ops) > 200 then raise exception 'too_many_ops'; end if;
  cur := hifz_week_at(g, now());
  -- Бэкфилл прошлых строк от последней своей (как student_stats / student_progress): после него «есть ли строка
  -- прошлой недели» отвечает на вопрос «была ли у ученика страница в ту неделю»
  perform ensure_week(g, auth.uid(), cur);

  for op in select value from jsonb_array_elements(p_ops) loop
    v_status := 'ok';
    begin
      begin
        v_id := (op->>'id')::uuid;
        v_op := op->>'op'; v_kind := coalesce(op->>'kind', 'page');
        v_week := (op->>'week')::date; v_part := op->>'part';
        v_goal := (op->>'goal')::uuid;
        v_at := to_timestamp((op->>'at')::double precision / 1000);
      exception when others then
        raise exception 'invalid_op';
      end;
      if v_id is null or v_op not in ('add','undo') then raise exception 'invalid_op'; end if;

      if v_kind = 'goal' then
        if v_goal is null then raise exception 'invalid_op'; end if;
        select * into gl from hifz_goals where id = v_goal;
        -- Чужой или несуществующий фрагмент — forbidden (AC-57)
        if gl.id is null or gl.user_id <> auth.uid() or gl.gym_id <> g then raise exception 'forbidden'; end if;
        -- Счётчик фрагмента — в ответе и при dup/goal_closed: очередь сверяет число на экране
        if not (v_goal = any (v_goals)) then v_goals := v_goals || v_goal; end if;
        if v_op = 'add' then
          if exists (select 1 from readings where user_id = auth.uid() and id = v_id) then raise exception 'dup'; end if;
          if gl.status = 'passed' then raise exception 'goal_closed'; end if;
          if v_at is null or v_at > now() + interval '5 minutes' or v_at < now() - interval '14 days' then
            raise exception 'invalid_time';  -- AC-26 действует и для фрагментов (AC-53)
          end if;
          if exists (select 1 from readings where user_id = auth.uid() and goal_id = v_goal
                     and undone_at is null and abs(extract(epoch from read_at - v_at)) < 0.3) then
            raise exception 'too_fast';
          end if;
          begin
            insert into readings (user_id, id, gym_id, kind, goal_id, read_at, on_time)
            values (auth.uid(), v_id, g, 'goal', v_goal, v_at, false);
          exception when unique_violation then
            raise exception 'dup';
          end;
        else
          if exists (select 1 from readings where user_id = auth.uid() and undo_op = v_id) then raise exception 'dup'; end if;
          if gl.status = 'passed' then raise exception 'goal_closed'; end if;
          v_done := false;
          for k in 1..5 loop
            v_target := null;
            select id into v_target from readings
            where user_id = auth.uid() and goal_id = v_goal and undone_at is null
            order by read_at desc, created_at desc limit 1;
            if v_target is null then raise exception 'empty'; end if;
            begin
              update readings set undone_at = now(), undo_op = v_id
              where user_id = auth.uid() and id = v_target and undone_at is null;
            exception when unique_violation then
              raise exception 'dup';
            end;
            v_done := found;
            exit when v_done;
          end loop;
          if not v_done then raise exception 'error'; end if;
        end if;
      else
        if v_kind <> 'page' or v_week is null or v_part is null or v_part not in ('A','B') then raise exception 'invalid_op'; end if;
        if v_op = 'add' then
          if exists (select 1 from readings where user_id = auth.uid() and id = v_id) then raise exception 'dup'; end if;
          if v_at is null or v_at > now() + interval '5 minutes' or v_at < now() - interval '14 days' then
            raise exception 'invalid_time';  -- AC-26
          end if;
          -- Будущая неделя (относительно «сейчас» или момента нажатия, ±5 минут на расхождение часов у границы
          -- недели) и не воскресенье — invalid_week. Прошлая неделя теперь допустима (progress-catchup AC-12).
          if extract(dow from v_week) <> 0 or v_week > cur or v_week > hifz_week_at(g, v_at + interval '5 minutes') then
            raise exception 'invalid_week';
          end if;
          if v_week = cur then
            if (ensure_week(g, auth.uid(), v_week)).page_a is null then raise exception 'no_page'; end if;
          elsif not exists (select 1 from week_pages
                            where gym_id = g and user_id = auth.uid() and week_start = v_week
                              and not imported and page_a is not null) then
            raise exception 'no_page';  -- AC-12: недели до вступления, без страницы и импортированные
          end if;
          -- Дубль защиты AC-23 на клиенте: два нажатия ближе 300 мс — одно
          if exists (select 1 from readings where user_id = auth.uid() and kind = 'page' and week_start = v_week and part = v_part
                     and undone_at is null and abs(extract(epoch from read_at - v_at)) < 0.3) then
            raise exception 'too_fast';
          end if;
          begin
            -- on_time задаёт сервер по времени нажатия: дочитанное после урока всегда «Позже» (AC-10, AC-27)
            insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, on_time)
            values (auth.uid(), v_id, g, 'page', v_week, v_part, v_at, v_at <= hifz_part_end(g, v_week, v_part));
          exception when unique_violation then
            raise exception 'dup';  -- та же операция пришла параллельно (две вкладки): она уже сохранена
          end;
        else
          if exists (select 1 from readings where user_id = auth.uid() and undo_op = v_id) then raise exception 'dup'; end if;
          if v_week > cur then raise exception 'invalid_week'; end if;
          -- Параллельная отмена могла снять то же прочтение — тогда берём следующее (не больше 5 попыток).
          -- В прошлой неделе on_time проверяется на каждой попытке: следующее может оказаться прочтением вовремя.
          v_done := false;
          for k in 1..5 loop
            v_target := null; v_target_on := null;
            select id, on_time into v_target, v_target_on from readings
            where user_id = auth.uid() and gym_id = g and kind = 'page' and week_start = v_week and part = v_part and undone_at is null
            order by read_at desc, created_at desc limit 1;
            if v_week < cur and (v_target is null or v_target_on) then raise exception 'forbidden_past_week'; end if;  -- AC-11
            if v_target is null then raise exception 'empty'; end if;
            begin
              update readings set undone_at = now(), undo_op = v_id
              where user_id = auth.uid() and id = v_target and undone_at is null;
            exception when unique_violation then
              raise exception 'dup';  -- та же отмена пришла параллельно
            end;
            v_done := found;
            exit when v_done;
          end loop;
          -- FOR сам выставляет FOUND = true после первой итерации, поэтому итог — в своей переменной (ревью этапа 1, м1)
          if not v_done then raise exception 'error'; end if;
        end if;
      end if;
    exception when others then
      v_status := sqlerrm;
      if v_status not in ('dup','empty','invalid_op','invalid_time','invalid_week','no_page','too_fast','forbidden_past_week',
                          'forbidden','goal_closed') then
        v_status := 'error';
      end if;
    end;
    res := res || jsonb_build_object('id', op->>'id', 'status', v_status);
  end loop;

  return jsonb_build_object('results', res, 'counts', jsonb_build_object(
    'week_start', cur,
    'A', (select count(*) from readings where user_id = auth.uid() and gym_id = g and kind = 'page' and week_start = cur and part = 'A' and undone_at is null),
    'B', (select count(*) from readings where user_id = auth.uid() and gym_id = g and kind = 'page' and week_start = cur and part = 'B' and undone_at is null),
    'goals', coalesce((select jsonb_object_agg(x, (select count(*) from readings r where r.user_id = auth.uid() and r.goal_id = x and r.undone_at is null))
                       from unnest(v_goals) x), '{}'::jsonb)));
end $$;
revoke execute on function public.sync_reps(jsonb) from public, anon;
grant execute on function public.sync_reps(jsonb) to authenticated;

-- ===== Недели ученика для «‹ неделя ›» на «Чтении» (AC-8) =====
-- Только свои: параметра пользователя нет, роль — student. Прошлые недели со своей неимпортированной строкой и
-- страницей, новые сверху, без ограничения давности (решение 2). Одна выборка по PK week_pages.
create or replace function public.student_reading_weeks() returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid; cur date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id into g from gym_members where user_id = auth.uid() and role = 'student';
  if g is null then raise exception 'forbidden'; end if;
  cur := hifz_week_at(g, now());
  perform ensure_week(g, auth.uid(), cur);  -- бэкфилл, как в sync_reps: список совпадает с тем, что примет запись
  return jsonb_build_object('current', cur, 'weeks', coalesce((
    select jsonb_agg(jsonb_build_object('week_start', wp.week_start, 'page_a', wp.page_a, 'page_b', wp.page_b, 'reps', wp.reps)
                     order by wp.week_start desc)
    from week_pages wp
    where wp.gym_id = g and wp.user_id = auth.uid() and wp.week_start < cur and not wp.imported and wp.page_a is not null), '[]'::jsonb));
end $$;
revoke execute on function public.student_reading_weeks() from public, anon;
grant execute on function public.student_reading_weeks() to authenticated;

-- ===== Прошлая неделя ученика для «Чтения» (AC-9) =====
-- Форма — как student_week (тот же экран), плюс у частей status / reached_on и past = true. Нормы дня в прошлой
-- неделе нет: before_today = count, today = 0. Новый RPC, а не параметр у student_week: перегрузка с default даёт
-- в PostgREST «function is not unique», а сигнатуру действующего RPC меняем без нужды (план, «Отброшенные варианты»).
create or replace function public.student_week_at(p_week date) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid; gy gyms; cur date; r week_pages;
  parts jsonb := '{}'::jsonb; days jsonb;
  pt text; x record; v_end timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id into g from gym_members where user_id = auth.uid() and role = 'student';
  if g is null then raise exception 'forbidden'; end if;
  if p_week is null or extract(dow from p_week) <> 0 then raise exception 'bad_week'; end if;
  cur := hifz_week_at(g, now());
  if p_week >= cur then raise exception 'invalid_week'; end if;
  perform ensure_week(g, auth.uid(), cur);
  select * into r from week_pages
  where gym_id = g and user_id = auth.uid() and week_start = p_week and not imported and page_a is not null;
  if not found then raise exception 'no_page'; end if;
  select * into gy from gyms where id = g;

  foreach pt in array array['A','B'] loop
    v_end := hifz_part_end(g, p_week, pt);
    select * into x from hifz_user_part_reach(g, auth.uid(), p_week, p_week, now()) h where h.part = pt;
    parts := parts || jsonb_build_object(pt, jsonb_build_object(
      'from', (extract(epoch from hifz_part_start(g, p_week, pt)) * 1000)::bigint,
      'to', (extract(epoch from v_end) * 1000)::bigint,
      'count', coalesce(x.n, 0),
      'on_time', coalesce(x.on_cnt, 0),
      'before_today', coalesce(x.n, 0),
      'today', 0,
      'status', hifz_part_status(v_end, x.reached_at, now()),
      'reached_on', bishkek_date(x.reached_at)));
  end loop;

  select jsonb_agg(jsonb_build_object(
           'date', d::date,
           'a', (select count(*) from readings z where z.user_id = auth.uid() and z.gym_id = g and z.kind = 'page' and z.week_start = p_week
                   and z.part = 'A' and z.undone_at is null and bishkek_date(z.read_at) = d::date),
           'b', (select count(*) from readings z where z.user_id = auth.uid() and z.gym_id = g and z.kind = 'page' and z.week_start = p_week
                   and z.part = 'B' and z.undone_at is null and bishkek_date(z.read_at) = d::date),
           'any', (select count(*) from readings z where z.user_id = auth.uid() and z.gym_id = g
                   and z.undone_at is null and bishkek_date(z.read_at) = d::date))
         order by d)
  into days
  from generate_series(p_week, p_week + 7, interval '1 day') d;

  return jsonb_build_object(
    'week_start', p_week,
    'assigned', true,
    'page_a', r.page_a,
    'page_b', r.page_b,
    'personal', coalesce(r.personal, false),
    'reps', r.reps,
    'lesson_sun', to_char(gy.lesson_sun, 'HH24:MI'),
    'lesson_thu', to_char(gy.lesson_thu, 'HH24:MI'),
    'parts', parts,
    'days', days,
    'verdicts', jsonb_build_object('a_passed', r.a_passed, 'a_comment', r.a_comment,
                                   'b_passed', r.b_passed, 'b_comment', r.b_comment),
    'server_now', (extract(epoch from now()) * 1000)::bigint,
    'past', true);
end $$;
revoke execute on function public.student_week_at(date) from public, anon;
grant execute on function public.student_week_at(date) to authenticated;

-- ===== Итоги ученика: статус каждой части в «Прошлых неделях» (AC-17) =====
-- Тело — из 017. В past_weeks добавлены imported, a_status, b_status, a_reached_on, b_reached_on (статус — по 8
-- показанным неделям, одна оконная выборка). weeks_on_time и on_time не меняются: «вовремя» — только on_time (AC-18).
-- У импортированных недель статуса нет (null): уроков этой группы у них не было — экран показывает прежний чип.
create or replace function public.student_stats(p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_user uuid := coalesce(p_user, auth.uid());
  g uuid; v_role text;
  w date;
  today date := bishkek_today();
  d date; v_streak int := 0;
  v_total int; v_today int; v_on_time int; v_past jsonb; v_act jsonb;
  v_ayahs int; v_surahs int; v_passed jsonb;
  v_min date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id, role into g, v_role from gym_members where user_id = v_user;
  if g is null or not can_read_student(g, v_user) then raise exception 'forbidden'; end if;
  if v_role <> 'student' then raise exception 'not_a_student'; end if;
  w := hifz_week_at(g, now());
  perform ensure_week(g, v_user, w);

  d := today;
  if not exists (select 1 from readings where user_id = v_user and gym_id = g and undone_at is null and bishkek_date(read_at) = d) then
    d := d - 1;
  end if;
  while exists (select 1 from readings where user_id = v_user and gym_id = g and undone_at is null and bishkek_date(read_at) = d) loop
    v_streak := v_streak + 1; d := d - 1;
  end loop;

  select count(*), count(*) filter (where bishkek_date(read_at) = today) into v_total, v_today
  from readings where user_id = v_user and gym_id = g and undone_at is null;

  -- Нижняя граница 8 показанных недель: статус считаем только по ним, а не по всей истории
  select min(x.week_start) into v_min
  from (select week_start from week_pages where gym_id = g and user_id = v_user and week_start < w order by week_start desc limit 8) x;

  with wk as (
    select wp.week_start, wp.page_a, wp.page_b, wp.reps, wp.a_passed, wp.b_passed, wp.imported,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'A' and x.undone_at is null) a,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'B' and x.undone_at is null) b,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'A' and x.undone_at is null and x.on_time) a_on,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'B' and x.undone_at is null and x.on_time) b_on
    from week_pages wp where wp.gym_id = g and wp.user_id = v_user and wp.week_start < w
  ), rc as (
    select * from hifz_user_part_reach(g, v_user, coalesce(v_min, w), w - 1, now())
  )
  select count(*) filter (where a_on >= reps and b_on >= reps),
         coalesce((select jsonb_agg(jsonb_build_object('week_start', l.week_start, 'page_a', l.page_a, 'page_b', l.page_b, 'reps', l.reps,
                     'a', l.a, 'b', l.b, 'on_time', l.a_on >= l.reps and l.b_on >= l.reps, 'a_passed', l.a_passed, 'b_passed', l.b_passed,
                     'imported', l.imported,
                     'a_status', case when l.imported then null
                                      else hifz_part_status(hifz_part_end(g, l.week_start, 'A'), ra.reached_at, now()) end,
                     'b_status', case when l.imported then null
                                      else hifz_part_status(hifz_part_end(g, l.week_start, 'B'), rb.reached_at, now()) end,
                     'a_reached_on', case when l.imported then null else bishkek_date(ra.reached_at) end,
                     'b_reached_on', case when l.imported then null else bishkek_date(rb.reached_at) end)
                     order by l.week_start desc)
                   from (select * from wk order by week_start desc limit 8) l
                   left join rc ra on ra.week_start = l.week_start and ra.part = 'A'
                   left join rc rb on rb.week_start = l.week_start and rb.part = 'B'), '[]'::jsonb)
  into v_on_time, v_past from wk;

  select jsonb_agg(jsonb_build_object('date', x.d::date, 'n',
           (select count(*) from readings r where r.user_id = v_user and r.gym_id = g and r.undone_at is null and bishkek_date(r.read_at) = x.d::date))
           order by x.d)
  into v_act from generate_series(today - 83, today, interval '1 day') x(d);

  with ay as (
    select distinct gl.surah, a.n from hifz_goals gl, generate_series(gl.ayah_from, gl.ayah_to) a(n)
    where gl.gym_id = g and gl.user_id = v_user and gl.status = 'passed'
  )
  select (select count(*) from ay),
         (select count(*) from (select ay.surah from ay join surahs s on s.n = ay.surah group by ay.surah, s.ayahs
                                having count(*) = s.ayahs) full_s)
  into v_ayahs, v_surahs;

  select coalesce(jsonb_agg(jsonb_build_object('id', gl.id, 'surah', gl.surah, 'surah_name', s.name_ru,
           'ayah_from', gl.ayah_from, 'ayah_to', gl.ayah_to, 'verdict_at', gl.verdict_at) order by gl.verdict_at desc), '[]'::jsonb)
  into v_passed
  from hifz_goals gl join surahs s on s.n = gl.surah
  where gl.gym_id = g and gl.user_id = v_user and gl.status = 'passed';

  return jsonb_build_object('streak', v_streak, 'total', v_total, 'today_total', v_today,
    'weeks_on_time', v_on_time, 'past_weeks', v_past, 'activity', v_act,
    'learned_ayahs', v_ayahs, 'learned_surahs', v_surahs, 'passed_goals', v_passed);
end $$;
revoke execute on function public.student_stats(uuid) from public, anon;
grant execute on function public.student_stats(uuid) to authenticated;

-- ===== Прогресс ученика за период: статус части в «Заданиях» (AC-18) =====
-- Тело — из 027. В tasks.parts[] добавлены status (on_time | late | missed) и reached_on; on_time и плитка
-- parts_on_time не меняются — дочитанная часть в «Части вовремя» не считается (AC-18). Импортированная неделя — status null.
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
           'reps', x.reps, 'count', x.cnt, 'on_time', x.on_cnt >= x.reps, 'passed', x.passed, 'comment', x.comment,
           'status', x.status, 'reached_on', x.reached_on)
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
           case pt.p when 'A' then wp.a_comment else wp.b_comment end comment,
           case when wp.imported then null else hifz_part_status(hifz_part_end(g, wp.week_start, pt.p), rc.reached_at, p_now) end status,
           case when wp.imported then null else bishkek_date(rc.reached_at) end reached_on
    from week_pages wp cross join (values ('A'), ('B')) pt(p)
    left join hifz_user_part_reach(g, u, p_from - 7, p_to, p_now) rc on rc.week_start = wp.week_start and rc.part = pt.p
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

-- ===== Кто дочитал прошлые недели с прошлого отчёта 23:59 (внутренняя, AC-22) =====
-- Часть входит, если её неделя уже закончилась к моменту «дошёл» (момент — после конца части B той недели, то есть
-- после воскресного урока: часть A текущей недели, дочитанная после урока в четверг, не входит), на снимке t_cut она
-- дошла до цели той недели, а на снимке прошлого отчёта p_prev — ещё нет. Так:
--   * дочитанное в Вс/Чт (дней отчёта нет) попадает в ближайший следующий отчёт (уточнено 2026-12-21);
--   * офлайн-нажатие, пришедшее после 23:59, не меняет отчёт этого дня (CR-12), но попадает в следующий;
--   * часть, дошедшая раньше (вовремя или в прошлом отчёте), второй раз не попадает, даже если по ней ещё читали;
--   * дошла и до 23:59 отменена ниже цели — на снимке t_cut не дошла, не попадает.
-- Кандидаты — только части, по которым пришли прочтения между отчётами (индекс readings_gym_created_idx); окно n-го
-- прочтения считается лишь по ним, все прошлые недели группы не перебираются (риск спеки «Нагрузка»).
-- Снимок — как у остального отчёта: created_at ≤ отсечки, отменённое после отсечки ещё считается.
create or replace function public.hifz_chat_caught_up(g uuid, p_prev timestamptz, t_cut timestamptz)
returns table (user_id uuid, pages int[])
language sql stable security definer set search_path = public as $$
  with cand as (
    select distinct r.user_id, r.week_start, r.part
    from readings r
    where r.gym_id = g and r.kind = 'page' and r.created_at > p_prev and r.created_at <= t_cut
      and r.week_start < hifz_week_at(g, t_cut)
  ), rd as (
    select r.user_id, r.week_start, r.part, r.read_at,
           row_number() over (partition by r.user_id, r.week_start, r.part order by r.read_at, r.created_at, r.id) rn
    from readings r
    join cand c on c.user_id = r.user_id and c.week_start = r.week_start and c.part = r.part
    where r.gym_id = g and r.kind = 'page' and (r.undone_at is null or r.undone_at > t_cut) and r.created_at <= t_cut
  ), was as (
    select r.user_id, r.week_start, r.part, count(*)::int n
    from readings r
    join cand c on c.user_id = r.user_id and c.week_start = r.week_start and c.part = r.part
    where r.gym_id = g and r.kind = 'page' and (r.undone_at is null or r.undone_at > p_prev) and r.created_at <= p_prev
    group by r.user_id, r.week_start, r.part
  ), hit as (
    select rd.user_id uid, rd.week_start ws, rd.part pt, case rd.part when 'A' then wp.page_a else wp.page_b end page
    from rd
    join week_pages wp on wp.gym_id = g and wp.user_id = rd.user_id and wp.week_start = rd.week_start and not wp.imported
    left join was on was.user_id = rd.user_id and was.week_start = rd.week_start and was.part = rd.part
    where rd.rn = wp.reps and coalesce(was.n, 0) < wp.reps
      and rd.read_at > hifz_part_end(g, rd.week_start, 'B')
  )
  select hit.uid, array_agg(hit.page order by hit.ws, hit.pt)
  from hit where hit.page is not null
  group by hit.uid
$$;
revoke execute on function public.hifz_chat_caught_up(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- ===== Отчёты по расписанию: + caught_up в отчёте 23:59 (AC-21, AC-22) =====
-- Тело — из 024. В ветке daily: caught_up = [{user_id, name, pages}] — только ученики ростера этого отчёта (удалённые,
-- устаз и владелец не входят); по умолчанию []. Прошлый отчёт — последняя строка daily этой группы (любого статуса);
-- если её нет — прошлый день отчёта по расписанию (без Вс и Чт); окно не длиннее 7 дней. Условие skipped / no_students
-- не меняется: блок сам по себе отчёт не создаёт (AC-23). Урочная ветка — без изменений (AC-21).
create or replace function public.hifz_chat_reports(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  r record; x record;
  v_local timestamp := p_now at time zone 'Asia/Bishkek';
  v_day date; t_cut timestamptz;
  w date; pt text; v_from timestamptz; v_to timestamptz;
  lw date; lp text; v_end timestamptz; v_ref text;
  v_target int; v_done jsonb; v_missed jsonb; v_total int;
  v_ids uuid[]; v_prev_day date; v_caught jsonb;
  v_n int := 0; k int;
begin
  if v_local::time >= time '23:59' then v_day := v_local::date;
  elsif v_local::time < time '00:30' then v_day := v_local::date - 1;
  end if;
  if v_day is not null then
    t_cut := (v_day + time '23:59') at time zone 'Asia/Bishkek';
    if p_now < t_cut or p_now >= t_cut + interval '31 minutes' or extract(dow from v_day) in (0, 4) then
      v_day := null;
    end if;
  end if;

  for r in
    select gc.gym_id, gy.reps_default
    from group_chats gc join gyms gy on gy.id = gc.gym_id
    where gc.enabled
  loop
    -- ----- Отчёт 23:59 -----
    if v_day is not null and not exists (
      select 1 from chat_reports c where c.gym_id = r.gym_id and c.kind = 'daily' and c.ref = to_char(v_day, 'YYYY-MM-DD')
    ) then
      w := hifz_week_at(r.gym_id, t_cut);
      pt := hifz_current_part(r.gym_id, t_cut);
      v_from := hifz_part_start(r.gym_id, w, pt);
      v_to := hifz_part_end(r.gym_id, w, pt);
      v_done := '[]'; v_missed := '[]'; v_total := 0; v_ids := '{}'; v_caught := '[]';
      for x in select * from hifz_chat_roster(r.gym_id, w, pt, t_cut, v_day) loop
        v_total := v_total + 1;
        v_ids := v_ids || x.user_id;
        v_target := hifz_pace_target(x.reps, x.cnt, x.before_cnt, t_cut, v_from, v_to);
        if x.day_cnt >= v_target then
          v_done := v_done || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'read', x.day_cnt, 'target', v_target);
        else
          v_missed := v_missed || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'tg_id', x.tg_id, 'read', x.day_cnt, 'target', v_target);
        end if;
      end loop;
      if v_total > 0 then
        select max(c.ref)::date into v_prev_day
        from chat_reports c where c.gym_id = r.gym_id and c.kind = 'daily' and c.ref < to_char(v_day, 'YYYY-MM-DD');
        v_prev_day := greatest(coalesce(v_prev_day,
                                        v_day - case when extract(dow from v_day - 1) in (0, 4) then 2 else 1 end),
                               v_day - 7);
        select coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'name', p.display_name, 'pages', to_jsonb(c.pages))
                                  order by p.display_name), '[]'::jsonb)
        into v_caught
        from hifz_chat_caught_up(r.gym_id, (v_prev_day + time '23:59') at time zone 'Asia/Bishkek', t_cut) c
        join profiles p on p.id = c.user_id
        where c.user_id = any (v_ids);
      end if;
      insert into chat_reports (gym_id, kind, ref, payload, status, error, expires_at)
      values (r.gym_id, 'daily', to_char(v_day, 'YYYY-MM-DD'),
              jsonb_build_object('kind', 'daily', 'date', to_char(v_day, 'YYYY-MM-DD'), 'dow', extract(dow from v_day)::int,
                                 'total', v_total, 'done', v_done, 'missed', v_missed, 'caught_up', v_caught),
              case when v_total = 0 then 'skipped' else 'pending' end,
              case when v_total = 0 then 'no_students' end,
              t_cut + interval '31 minutes')
      on conflict do nothing;
      get diagnostics k = row_count;
      if v_total > 0 then v_n := v_n + k; end if;
    end if;

    -- ----- Урочное сообщение: сдаваемая часть — закончившаяся последней -----
    w := hifz_week_at(r.gym_id, p_now);
    if hifz_current_part(r.gym_id, p_now) = 'B' then lw := w; lp := 'A'; else lw := w - 7; lp := 'B'; end if;
    v_end := hifz_part_end(r.gym_id, lw, lp);
    v_ref := to_char(lw, 'YYYY-MM-DD') || ':' || lp;
    if p_now >= v_end and p_now < v_end + interval '10 minutes' and not exists (
      select 1 from chat_reports c where c.gym_id = r.gym_id and c.kind = 'lesson' and c.ref = v_ref
    ) then
      v_done := '[]'; v_missed := '[]'; v_total := 0;
      for x in select * from hifz_chat_roster(r.gym_id, lw, lp, v_end, null) loop
        v_total := v_total + 1;
        if x.cnt >= x.reps then
          v_done := v_done || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'read', x.cnt, 'target', x.reps);
        else
          v_missed := v_missed || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'tg_id', x.tg_id, 'read', x.cnt, 'target', x.reps);
        end if;
      end loop;
      insert into chat_reports (gym_id, kind, ref, payload, status, error, expires_at)
      values (r.gym_id, 'lesson', v_ref,
              jsonb_build_object('kind', 'lesson', 'week', to_char(lw, 'YYYY-MM-DD'), 'part', lp,
                                 'dow', extract(dow from bishkek_date(v_end))::int,
                                 'time', to_char(v_end at time zone 'Asia/Bishkek', 'HH24:MI'),
                                 'reps', r.reps_default, 'total', v_total, 'done', v_done, 'missed', v_missed),
              case when v_total = 0 then 'skipped' else 'pending' end,
              case when v_total = 0 then 'no_students' end,
              v_end + interval '30 minutes')
      on conflict do nothing;
      get diagnostics k = row_count;
      if v_total > 0 then v_n := v_n + k; end if;
    end if;
  end loop;
  return v_n;
end $$;
revoke execute on function public.hifz_chat_reports(timestamptz) from public, anon, authenticated;
