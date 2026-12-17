-- Kazyk · Хифз, этап 4: заучивание — цели хифза (план specs/hifz.plan.md, «Этап 4»; AC-49…61, 40a, решение 2).
-- Фрагмент = сура + аяты с–по в пределах одной суры, срок, необязательная цель повторений, статус
-- «В работе» (active) / «Готов к сдаче» (ready) / «Сдал» (passed) / «Не сдал» (failed).
-- Повторения фрагмента — строки readings с kind = 'goal' (та же офлайн-очередь sync_reps, что у страниц).
-- Замечания на словах фрагмента — word_marks.goal_id (механизм этапа 3, mark_word с p_goal).

-- ===== Таблица =====
create table if not exists public.hifz_goals (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms on delete cascade,
  user_id     uuid not null references public.profiles on delete cascade,
  surah       int not null references public.surahs,
  ayah_from   int not null check (ayah_from >= 1),
  ayah_to     int not null,
  check (ayah_from <= ayah_to),
  due_date    date not null,
  reps_target int check (reps_target between 1 and 200),
  status      text not null default 'active' check (status in ('active','ready','passed','failed')),
  verdict     text check (verdict in ('passed','failed')),
  verdict_at  timestamptz,
  verdict_by  uuid references public.profiles on delete set null,
  created_by  uuid references public.profiles on delete set null,
  by_ustaz    boolean not null,             -- «Поставил устаз»: такой фрагмент ученик не правит и не удаляет (AC-56)
  ustaz_note  text check (length(ustaz_note) <= 1000),
  note_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists hifz_goals_user_idx on public.hifz_goals (gym_id, user_id, status);

-- Повторения удаляются вместе с фрагментом (AC-56), ошибки на словах остаются в «Ошибках» без привязки.
alter table public.readings drop constraint if exists readings_goal_fk;
alter table public.readings add constraint readings_goal_fk
  foreign key (goal_id) references public.hifz_goals on delete cascade;
alter table public.word_marks drop constraint if exists word_marks_goal_fk;
alter table public.word_marks add constraint word_marks_goal_fk
  foreign key (goal_id) references public.hifz_goals on delete set null;
create index if not exists word_marks_goal_idx on public.word_marks (goal_id) where goal_id is not null;

-- RLS: читают сам ученик и staff его группы (can_read_student, AC-57/60). Запись — только RPC.
-- Явный revoke от anon: права по умолчанию Supabase выдают anon доступ к новым таблицам.
alter table public.hifz_goals enable row level security;
revoke all on public.hifz_goals from anon;
revoke insert, update, delete on public.hifz_goals from authenticated;
grant select on public.hifz_goals to authenticated;
create policy "hifz_goals: ученик и staff" on public.hifz_goals
  for select to authenticated using (public.can_read_student(gym_id, user_id));

-- ===== Помощники (внутренние) =====
-- Дата ближайшего урока по Бишкеку — срок по умолчанию (AC-50). Та же логика — defaultDue() в apps/web/src/lib/goals.ts.
create or replace function public.hifz_next_lesson(g uuid, ts timestamptz) returns date
language sql stable security definer set search_path = public as $$
  select (hifz_part_end(g, hifz_week_at(g, ts), hifz_current_part(g, ts)) at time zone 'Asia/Bishkek')::date
$$;

-- «Аль-Мульк 10–20» — для текстов бота (справочник сур один для ru и ky).
create or replace function public.hifz_goal_label(gl public.hifz_goals) returns text
language sql stable security definer set search_path = public as $$
  select s.name_ru || ' ' || gl.ayah_from || '–' || gl.ayah_to from surahs s where s.n = gl.surah
$$;

-- Фрагмент для экранов: поля таблицы + повторения (всего и сегодня) + открытые ошибки фрагмента (AC-49, 53, 58).
create or replace function public.hifz_goal_json(gl public.hifz_goals) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(gl) || jsonb_build_object(
    'surah_name', (select name_ru from surahs where n = gl.surah),
    'count', (select count(*) from readings r where r.user_id = gl.user_id and r.goal_id = gl.id and r.undone_at is null),
    'today', (select count(*) from readings r where r.user_id = gl.user_id and r.goal_id = gl.id and r.undone_at is null
                and bishkek_date(r.read_at) = bishkek_today()),
    'open_marks', (select count(*) from word_marks m where m.goal_id = gl.id and not m.fixed),
    'server_now', (extract(epoch from now()) * 1000)::bigint)
$$;

revoke execute on function public.hifz_next_lesson(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.hifz_goal_label(public.hifz_goals) from public, anon, authenticated;
revoke execute on function public.hifz_goal_json(public.hifz_goals) from public, anon, authenticated;

-- ===== Создать / изменить фрагмент (AC-50, 51, 52, 56, 58) =====
-- p_id = null — новый: ученик — себе (p_user = null или свой id), staff — ученику своей группы (by_ustaz).
-- p_id задан — правка: ученик — только свой (by_ustaz = false), staff — любой; сданный — goal_closed.
-- Проверки в том же порядке, что validateGoal() во фронтенде: invalid_surah, invalid_ayah (detail = число аятов),
-- invalid_range, invalid_due (раньше сегодня или позже +60 дней; при правке прежний срок можно оставить), invalid_reps,
-- too_many_goals (открытых — active, ready, failed — уже 10). При любой ошибке ничего не сохраняется.
-- p_due = null — ближайший урок группы.
create or replace function public.save_goal(
  p_id uuid, p_user uuid, p_surah int, p_from int, p_to int, p_due date, p_reps int
) returns public.hifz_goals
language plpgsql security definer set search_path = public as $$
declare
  gl hifz_goals;
  v_user uuid;
  g uuid;
  v_staff boolean;
  sr surahs;
  v_due date;
  today date := bishkek_today();
  n_open int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  -- Права — до любой проверки данных: посторонний не узнаёт, есть ли фрагмент или ученик (AC-44, AC-57)
  if p_id is not null then
    select * into gl from hifz_goals where id = p_id;
    if gl.id is null or not can_read_student(gl.gym_id, gl.user_id) then raise exception 'forbidden'; end if;
    if p_user is not null and p_user <> gl.user_id then raise exception 'forbidden'; end if;
    v_user := gl.user_id;
  else
    v_user := coalesce(p_user, auth.uid());
  end if;
  select gym_id into g from gym_members where user_id = v_user and role = 'student';
  if g is null then raise exception 'forbidden'; end if;               -- не ученик (устаз «себе»), удалён из группы
  if p_id is not null and g <> gl.gym_id then raise exception 'forbidden'; end if;
  if v_user = auth.uid() then v_staff := false;
  elsif is_group_staff(g) then v_staff := true;
  else raise exception 'forbidden';                                     -- одногруппник, staff другой группы (AC-57, AC-60)
  end if;
  if p_id is not null then
    if not v_staff and gl.by_ustaz then raise exception 'forbidden'; end if;  -- фрагмент от устаза ученик не правит (AC-56)
    if gl.status = 'passed' then raise exception 'goal_closed'; end if;
  end if;

  select * into sr from surahs where n = p_surah;
  if sr.n is null then raise exception 'invalid_surah'; end if;
  if p_from is null or p_to is null or p_from < 1 then raise exception 'invalid_ayah' using detail = sr.ayahs::text; end if;
  if p_from > p_to then raise exception 'invalid_range'; end if;
  if p_to > sr.ayahs then raise exception 'invalid_ayah' using detail = sr.ayahs::text; end if;
  v_due := coalesce(p_due, hifz_next_lesson(g, now()));
  if (v_due < today or v_due > today + 60) and not (p_id is not null and v_due = gl.due_date) then
    raise exception 'invalid_due';
  end if;
  if p_reps is not null and (p_reps < 1 or p_reps > 200) then raise exception 'invalid_reps'; end if;

  if p_id is null then
    -- Блокировка строки членства: два параллельных «Сохранить» не обойдут предел 10 (AC-52)
    perform 1 from gym_members where gym_id = g and user_id = v_user for update;
    select count(*) into n_open from hifz_goals where gym_id = g and user_id = v_user and status in ('active','ready','failed');
    if n_open >= 10 then raise exception 'too_many_goals'; end if;
    insert into hifz_goals (gym_id, user_id, surah, ayah_from, ayah_to, due_date, reps_target, created_by, by_ustaz)
    values (g, v_user, p_surah, p_from, p_to, v_due, p_reps, auth.uid(), v_staff)
    returning * into gl;
  else
    -- Статус и вердикт не меняются: после «Не сдал» ученик правит и сдаёт снова (AC-56)
    update hifz_goals set surah = p_surah, ayah_from = p_from, ayah_to = p_to, due_date = v_due, reps_target = p_reps,
                          updated_at = now()
    where id = p_id returning * into gl;
  end if;
  return gl;
end $$;

-- ===== Удалить фрагмент (AC-56, AC-58) =====
-- Повторения удаляются каскадом, ошибки на словах остаются (goal_id → null).
create or replace function public.delete_goal(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gl hifz_goals;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into gl from hifz_goals where id = p_id;
  if gl.id is null or not can_read_student(gl.gym_id, gl.user_id) then raise exception 'forbidden'; end if;
  if not is_group_staff(gl.gym_id) and (gl.user_id <> auth.uid() or gl.by_ustaz) then raise exception 'forbidden'; end if;
  if gl.status = 'passed' then raise exception 'goal_closed'; end if;
  delete from hifz_goals where id = p_id;
end $$;

-- ===== «Готов к сдаче» / «Ещё не готов» (AC-55) =====
-- Только сам ученик. Возврат — к прежнему статусу: «Не сдал», если устаз уже ставил его, иначе «В работе».
create or replace function public.set_goal_ready(p_id uuid, p_ready boolean) returns public.hifz_goals
language plpgsql security definer set search_path = public as $$
declare gl hifz_goals;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into gl from hifz_goals where id = p_id;
  if gl.id is null or gl.user_id <> auth.uid() or not can_read_student(gl.gym_id, gl.user_id) then raise exception 'forbidden'; end if;
  if gl.status = 'passed' then raise exception 'goal_closed'; end if;
  update hifz_goals
  set status = case when coalesce(p_ready, false) then 'ready'
                    when verdict = 'failed' then 'failed' else 'active' end,
      updated_at = now()
  where id = p_id returning * into gl;
  return gl;
end $$;

-- ===== Вердикт устаза «Сдал» / «Не сдал» (AC-59, решение 2) =====
-- Из любого открытого статуса. «Сдал» можно сменить на «Не сдал» и обратно в течение 7 дней, потом — goal_closed.
-- Ученику — сообщение в очередь notifications (доставка — этап 5), только при смене статуса.
create or replace function public.set_goal_verdict(p_id uuid, p_passed boolean) returns public.hifz_goals
language plpgsql security definer set search_path = public as $$
declare
  gl hifz_goals;
  v_new text;
  v_label text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into gl from hifz_goals where id = p_id;
  if gl.id is null or not can_read_student(gl.gym_id, gl.user_id) or not is_group_staff(gl.gym_id) then
    raise exception 'forbidden';                                        -- ученик сам себе не ставит (AC-57)
  end if;
  if p_passed is null then raise exception 'invalid_verdict'; end if;
  if gl.status = 'passed' and gl.verdict_at < now() - interval '7 days' then raise exception 'goal_closed'; end if;
  v_new := case when p_passed then 'passed' else 'failed' end;
  if gl.status = v_new then return gl; end if;                          -- повторное нажатие — без второго сообщения
  update hifz_goals set status = v_new, verdict = v_new, verdict_at = now(), verdict_by = auth.uid(), updated_at = now()
  where id = p_id returning * into gl;
  v_label := hifz_goal_label(gl);
  if p_passed then
    perform notify_student(gl.user_id, 'hifz_verdict', gl.id::text,
      '✅ Устаз принял заучивание: ' || v_label,
      '✅ Устаз жаттоону кабыл алды: ' || v_label);
  else
    perform notify_student(gl.user_id, 'hifz_verdict', gl.id::text,
      '❌ Заучивание не сдано: ' || v_label || '. Повтори и сдай снова',
      '❌ Жаттоо тапшырылган жок: ' || v_label || '. Кайталап, кайра тапшыр');
  end if;
  return gl;
end $$;

-- ===== Общее замечание к фрагменту (AC-59, AC-40a) =====
-- Пустой текст — замечания нет. Сообщение ученику — только если раньше замечания не было (правка — без сообщения).
-- Текст как у замечания на слове, вместо аята — «с–по»: «✍️ Устаз оставил замечание: Аль-Мульк 67:10–20 — «…»».
create or replace function public.set_goal_note(p_id uuid, p_note text) returns public.hifz_goals
language plpgsql security definer set search_path = public as $$
declare
  gl hifz_goals;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_was boolean;
  v_name text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into gl from hifz_goals where id = p_id;
  if gl.id is null or not can_read_student(gl.gym_id, gl.user_id) or not is_group_staff(gl.gym_id) then
    raise exception 'forbidden';
  end if;
  if length(v_note) > 1000 then raise exception 'note_too_long'; end if;
  v_was := gl.ustaz_note is not null;
  update hifz_goals set ustaz_note = v_note, note_at = case when v_note is null then null else now() end, updated_at = now()
  where id = p_id returning * into gl;
  if not v_was and v_note is not null then
    select name_ru into v_name from surahs where n = gl.surah;
    perform notify_student(gl.user_id, 'hifz_remark', gl.id::text,
      '✍️ Устаз оставил замечание: ' || v_name || ' ' || gl.surah || ':' || gl.ayah_from || '–' || gl.ayah_to || ' — «' || v_note || '»',
      '✍️ Устаз эскертүү калтырды: ' || v_name || ' ' || gl.surah || ':' || gl.ayah_from || '–' || gl.ayah_to || ' — «' || v_note || '»');
  end if;
  return gl;
end $$;

-- ===== Фрагменты ученика («Заучивание», карточка ученика) и один фрагмент (/hifz/:id) =====
-- Один RPC вместо построчного чтения readings во фронтенде (план, «Производительность»).
create or replace function public.student_goals(p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  g uuid; v_role text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id, role into g, v_role from gym_members where user_id = v_user;
  if g is null or not can_read_student(g, v_user) then raise exception 'forbidden'; end if;
  if v_role <> 'student' then raise exception 'not_a_student'; end if;
  return coalesce((select jsonb_agg(hifz_goal_json(gl) order by gl.due_date, gl.created_at)
                   from hifz_goals gl where gl.gym_id = g and gl.user_id = v_user), '[]'::jsonb);
end $$;

create or replace function public.goal_detail(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare gl hifz_goals;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into gl from hifz_goals where id = p_id;
  if gl.id is null or not can_read_student(gl.gym_id, gl.user_id) then raise exception 'forbidden'; end if;
  return hifz_goal_json(gl);
end $$;

-- ===== mark_word: привязка к фрагменту (в этапе 3 любой p_goal давал invalid_goal) =====
-- p_goal — фрагмент того же ученика, слово — внутри его аятов; иначе invalid_goal. Права, ключ и уведомления — как в миграции 16.
-- Правка существующей отметки с p_goal привязывает её к фрагменту; без p_goal привязка сохраняется.
create or replace function public.mark_word(
  p_user uuid, p_word_key text, p_page int, p_word text, p_note text, p_goal uuid default null
) returns public.word_marks
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  g uuid;
  v_author text;
  v_note text := btrim(coalesce(p_note, ''));
  v_word text := btrim(coalesce(p_word, ''));
  s int; a int; wi int;
  sr surahs;
  next_start int;
  m word_marks;
  gl hifz_goals;
  v_new_remark boolean := false;
  v_inserted boolean := false;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  -- Права до любой проверки данных: посторонний не узнаёт, есть ли такой ученик (AC-44)
  select gym_id into g from gym_members where user_id = v_user and role = 'student';
  if g is null then raise exception 'forbidden'; end if;            -- не ученик, удалён из группы, устаз «себе»
  if v_user = auth.uid() then v_author := 'student';
  elsif is_group_staff(g) then v_author := 'ustaz';
  else raise exception 'forbidden';                                 -- одногруппник, устаз другой группы
  end if;

  if p_word_key is null or p_word_key !~ '^[0-9]{1,3}:[0-9]{1,3}:[0-9]{1,3}$' then raise exception 'invalid_word'; end if;
  s := split_part(p_word_key, ':', 1)::int; a := split_part(p_word_key, ':', 2)::int; wi := split_part(p_word_key, ':', 3)::int;
  select * into sr from surahs where n = s;
  -- Слово 0 — номер аята (знак ۝), его не отмечают
  if sr.n is null or a < 1 or a > sr.ayahs or wi < 1 then raise exception 'invalid_word'; end if;
  -- Только канонический ключ без ведущих нулей, слов в аяте — не больше 300 (ревью этапа 3, м2)
  if p_word_key <> s || ':' || a || ':' || wi or wi > 300 then raise exception 'invalid_word'; end if;
  if length(v_word) = 0 or length(v_word) > 100 then raise exception 'invalid_word'; end if;
  -- Страница — в пределах суры (сура может начинаться на странице, где кончается предыдущая)
  select coalesce(min(start_page), 604) into next_start from surahs where n = s + 1;
  if p_page is null or p_page < sr.start_page or p_page > next_start then raise exception 'invalid_page'; end if;
  if length(v_note) > 1000 then raise exception 'note_too_long'; end if;
  if p_goal is not null then
    select * into gl from hifz_goals where id = p_goal;
    -- Чужой фрагмент и слово вне его аятов — одинаково invalid_goal
    if gl.id is null or gl.user_id <> v_user or gl.gym_id <> g or gl.surah <> s or a < gl.ayah_from or a > gl.ayah_to then
      raise exception 'invalid_goal';
    end if;
  end if;

  select * into m from word_marks where gym_id = g and user_id = v_user and word_key = p_word_key for update;
  if m.id is null then
    begin
      insert into word_marks (gym_id, user_id, word_key, page, word, note, author, author_id, goal_id)
      values (g, v_user, p_word_key, p_page, v_word, v_note, v_author, auth.uid(), p_goal)
      returning * into m;
      v_inserted := true;
      v_new_remark := v_author = 'ustaz';
    exception when unique_violation then
      -- Параллельное нажатие (две вкладки): отметка уже есть — дальше как правка
      select * into m from word_marks where gym_id = g and user_id = v_user and word_key = p_word_key for update;
    end;
  end if;

  if not v_inserted then
    if v_author = 'student' then
      if m.author <> 'student' then raise exception 'forbidden'; end if;  -- замечание устаза ученик не правит (AC-32)
      update word_marks set note = v_note, page = p_page, word = v_word, goal_id = coalesce(p_goal, goal_id), updated_at = now()
      where id = m.id returning * into m;
    elsif m.author = 'student' then
      if v_note <> m.note then
        -- Устаз впервые написал поверх отметки ученика — это новое замечание устаза (AC-18, AC-40a)
        update word_marks set note = v_note, author = 'ustaz', author_id = auth.uid(), fixed = false, fixed_at = null,
                              goal_id = coalesce(p_goal, goal_id), updated_at = now()
        where id = m.id returning * into m;
        v_new_remark := true;
      elsif p_goal is not null and m.goal_id is distinct from p_goal then
        update word_marks set goal_id = p_goal, updated_at = now() where id = m.id returning * into m;
      end if;
    else
      update word_marks set note = v_note, goal_id = coalesce(p_goal, goal_id), updated_at = now()
      where id = m.id returning * into m;  -- правка замечания — без сообщения
    end if;
  end if;

  if v_new_remark then
    perform notify_student(v_user, 'hifz_remark', m.id::text,
      '✍️ Устаз оставил замечание: ' || sr.name_ru || ' ' || s || ':' || a || ' — '
        || case when v_note = '' then 'отмечено слово' else '«' || v_note || '»' end,
      '✍️ Устаз эскертүү калтырды: ' || sr.name_ru || ' ' || s || ':' || a || ' — '
        || case when v_note = '' then 'сөз белгиленди' else '«' || v_note || '»' end);
  end if;
  return m;
end $$;

-- ===== sync_reps: повторения фрагментов (AC-53, AC-54, AC-25, AC-57, AC-60) =====
-- kind = 'goal': только свой фрагмент (иначе forbidden), сданный — goal_closed; недели и «вовремя» нет.
-- Отмена — последнее неотменённое повторение фрагмента. Страницы — без изменений (миграция 16).
create or replace function public.sync_reps(p_ops jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid;
  op jsonb;
  v_id uuid; v_op text; v_kind text; v_week date; v_part text; v_at timestamptz; v_goal uuid;
  v_target uuid;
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
  if g is null then raise exception 'forbidden'; end if;  -- устаз, владелец, посторонний (AC-19, AC-44, AC-60)
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then raise exception 'invalid_ops'; end if;
  if jsonb_array_length(p_ops) > 200 then raise exception 'too_many_ops'; end if;
  cur := hifz_week_at(g, now());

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
          -- Неделя должна совпадать с моментом нажатия (±5 минут на расхождение часов у границы недели)
          if v_week not in (hifz_week_at(g, v_at - interval '5 minutes'), hifz_week_at(g, v_at + interval '5 minutes')) then
            raise exception 'invalid_week';
          end if;
          if (ensure_week(g, auth.uid(), v_week)).page_a is null then raise exception 'no_page'; end if;
          -- Дубль защиты AC-23 на клиенте: два нажатия ближе 300 мс — одно
          if exists (select 1 from readings where user_id = auth.uid() and kind = 'page' and week_start = v_week and part = v_part
                     and undone_at is null and abs(extract(epoch from read_at - v_at)) < 0.3) then
            raise exception 'too_fast';
          end if;
          begin
            insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, on_time)
            values (auth.uid(), v_id, g, 'page', v_week, v_part, v_at, v_at <= hifz_part_end(g, v_week, v_part));  -- AC-27
          exception when unique_violation then
            raise exception 'dup';  -- та же операция пришла параллельно (две вкладки): она уже сохранена
          end;
        else
          if exists (select 1 from readings where user_id = auth.uid() and undo_op = v_id) then raise exception 'dup'; end if;
          if v_week <> cur then raise exception 'forbidden_past_week'; end if;  -- AC-24
          -- Параллельная отмена могла снять то же прочтение — тогда берём следующее (не больше 5 попыток)
          v_done := false;
          for k in 1..5 loop
            v_target := null;
            select id into v_target from readings
            where user_id = auth.uid() and gym_id = g and kind = 'page' and week_start = v_week and part = v_part and undone_at is null
            order by read_at desc, created_at desc limit 1;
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

-- ===== Итоги ученика: + выученные аяты, суры, сданные фрагменты (AC-61) =====
-- Тело — как в миграции 14; добавлены learned_ayahs (уникальные аяты сданных фрагментов, пересечения — один раз),
-- learned_surahs (суры, полностью покрытые сданными фрагментами) и passed_goals (новые сверху).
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

  with wk as (
    select wp.week_start, wp.page_a, wp.page_b, wp.reps, wp.a_passed, wp.b_passed,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'A' and x.undone_at is null) a,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'B' and x.undone_at is null) b,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'A' and x.undone_at is null and x.on_time) a_on,
      (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = wp.week_start and x.part = 'B' and x.undone_at is null and x.on_time) b_on
    from week_pages wp where wp.gym_id = g and wp.user_id = v_user and wp.week_start < w
  )
  select count(*) filter (where a_on >= reps and b_on >= reps),
         coalesce((select jsonb_agg(jsonb_build_object('week_start', week_start, 'page_a', page_a, 'page_b', page_b, 'reps', reps,
                     'a', a, 'b', b, 'on_time', a_on >= reps and b_on >= reps, 'a_passed', a_passed, 'b_passed', b_passed)
                     order by week_start desc)
                   from (select * from wk order by week_start desc limit 8) l), '[]'::jsonb)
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

-- ===== Список учеников + «К сдаче: k» (AC-10, AC-55) =====
-- Тело — как в миграции 16, добавлено ready_goals.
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

-- ===== Права =====
revoke execute on function public.save_goal(uuid, uuid, int, int, int, date, int) from public, anon;
revoke execute on function public.delete_goal(uuid) from public, anon;
revoke execute on function public.set_goal_ready(uuid, boolean) from public, anon;
revoke execute on function public.set_goal_verdict(uuid, boolean) from public, anon;
revoke execute on function public.set_goal_note(uuid, text) from public, anon;
revoke execute on function public.student_goals(uuid) from public, anon;
revoke execute on function public.goal_detail(uuid) from public, anon;
revoke execute on function public.mark_word(uuid, text, int, text, text, uuid) from public, anon;
revoke execute on function public.sync_reps(jsonb) from public, anon;
revoke execute on function public.student_stats(uuid) from public, anon;
revoke execute on function public.group_students(uuid) from public, anon;
grant execute on function public.save_goal(uuid, uuid, int, int, int, date, int) to authenticated;
grant execute on function public.delete_goal(uuid) to authenticated;
grant execute on function public.set_goal_ready(uuid, boolean) to authenticated;
grant execute on function public.set_goal_verdict(uuid, boolean) to authenticated;
grant execute on function public.set_goal_note(uuid, text) to authenticated;
grant execute on function public.student_goals(uuid) to authenticated;
grant execute on function public.goal_detail(uuid) to authenticated;
grant execute on function public.mark_word(uuid, text, int, text, text, uuid) to authenticated;
grant execute on function public.sync_reps(jsonb) to authenticated;
grant execute on function public.student_stats(uuid) to authenticated;
grant execute on function public.group_students(uuid) to authenticated;
