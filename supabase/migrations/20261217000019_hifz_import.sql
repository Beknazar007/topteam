-- Kazyk · Хифз, этап 6: импорт файла старого приложения (план specs/hifz.plan.md, «Этап 6»; AC-38).
-- Файл hifz-backup-*.json — это состояние localStorage «qt.v1» из reference/hifz/app.js:
--   events [{t: мс эпохи, g: 'A'|'B', w: 'YYYY-MM-DD' (воскресенье недели)}] — нажатия +1;
--   marks  {"сура:аят:слово": {p: страница, w: слово, note, ok: исправлено, t: мс}} — ошибки на словах;
--   pw     {"YYYY-MM-DD": {a, b}} — страницы недель.
-- Настройки старого приложения (reps, время уроков) не импортируются: теперь их задаёт устаз.
-- Вибрацию, звук и «Не гасить экран» применяет клиент (настройки устройства, AC-37).

-- Безопасный разбор даты: «2026-02-30» и мусор → null, а не ошибка всего импорта
create or replace function public.hifz_safe_date(s text) returns date
language plpgsql immutable set search_path = public as $$
begin
  if s is null or s !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return s::date;
exception when others then
  return null;
end $$;
revoke execute on function public.hifz_safe_date(text) from public, anon, authenticated;

-- import_legacy(p_data): только ученик, только себе, только в своей группе (AC-38, AC-42–44).
-- Ошибки: forbidden (не ученик / нет группы), invalid_file (не объект, events не массив, marks не объект),
-- file_too_large (> 5 МБ или > 100 000 событий). Отдельные битые записи пропускаются, а не валят весь файл.
-- Повторная загрузка ничего не дублирует:
--   прочтение — id = md5(ученик:t:g:w)::uuid, PK (user_id, id);
--   ошибка — unique (gym_id, user_id, word_key), существующая на сервере не перезаписывается;
--   неделя — только прошлые (week < текущей), существующая строка (в т. ч. назначение устаза) не меняется.
-- Ограничение «14 дней назад» из sync_reps здесь не действует: это история. «Вовремя» — по текущим урокам группы.
-- Возвращает число фактически вставленных строк: {readings, marks, weeks}.
create or replace function public.import_legacy(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_user uuid := auth.uid();
  g uuid;
  cur date;
  v_reps int;
  n_r int := 0; n_m int := 0; n_w int := 0;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  -- Права до разбора файла: посторонний, устаз и владелец получают одинаковый forbidden
  select gym_id into g from gym_members where user_id = v_user and role = 'student';
  if g is null then raise exception 'forbidden'; end if;

  if p_data is null or jsonb_typeof(p_data) <> 'object'
     or jsonb_typeof(p_data->'events') is distinct from 'array'
     or jsonb_typeof(p_data->'marks') is distinct from 'object' then
    raise exception 'invalid_file';
  end if;
  if octet_length(p_data::text) > 5 * 1024 * 1024 or jsonb_array_length(p_data->'events') > 100000 then
    raise exception 'file_too_large';
  end if;

  cur := hifz_week_at(g, now());

  -- ===== events → readings =====
  with ev as (
    select e->>'g' part, hifz_safe_date(e->>'w') w, (e->>'t')::bigint t
    from jsonb_array_elements(p_data->'events') e
    where jsonb_typeof(e) = 'object' and jsonb_typeof(e->'t') = 'number' and (e->>'t') ~ '^[0-9]{10,14}$'
      and e->>'g' in ('A', 'B')
  ), ok as (
    select part, w, t, to_timestamp(t / 1000.0) at_
    from ev
    where w is not null and extract(dow from w) = 0
  ), ins as (
    insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, on_time)
    select v_user, md5(v_user::text || ':' || t || ':' || part || ':' || w)::uuid, g, 'page', w, part, at_,
           at_ <= hifz_part_end(g, w, part)
    from ok
    -- Не из будущего и в окрестности своей недели (Вс до урока ещё прошлая неделя): мусор не попадает в итоги
    where at_ <= now() + interval '5 minutes'
      and at_ >= (w - 1)::timestamp at time zone 'Asia/Bishkek'
      and at_ <  (w + 9)::timestamp at time zone 'Asia/Bishkek'
    on conflict do nothing
    returning 1
  )
  select count(*) into n_r from ins;

  -- ===== marks → word_marks (автор — ученик) =====
  -- Те же проверки ключа и страницы, что в mark_word: канонический ключ, аят в суре, слово ≤ 300, страница в пределах суры.
  with mk as (
    select k, m,
           split_part(k, ':', 1)::int s, split_part(k, ':', 2)::int a, split_part(k, ':', 3)::int wi,
           case when jsonb_typeof(m->'p') = 'number' and (m->>'p') ~ '^[0-9]{1,3}$' then (m->>'p')::int end p,
           btrim(coalesce(m->>'w', '')) word,
           left(btrim(case when jsonb_typeof(m->'note') = 'string' then m->>'note' else '' end), 1000) note,
           coalesce(m->'ok' = 'true'::jsonb, false) fixed,
           case when jsonb_typeof(m->'t') = 'number' and (m->>'t') ~ '^[0-9]{10,14}$' then to_timestamp((m->>'t')::bigint / 1000.0) end t
    from jsonb_each(p_data->'marks') x(k, m)
    where k ~ '^[0-9]{1,3}:[0-9]{1,3}:[0-9]{1,3}$' and jsonb_typeof(m) = 'object'
  ), ok as (
    select mk.*, least(coalesce(mk.t, now()), now()) at_
    from mk
    join surahs sr on sr.n = mk.s
    where mk.k = mk.s || ':' || mk.a || ':' || mk.wi
      and mk.a between 1 and sr.ayahs and mk.wi between 1 and 300
      and length(mk.word) between 1 and 100
      and mk.p between sr.start_page and coalesce((select min(start_page) from surahs n2 where n2.n = mk.s + 1), 604)
  ), ins as (
    insert into word_marks (gym_id, user_id, word_key, page, word, note, author, author_id, fixed, fixed_at, created_at, updated_at)
    select g, v_user, k, p, word, note, 'student', v_user, fixed, case when fixed then at_ end, at_, at_
    from ok
    on conflict do nothing
    returning 1
  )
  select count(*) into n_m from ins;

  -- ===== pw → week_pages (только прошлые недели) =====
  if jsonb_typeof(p_data->'pw') = 'object' then
    -- Сначала закрепить текущую неделю от того, что уже есть на сервере: иначе ленивая неделя (ensure_week)
    -- могла бы вывести её от только что загруженных старых страниц
    perform ensure_week(g, v_user, cur);
    select coalesce(ss.reps, gy.reps_default) into v_reps
    from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = v_user where gy.id = g;
    with pw as (
      select hifz_safe_date(k) w,
             case when jsonb_typeof(v->'a') = 'number' and (v->>'a') ~ '^[0-9]{1,4}$' then least(604, greatest(1, (v->>'a')::int)) end a,
             case when jsonb_typeof(v->'b') = 'number' and (v->>'b') ~ '^[0-9]{1,4}$' then least(604, greatest(1, (v->>'b')::int)) end b
      from jsonb_each(p_data->'pw') x(k, v)
      where jsonb_typeof(v) = 'object'
    ), ins as (
      insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, auto)
      select g, v_user, w, a, b, v_reps, true
      from pw
      where w is not null and extract(dow from w) = 0 and w < cur and a is not null and b is not null
      on conflict do nothing
      returning 1
    )
    select count(*) into n_w from ins;
  end if;

  return jsonb_build_object('readings', n_r, 'marks', n_m, 'weeks', n_w);
end $$;
revoke execute on function public.import_legacy(jsonb) from public, anon;
grant execute on function public.import_legacy(jsonb) to authenticated;
