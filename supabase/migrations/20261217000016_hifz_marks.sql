-- Kazyk · Хифз, этап 3: ошибки и замечания на словах мусхафа
-- (план specs/hifz.plan.md, «Этап 3»; AC-17, 18, 32, 33, 34, 40a).
-- Механика — как marks в reference/hifz/app.js: одна отметка на слово «сура:аят:слово», заметка, «Исправлено».
-- В конце — исправления по ревью этапов 1–2: sync_reps (итог отмены после гонки), set_part_verdict (bad_week).
-- Новое: отметки хранятся на сервере, у каждой есть автор (ученик или устаз), устаз видит и правит ошибки ученика.

-- ===== Таблица =====
create table if not exists public.word_marks (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  word_key text not null check (word_key ~ '^[0-9]{1,3}:[0-9]{1,3}:[0-9]{1,3}$'),  -- «сура:аят:слово», как ключ в reference
  page int not null check (page between 1 and 604),
  word text not null check (length(word) <= 100),           -- слово как в мусхафе: показать строку, даже если мусхаф не загружен
  note text not null default '' check (length(note) <= 1000),
  author text not null check (author in ('student','ustaz')),
  author_id uuid references public.profiles on delete set null,
  goal_id uuid,                                              -- FK на hifz_goals — этап 4 (on delete set null)
  fixed boolean not null default false,
  fixed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gym_id, user_id, word_key)
);
create index if not exists word_marks_open_idx on public.word_marks (gym_id, user_id) where not fixed;

-- RLS: читают сам ученик и staff его группы (can_read_student — единственная точка, AC-18/42/44/45). Запись — только RPC.
-- Явный revoke от anon: права по умолчанию Supabase выдают anon доступ к новым таблицам.
alter table public.word_marks enable row level security;
revoke all on public.word_marks from anon;
revoke insert, update, delete on public.word_marks from authenticated;
grant select on public.word_marks to authenticated;
create policy "word_marks: ученик и staff" on public.word_marks
  for select to authenticated using (public.can_read_student(gym_id, user_id));

