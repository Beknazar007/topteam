-- Kazyk · Хифз, этап 6, ревью итерации 1 (замечание 1 и мелочи м1, м3, м4).
-- Было: если устаз ещё не назначил ученику страницу (строк week_pages нет — так у всех после wipe), импорт pw
-- прошлых недель давал ensure_week основу, и текущая неделя выводилась от старых страниц (+2 за неделю) без устаза:
-- кнопка +1, напоминания и пропажа из «Страница не назначена». Решение человека (вариант А): страницы задаёт только устаз.
-- Стало: строки из файла помечены imported и служат только историей; ensure_week от них не выводит.
-- Также: прочтения из файла — только прошлых недель (м1), слово ошибки — только строка (м3),
-- неделя со страницами вне 1–604 или с B ≠ A + 1 пропускается, а не обрезается (м4).

alter table public.week_pages add column if not exists imported boolean not null default false;

-- ===== Ленивая неделя: основа — только не импортированные строки (иначе — как в миграции 14) =====
create or replace function public.ensure_week(g uuid, u uuid, w date) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  r week_pages;
  cur date := hifz_week_at(g, now());
  v_reps int;
  n int := 0;
begin
  select * into r from week_pages where gym_id = g and user_id = u and week_start = w;
  if found then return r; end if;
  -- Основа вывода — только недели, заданные на сервере (устазом или выведенные от его назначения).
  -- Недели из файла старого приложения (imported) — история: от них текущая неделя не выводится (AC-11, AC-22).
  select * into r from week_pages where gym_id = g and user_id = u and week_start < w and not imported order by week_start desc limit 1;
  if not found then return null; end if;
  select coalesce(ss.reps, gy.reps_default) into v_reps
  from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = u where gy.id = g;
  while r.week_start < w loop
    n := n + 1;
    if n > 520 then raise exception 'ensure_week: слишком большой разрыв'; end if;  -- предохранитель (10 лет)
    r.week_start := r.week_start + 7;
    if coalesce(r.a_passed, true) and coalesce(r.b_passed, true) then
      r.page_a := ((r.page_a + 2 - 1) % 604) + 1;
      r.page_b := (r.page_a % 604) + 1;
    end if;
    r.reps := v_reps; r.auto := true; r.set_by := null; r.set_at := now();
    r.a_passed := null; r.a_comment := null; r.b_passed := null; r.b_comment := null;
    r.verdict_by := null; r.verdict_at := null; r.imported := false;
    if r.week_start <= cur then
      insert into week_pages select r.* on conflict do nothing;
    end if;
  end loop;
  return r;
end $$;
revoke execute on function public.ensure_week(uuid, uuid, date) from public, anon, authenticated;

-- ===== Импорт: как в миграции 19, с правками выше =====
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
    where w is not null and extract(dow from w) = 0 and w < cur   -- только прошлые недели (ревью этапа 6, м1)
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
           case when jsonb_typeof(m->'w') = 'string' then btrim(m->>'w') else '' end word,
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
    select coalesce(ss.reps, gy.reps_default) into v_reps
    from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = v_user where gy.id = g;
    with pw as (
      select hifz_safe_date(k) w,
             case when jsonb_typeof(v->'a') = 'number' and (v->>'a') ~ '^[0-9]{1,3}$' then (v->>'a')::int end a,
             case when jsonb_typeof(v->'b') = 'number' and (v->>'b') ~ '^[0-9]{1,3}$' then (v->>'b')::int end b
      from jsonb_each(p_data->'pw') x(k, v)
      where jsonb_typeof(v) = 'object'
    ), ins as (
      insert into week_pages (gym_id, user_id, week_start, page_a, page_b, reps, auto, imported)
      select g, v_user, w, a, b, v_reps, true, true
      from pw
      -- Битая неделя пропускается целиком (м4): страницы 1–604 и B — следующая за A, как в старом приложении
      where w is not null and extract(dow from w) = 0 and w < cur
        and a between 1 and 604 and b = (a % 604) + 1
      on conflict do nothing
      returning 1
    )
    select count(*) into n_w from ins;
  end if;

  return jsonb_build_object('readings', n_r, 'marks', n_m, 'weeks', n_w);
end $$;
revoke execute on function public.import_legacy(jsonb) from public, anon;
grant execute on function public.import_legacy(jsonb) to authenticated;