-- ===== Уведомление ученику (внутренняя) =====
-- Ставит сообщение в очередь notifications; отправляет notify-send (доставка и кнопка — этап 5).
-- Текст выбирается по profiles.lang в момент постановки. notify = false (/stop, «Напоминания») — ничего (AC-41).
create or replace function public.notify_student(u uuid, p_kind text, p_ref text, p_text_ru text, p_text_ky text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_lang text; v_notify boolean;
begin
  select lang, notify into v_lang, v_notify from profiles where id = u;
  if not found or not coalesce(v_notify, false) then return false; end if;
  insert into notifications (user_id, kind, text, ref)
  values (u, p_kind, case when v_lang = 'ky' then p_text_ky else p_text_ru end, p_ref);
  return true;
end $$;
revoke execute on function public.notify_student(uuid, text, text, text, text) from public, anon, authenticated;

-- ===== Отметить слово / сохранить заметку (AC-17, AC-18, AC-32, AC-40a) =====
-- Ученик — только себе (author = student); чужое замечание устаза не правит (forbidden), «Исправлено» — set_mark_fixed.
-- Staff группы — любому ученику группы (author = ustaz). Если staff пишет заметку поверх отметки ученика,
-- она становится замечанием устаза и снова открыта («К уроку»).
-- Уведомление AC-40a — только при новом замечании устаза (новая отметка или впервые поверх отметки ученика); правка — без него.
-- p_goal — привязка к фрагменту заучивания (этап 4); пока фрагментов нет, любой p_goal → invalid_goal.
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
  -- Только канонический ключ без ведущих нулей («067:05:2» был бы дублем той же отметки), слов в аяте — не больше 300
  -- (ревью этапа 3, м2; самый длинный аят 2:282 — около 130 слов)
  if p_word_key <> s || ':' || a || ':' || wi or wi > 300 then raise exception 'invalid_word'; end if;
  if length(v_word) = 0 or length(v_word) > 100 then raise exception 'invalid_word'; end if;
  -- Страница — в пределах суры (сура может начинаться на странице, где кончается предыдущая)
  select coalesce(min(start_page), 604) into next_start from surahs where n = s + 1;
  if p_page is null or p_page < sr.start_page or p_page > next_start then raise exception 'invalid_page'; end if;
  if length(v_note) > 1000 then raise exception 'note_too_long'; end if;
  if p_goal is not null then raise exception 'invalid_goal'; end if;  -- фрагменты — этап 4

  select * into m from word_marks where gym_id = g and user_id = v_user and word_key = p_word_key for update;
  if m.id is null then
    begin
      insert into word_marks (gym_id, user_id, word_key, page, word, note, author, author_id)
      values (g, v_user, p_word_key, p_page, v_word, v_note, v_author, auth.uid())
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
      update word_marks set note = v_note, page = p_page, word = v_word, updated_at = now()
      where id = m.id returning * into m;
    elsif m.author = 'student' then
      if v_note <> m.note then
        -- Устаз впервые написал поверх отметки ученика — это новое замечание устаза (AC-18, AC-40a)
        update word_marks set note = v_note, author = 'ustaz', author_id = auth.uid(), fixed = false, fixed_at = null, updated_at = now()
        where id = m.id returning * into m;
        v_new_remark := true;
      end if;
    else
      update word_marks set note = v_note, updated_at = now() where id = m.id returning * into m;  -- правка замечания — без сообщения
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

-- ===== «Исправлено» / «Вернуть» (AC-18, AC-32, AC-33) =====
-- Ученик — на любой своей отметке, в том числе на замечании устаза; staff — у любого ученика своей группы.
create or replace function public.set_mark_fixed(p_mark uuid, p_fixed boolean) returns public.word_marks
language plpgsql security definer set search_path = public as $$
declare m word_marks;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into m from word_marks where id = p_mark;
  -- Нет отметки или нет прав — одинаковый ответ (AC-44)
  if m.id is null or not can_read_student(m.gym_id, m.user_id) then raise exception 'forbidden'; end if;
  update word_marks set fixed = coalesce(p_fixed, false),
                        fixed_at = case when coalesce(p_fixed, false) then now() end,
                        updated_at = now()
  where id = p_mark returning * into m;
  return m;
end $$;

-- ===== Удалить отметку (AC-18, AC-32) =====
-- Staff — любую отметку ученика своей группы; ученик — только свою (author = student), замечание устаза — forbidden.
create or replace function public.delete_mark(p_mark uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m word_marks;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into m from word_marks where id = p_mark;
  if m.id is null or not can_read_student(m.gym_id, m.user_id) then raise exception 'forbidden'; end if;
  if not is_group_staff(m.gym_id) and m.author <> 'student' then raise exception 'forbidden'; end if;
  delete from word_marks where id = p_mark;
end $$;

revoke execute on function public.mark_word(uuid, text, int, text, text, uuid) from public, anon;
revoke execute on function public.set_mark_fixed(uuid, boolean) from public, anon;
revoke execute on function public.delete_mark(uuid) from public, anon;
grant execute on function public.mark_word(uuid, text, int, text, text, uuid) to authenticated;
grant execute on function public.set_mark_fixed(uuid, boolean) to authenticated;
grant execute on function public.delete_mark(uuid) to authenticated;

-- ===== Список учеников + открытые ошибки (AC-10) =====
-- Тело — как в миграции 15, добавлено open_marks (один проход по word_marks_open_idx на ученика).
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


-- ===== Исправления по ревью этапов 1–2 =====
-- Ревью этапа 1 (итерация 2), м1: после 5 проигранных попыток отмены вернуть error, а не ok.
create or replace function public.sync_reps(p_ops jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid;
  op jsonb;
  v_id uuid; v_op text; v_kind text; v_week date; v_part text; v_at timestamptz;
  v_target uuid;
  v_status text;
  res jsonb := '[]'::jsonb;
  cur date;
  k int;
  v_done boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id into g from gym_members where user_id = auth.uid() and role = 'student';
  if g is null then raise exception 'forbidden'; end if;  -- устаз, владелец, посторонний (AC-19, AC-44)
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
        v_at := to_timestamp((op->>'at')::double precision / 1000);
      exception when others then
        raise exception 'invalid_op';
      end;
      if v_id is null or v_op not in ('add','undo') then raise exception 'invalid_op'; end if;
      if v_kind = 'goal' then raise exception 'forbidden'; end if;  -- заучивание — этап 4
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
    exception when others then
      v_status := sqlerrm;
      if v_status not in ('dup','empty','invalid_op','invalid_time','invalid_week','no_page','too_fast','forbidden_past_week','forbidden') then
        v_status := 'error';
      end if;
    end;
    res := res || jsonb_build_object('id', op->>'id', 'status', v_status);
  end loop;

  return jsonb_build_object('results', res, 'counts', jsonb_build_object(
    'week_start', cur,
    'A', (select count(*) from readings where user_id = auth.uid() and gym_id = g and kind = 'page' and week_start = cur and part = 'A' and undone_at is null),
    'B', (select count(*) from readings where user_id = auth.uid() and gym_id = g and kind = 'page' and week_start = cur and part = 'B' and undone_at is null)));
end $$;
revoke execute on function public.sync_reps(jsonb) from public, anon;
grant execute on function public.sync_reps(jsonb) to authenticated;

-- Ревью этапа 2, м1: p_week должен быть началом недели (воскресенье), иначе bad_week.
create or replace function public.set_part_verdict(
  p_gym uuid, p_user uuid, p_week date, p_part text, p_passed boolean, p_comment text
) returns public.week_pages
language plpgsql security definer set search_path = public as $$
declare
  cur date; r week_pages; v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  na int; nb int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  perform hifz_require_student(p_gym, p_user);
  if p_part is null or p_part not in ('A','B') then raise exception 'invalid_part'; end if;
  if length(v_comment) > 300 then raise exception 'comment_too_long'; end if;
  -- Ревью этапа 2, м1: дата не-воскресенья нашла бы строку другой недели, а update — ничего, без ошибки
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

  -- AC-16a: та же логика, что в ensure_week; ручное назначение (auto = false) не перезаписывается
  if coalesce(r.a_passed, true) and coalesce(r.b_passed, true) then
    na := ((r.page_a + 2 - 1) % 604) + 1;
  else
    na := r.page_a;
  end if;
  nb := (na % 604) + 1;
  update week_pages set page_a = na, page_b = nb, set_at = now()
  where gym_id = p_gym and user_id = p_user and week_start = p_week + 7 and auto
    and (page_a <> na or page_b <> nb);
  return r;
end $$;
revoke execute on function public.set_part_verdict(uuid, uuid, date, text, boolean, text) from public, anon;
grant execute on function public.set_part_verdict(uuid, uuid, date, text, boolean, text) to authenticated;
