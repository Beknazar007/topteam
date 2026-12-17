-- Kazyk · Хифз, этап 1: мусхаф и чтение ученика (план specs/hifz.plan.md, «Этап 1»; AC-21…29, 31, 42).
-- Справочник сур, страницы недели (A/B), нажатия +1 с клиентским id (офлайн-очередь), sync_reps,
-- student_week, student_stats. Плюс исправление по ревью этапа 0: гонка в join_group (см. конец файла).
-- Время — Бишкек (UTC+6, без летнего времени): границы недели и частей считаются от уроков группы.

-- ===== Справочник сур (114 строк, сгенерировано supabase/scripts/gen-surahs.mjs из reference/hifz/mushaf-data.js) =====
-- Сервер не хранит текст мусхафа: только число аятов и название — для проверок (этап 4) и текстов бота (этап 5).
create table if not exists public.surahs (
  n          int primary key check (n between 1 and 114),
  name_ar    text not null,
  name_ru    text not null,
  start_page int not null check (start_page between 1 and 604),
  ayahs      int not null check (ayahs > 0)
);

insert into public.surahs (n, name_ar, name_ru, start_page, ayahs) values
  (1, 'الفَاتِحة', 'Аль-Фатиха', 1, 7),
  (2, 'البَقَرَة', 'Аль-Бакара', 2, 286),
  (3, 'آل عِمران', 'Аль Имран', 50, 200),
  (4, 'النِّسَاء', 'Ан-Ниса', 77, 176),
  (5, 'المَائدة', 'Аль-Маида', 106, 120),
  (6, 'الأنعَام', 'Аль-Анъам', 128, 165),
  (7, 'الأعرَاف', 'Аль-Аъраф', 151, 206),
  (8, 'الأنفَال', 'Аль-Анфаль', 177, 75),
  (9, 'التوبَة', 'Ат-Тауба', 187, 129),
  (10, 'يُونس', 'Юнус', 208, 109),
  (11, 'هُود', 'Худ', 221, 123),
  (12, 'يُوسُف', 'Юсуф', 235, 111),
  (13, 'الرَّعد', 'Ар-Раъд', 249, 43),
  (14, 'إبراهِيم', 'Ибрахим', 255, 52),
  (15, 'الحِجر', 'Аль-Хиджр', 262, 99),
  (16, 'النَّحل', 'Ан-Нахль', 267, 128),
  (17, 'الإسرَاء', 'Аль-Исра', 282, 111),
  (18, 'الكَهف', 'Аль-Кахф', 293, 110),
  (19, 'مَريَم', 'Марьям', 305, 98),
  (20, 'طه', 'Та Ха', 312, 135),
  (21, 'الأنبيَاء', 'Аль-Анбийа', 322, 112),
  (22, 'الحج', 'Аль-Хаджж', 332, 78),
  (23, 'المؤمنُون', 'Аль-Муъминун', 342, 118),
  (24, 'النور', 'Ан-Нур', 350, 64),
  (25, 'الفُرقَان', 'Аль-Фуркан', 359, 77),
  (26, 'الشعراء', 'Аш-Шуара', 367, 227),
  (27, 'النَّمل', 'Ан-Намль', 377, 93),
  (28, 'القَصَص', 'Аль-Касас', 385, 88),
  (29, 'العَنكبُوت', 'Аль-Анкабут', 396, 69),
  (30, 'الرُّوم', 'Ар-Рум', 404, 60),
  (31, 'لُقمَان', 'Лукман', 411, 34),
  (32, 'السَّجدة', 'Ас-Саджда', 415, 30),
  (33, 'الأحزَاب', 'Аль-Ахзаб', 418, 73),
  (34, 'سَبإ', 'Саба', 428, 54),
  (35, 'فَاطِر', 'Фатыр', 434, 45),
  (36, 'يسٓ', 'Я Син', 440, 83),
  (37, 'الصَّافَات', 'Ас-Саффат', 446, 182),
  (38, 'صٓ', 'Сад', 453, 88),
  (39, 'الزُّمَر', 'Аз-Зумар', 458, 75),
  (40, 'غَافِر', 'Гафир', 467, 85),
  (41, 'فُصِّلَت', 'Фуссилят', 477, 54),
  (42, 'الشُّوري', 'Аш-Шура', 483, 53),
  (43, 'الزُّخرُف', 'Аз-Зухруф', 489, 89),
  (44, 'الدُّخان', 'Ад-Духан', 496, 59),
  (45, 'الجاثِية', 'Аль-Джасия', 499, 37),
  (46, 'الأحقَاف', 'Аль-Ахкаф', 502, 35),
  (47, 'مُحمد', 'Мухаммад', 507, 38),
  (48, 'الفَتح', 'Аль-Фатх', 511, 29),
  (49, 'الحُجُرَات', 'Аль-Худжурат', 515, 18),
  (50, 'قٓ', 'Каф', 518, 45),
  (51, 'الذَّاريَات', 'Аз-Зарият', 520, 60),
  (52, 'الطُّور', 'Ат-Тур', 523, 49),
  (53, 'النَّجم', 'Ан-Наджм', 526, 62),
  (54, 'القَمَر', 'Аль-Камар', 528, 55),
  (55, 'الرَّحمٰن', 'Ар-Рахман', 531, 78),
  (56, 'الوَاقِعة', 'Аль-Вакиа', 534, 96),
  (57, 'الحدِيد', 'Аль-Хадид', 537, 29),
  (58, 'المُجَادلة', 'Аль-Муджадаля', 542, 22),
  (59, 'الحَشر', 'Аль-Хашр', 545, 24),
  (60, 'المُمتَحنَة', 'Аль-Мумтахана', 549, 13),
  (61, 'الصَّف', 'Ас-Сафф', 551, 14),
  (62, 'الجُمعَة', 'Аль-Джумуа', 553, 11),
  (63, 'المُنَافِقُونَ', 'Аль-Мунафикун', 554, 11),
  (64, 'التغَابُن', 'Ат-Тагабун', 556, 18),
  (65, 'الطَّلَاق', 'Ат-Талак', 558, 12),
  (66, 'التَّحرِيم', 'Ат-Тахрим', 560, 12),
  (67, 'المُلك', 'Аль-Мульк', 562, 30),
  (68, 'القَلَم', 'Аль-Калам', 564, 52),
  (69, 'الحَاقة', 'Аль-Хакка', 566, 52),
  (70, 'المَعَارج', 'Аль-Маариж', 568, 44),
  (71, 'نُوح', 'Нух', 570, 28),
  (72, 'الجِن', 'Аль-Джинн', 572, 28),
  (73, 'المُزمل', 'Аль-Музаммиль', 574, 20),
  (74, 'المُدثر', 'Аль-Муддассир', 575, 56),
  (75, 'القِيَامة', 'Аль-Кыяма', 577, 40),
  (76, 'الإنسَان', 'Аль-Инсан', 578, 31),
  (77, 'المُرسَلات', 'Аль-Мурсалят', 580, 50),
  (78, 'النَّبَإ', 'Ан-Наба', 582, 40),
  (79, 'النَّازعَات', 'Ан-Назиат', 583, 46),
  (80, 'عَبَسَ', 'Абаса', 585, 42),
  (81, 'التَّكوير', 'Ат-Таквир', 586, 29),
  (82, 'الانفِطَار', 'Аль-Инфитар', 587, 19),
  (83, 'المُطَففين', 'Аль-Мутаффифин', 587, 36),
  (84, 'الانشِقَاق', 'Аль-Иншикак', 589, 25),
  (85, 'البُرُوج', 'Аль-Бурудж', 590, 22),
  (86, 'الطَّارق', 'Ат-Тарик', 591, 17),
  (87, 'الأعلى', 'Аль-Аъля', 591, 19),
  (88, 'الغَاشِية', 'Аль-Гашия', 592, 26),
  (89, 'الفَجر', 'Аль-Фаджр', 593, 30),
  (90, 'البَلَد', 'Аль-Балад', 594, 20),
  (91, 'الشَّمس', 'Аш-Шамс', 595, 15),
  (92, 'اللَّيل', 'Аль-Лайль', 595, 21),
  (93, 'الضُّحى', 'Ад-Духа', 596, 11),
  (94, 'الشَّرح', 'Аш-Шарх', 596, 8),
  (95, 'التِّين', 'Ат-Тин', 597, 8),
  (96, 'العَلَق', 'Аль-Алак', 597, 19),
  (97, 'القَدر', 'Аль-Кадр', 598, 5),
  (98, 'البَينَة', 'Аль-Баййина', 598, 8),
  (99, 'الزَّلزَلة', 'Аз-Залзаля', 599, 8),
  (100, 'العَاديَات', 'Аль-Адийат', 599, 11),
  (101, 'القَارعَة', 'Аль-Кариа', 600, 11),
  (102, 'التَّكاثُر', 'Ат-Такасур', 600, 8),
  (103, 'العَصر', 'Аль-Аср', 601, 3),
  (104, 'الهُمَزة', 'Аль-Хумаза', 601, 9),
  (105, 'الفِيل', 'Аль-Филь', 601, 5),
  (106, 'قُرَيش', 'Курайш', 602, 4),
  (107, 'المَاعُون', 'Аль-Маун', 602, 7),
  (108, 'الكَوثر', 'Аль-Кавсар', 602, 3),
  (109, 'الكافِرون', 'Аль-Кафирун', 603, 6),
  (110, 'النَّصر', 'Ан-Наср', 603, 3),
  (111, 'المَسَد', 'Аль-Масад', 603, 5),
  (112, 'الإخلَاص', 'Аль-Ихлас', 604, 4),
  (113, 'الفَلَق', 'Аль-Фалак', 604, 5),
  (114, 'النَّاس', 'Ан-Нас', 604, 6)
on conflict (n) do nothing;

alter table public.surahs enable row level security;
revoke all on public.surahs from anon;
revoke insert, update, delete on public.surahs from authenticated;
grant select on public.surahs to authenticated;
-- Публичный справочник: читают все вошедшие
create policy "surahs: все вошедшие" on public.surahs for select to authenticated using (true);

-- ===== Личная цель повторений (этап 2 задаёт её через set_student_reps; null — как у группы) =====
create table if not exists public.student_settings (
  gym_id     uuid not null references public.gyms on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  reps       int check (reps between 1 and 200),
  updated_by uuid references public.profiles on delete set null,
  updated_at timestamptz not null default now(),
  primary key (gym_id, user_id)
);

-- ===== Страницы недели: одна строка на (ученик, неделя) =====
-- Неделя начинается воскресным уроком; week_start — дата этого воскресенья по Бишкеку.
-- reps — цель, действовавшая в эту неделю (AC-15: прошлые недели считаются по старой цели).
create table if not exists public.week_pages (
  gym_id     uuid not null references public.gyms on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  week_start date not null check (extract(dow from week_start) = 0),
  page_a     int not null check (page_a between 1 and 604),
  page_b     int not null check (page_b between 1 and 604),
  reps       int not null check (reps between 1 and 200),
  auto       boolean not null default true,  -- false = назначено устазом вручную (этап 2)
  set_by     uuid references public.profiles on delete set null,
  set_at     timestamptz not null default now(),
  a_passed   boolean, a_comment text check (length(a_comment) <= 300),
  b_passed   boolean, b_comment text check (length(b_comment) <= 300),
  verdict_by uuid references public.profiles on delete set null,
  verdict_at timestamptz,
  primary key (gym_id, user_id, week_start)
);

-- ===== Прочтения: одна строка на нажатие +1 =====
-- id — клиентский op-id: ключ идемпотентности офлайн-очереди (повторная отправка даёт dup, а не дубль).
-- Отмена не удаляет строку, а ставит undone_at и свой op-id в undo_op — повтор отмены тоже безопасен.
create table if not exists public.readings (
  user_id    uuid not null references public.profiles on delete cascade,
  id         uuid not null,
  gym_id     uuid not null references public.gyms on delete cascade,
  kind       text not null check (kind in ('page','goal')),
  week_start date,
  part       text check (part in ('A','B')),
  goal_id    uuid,  -- внешний ключ на hifz_goals появится в этапе 4
  read_at    timestamptz not null,
  on_time    boolean not null default false,
  undone_at  timestamptz,
  undo_op    uuid,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  unique (user_id, undo_op),
  check ((kind = 'page' and week_start is not null and part is not null and goal_id is null)
      or (kind = 'goal' and goal_id is not null and week_start is null and part is null))
);
create index if not exists readings_week_idx on public.readings (user_id, week_start, part) where kind = 'page' and undone_at is null;
create index if not exists readings_goal_idx on public.readings (goal_id) where goal_id is not null;
create index if not exists readings_time_idx on public.readings (user_id, read_at);
create index if not exists readings_gym_idx  on public.readings (gym_id);

-- RLS: чтение — только через can_read_student (сам ученик или staff его группы, AC-42/44/45); запись — только RPC.
-- Явный revoke от anon: права по умолчанию Supabase выдают anon доступ к новым таблицам.
alter table public.student_settings enable row level security;
alter table public.week_pages enable row level security;
alter table public.readings enable row level security;
revoke all on public.student_settings, public.week_pages, public.readings from anon;
revoke insert, update, delete on public.student_settings, public.week_pages, public.readings from authenticated;
grant select on public.student_settings, public.week_pages, public.readings to authenticated;
create policy "student_settings: ученик и staff" on public.student_settings
  for select to authenticated using (public.can_read_student(gym_id, user_id));
create policy "week_pages: ученик и staff" on public.week_pages
  for select to authenticated using (public.can_read_student(gym_id, user_id));
create policy "readings: ученик и staff" on public.readings
  for select to authenticated using (public.can_read_student(gym_id, user_id));

-- ===== Время (внутренние) =====
-- Неделя по моменту ts: воскресенье по Бишкеку; до воскресного урока — ещё прошлая неделя (как weekKeyAt в reference).
create or replace function public.hifz_week_at(g uuid, ts timestamptz) returns date
language sql stable security definer set search_path = public as $$
  select case when l < (s + gy.lesson_sun) then s - 7 else s end
  from (select (ts at time zone 'Asia/Bishkek') l) x,
       lateral (select (x.l::date - extract(dow from x.l::date)::int) s) y,
       gyms gy
  where gy.id = g
$$;

-- Часть A: от воскресного урока до урока в четверг; часть B: от него до следующего воскресного урока.
create or replace function public.hifz_part_start(g uuid, w date, p text) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when p = 'A' then (w + gy.lesson_sun) else ((w + 4) + gy.lesson_thu) end at time zone 'Asia/Bishkek'
  from gyms gy where gy.id = g
$$;

create or replace function public.hifz_part_end(g uuid, w date, p text) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when p = 'A' then ((w + 4) + gy.lesson_thu) else ((w + 7) + gy.lesson_sun) end at time zone 'Asia/Bishkek'
  from gyms gy where gy.id = g
$$;

create or replace function public.hifz_current_part(g uuid, ts timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select case when ts < hifz_part_end(g, hifz_week_at(g, ts), 'A') then 'A' else 'B' end
$$;

-- Норма на сегодня (AC-28): остаток до цели, делённый на дни от сегодня (или от начала части) до дня урока включительно.
-- В день урока и позже — весь остаток. Та же формула — norm() в apps/web/src/lib/hifz-week.ts.
create or replace function public.hifz_norm(goal int, before_today int, today date, start_date date, lesson_date date) returns int
language sql immutable set search_path = public as $$
  select case when lesson_date - greatest(today, start_date) + 1 <= 0 then greatest(0, goal - before_today)
              else ceil(greatest(0, goal - before_today)::numeric / (lesson_date - greatest(today, start_date) + 1))::int end
$$;

-- ===== Ленивая неделя =====
-- Строка недели создаётся при первом обращении от последней известной: сдвиг +2 (после 604 — 1),
-- а если у прошлой недели есть «Не сдал» — те же страницы (AC-16a). Нет ни одной прошлой строки — null
-- («Страница не назначена», AC-11/22). Будущие недели не записываются, только считаются.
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
  select * into r from week_pages where gym_id = g and user_id = u and week_start < w order by week_start desc limit 1;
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
    r.verdict_by := null; r.verdict_at := null;
    if r.week_start <= cur then
      insert into week_pages select r.* on conflict do nothing;
    end if;
  end loop;
  return r;
end $$;

-- ===== Неделя ученика (экраны «Чтение» и «Неделя», карточка ученика у устаза) =====
-- Время — в миллисекундах эпохи (фронтенд сравнивает с Date.now()). Даты дней — по Бишкеку.
create or replace function public.student_week(p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_user uuid := coalesce(p_user, auth.uid());
  g uuid; v_role text; gy gyms;
  w date; r week_pages; v_reps int;
  today date := bishkek_today();
  parts jsonb := '{}'::jsonb; days jsonb;
  pt text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id, role into g, v_role from gym_members where user_id = v_user;
  -- Одинаковый ответ «нет группы» и «чужая группа»: посторонний не узнаёт, существует ли ученик (AC-44)
  if g is null or not can_read_student(g, v_user) then raise exception 'forbidden'; end if;
  if v_role <> 'student' then raise exception 'not_a_student'; end if;
  select * into gy from gyms where id = g;
  w := hifz_week_at(g, now());
  r := ensure_week(g, v_user, w);
  select coalesce(r.reps, ss.reps, gy.reps_default) into v_reps
  from (select 1) x left join student_settings ss on ss.gym_id = g and ss.user_id = v_user;

  foreach pt in array array['A','B'] loop
    parts := parts || jsonb_build_object(pt, (
      select jsonb_build_object(
        'from', (extract(epoch from hifz_part_start(g, w, pt)) * 1000)::bigint,
        'to', (extract(epoch from hifz_part_end(g, w, pt)) * 1000)::bigint,
        'count', count(*),
        'on_time', count(*) filter (where on_time),
        'before_today', count(*) filter (where bishkek_date(read_at) < today),
        'today', count(*) filter (where bishkek_date(read_at) = today))
      from readings
      where user_id = v_user and gym_id = g and kind = 'page' and week_start = w and part = pt and undone_at is null));
  end loop;

  select jsonb_agg(jsonb_build_object(
           'date', d::date,
           'a', (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = w
                   and x.part = 'A' and x.undone_at is null and bishkek_date(x.read_at) = d::date),
           'b', (select count(*) from readings x where x.user_id = v_user and x.gym_id = g and x.kind = 'page' and x.week_start = w
                   and x.part = 'B' and x.undone_at is null and bishkek_date(x.read_at) = d::date),
           'any', (select count(*) from readings x where x.user_id = v_user and x.gym_id = g
                   and x.undone_at is null and bishkek_date(x.read_at) = d::date))
         order by d)
  into days
  from generate_series(w, w + 7, interval '1 day') d;

  return jsonb_build_object(
    'week_start', w,
    'assigned', r.page_a is not null,
    'page_a', r.page_a,
    'page_b', r.page_b,
    'reps', v_reps,
    'lesson_sun', to_char(gy.lesson_sun, 'HH24:MI'),
    'lesson_thu', to_char(gy.lesson_thu, 'HH24:MI'),
    'parts', parts,
    'days', days,
    'verdicts', jsonb_build_object('a_passed', r.a_passed, 'a_comment', r.a_comment,
                                   'b_passed', r.b_passed, 'b_comment', r.b_comment),
    'server_now', (extract(epoch from now()) * 1000)::bigint);
end $$;

-- ===== Итоги ученика (AC-29, AC-31) =====
-- Серия — дни подряд по Бишкеку с хотя бы одним прочтением (страница или фрагмент, AC-54) до сегодня,
-- а если сегодня пусто — до вчера. «Неделя вовремя» — обе части набрали цель до своих уроков.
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

  return jsonb_build_object('streak', v_streak, 'total', v_total, 'today_total', v_today,
    'weeks_on_time', v_on_time, 'past_weeks', v_past, 'activity', v_act);
end $$;

-- ===== Пакетная запись нажатий из офлайн-очереди =====
-- p_ops: [{id, op:'add'|'undo', kind:'page'|'goal', week:'YYYY-MM-DD', part:'A'|'B', at: мс эпохи}], не больше 200.
-- Каждая операция — в своём блоке с перехватом: ошибка одной не откатывает остальные.
-- Статусы: ok, dup (уже принята — повторная отправка), empty (нечего отменять), invalid_op, invalid_time, invalid_week,
-- no_page, too_fast, forbidden_past_week, forbidden (фрагменты — этап 4).
-- Писать может только ученик и только за себя: параметра пользователя нет (AC-19).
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
        insert into readings (user_id, id, gym_id, kind, week_start, part, read_at, on_time)
        values (auth.uid(), v_id, g, 'page', v_week, v_part, v_at, v_at <= hifz_part_end(g, v_week, v_part));  -- AC-27
      else
        if exists (select 1 from readings where user_id = auth.uid() and undo_op = v_id) then raise exception 'dup'; end if;
        if v_week <> cur then raise exception 'forbidden_past_week'; end if;  -- AC-24
        select id into v_target from readings
        where user_id = auth.uid() and gym_id = g and kind = 'page' and week_start = v_week and part = v_part and undone_at is null
        order by read_at desc, created_at desc limit 1;
        if v_target is null then raise exception 'empty'; end if;
        update readings set undone_at = now(), undo_op = v_id where user_id = auth.uid() and id = v_target;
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

-- Внутренние функции — не для клиентов
revoke execute on function public.hifz_week_at(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.hifz_part_start(uuid, date, text) from public, anon, authenticated;
revoke execute on function public.hifz_part_end(uuid, date, text) from public, anon, authenticated;
revoke execute on function public.hifz_current_part(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.hifz_norm(int, int, date, date, date) from public, anon, authenticated;
revoke execute on function public.ensure_week(uuid, uuid, date) from public, anon, authenticated;

revoke execute on function public.student_week(uuid) from public, anon;
revoke execute on function public.student_stats(uuid) from public, anon;
revoke execute on function public.sync_reps(jsonb) from public, anon;
grant execute on function public.student_week(uuid) to authenticated;
grant execute on function public.student_stats(uuid) to authenticated;
grant execute on function public.sync_reps(jsonb) to authenticated;

-- ===== Исправление по ревью этапа 0 (м1): гонка в join_group =====
-- Два одновременных вступления одного человека в разные группы проходят проверку, и второе упирается
-- в уникальный индекс gym_members_one_group сырой ошибкой. Теперь это already_in_group с названием группы (AC-5).
create or replace function public.join_group(p_code text) returns public.gyms
language plpgsql security definer set search_path = public as $$
declare
  g gyms;
  cur_name text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into g from gyms where invite_code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'invalid_invite_code'; end if;
  select gy.name into cur_name from gym_members m join gyms gy on gy.id = m.gym_id
  where m.user_id = auth.uid() and m.gym_id <> g.id;
  if cur_name is not null then
    raise exception 'already_in_group' using detail = cur_name;
  end if;
  begin
    insert into gym_members (gym_id, user_id, role) values (g.id, auth.uid(), 'student') on conflict (gym_id, user_id) do nothing;
  exception when unique_violation then
    select gy.name into cur_name from gym_members m join gyms gy on gy.id = m.gym_id where m.user_id = auth.uid();
    raise exception 'already_in_group' using detail = coalesce(cur_name, '');
  end;
  return g;
end $$;
revoke execute on function public.join_group(text) from public, anon;
grant execute on function public.join_group(text) to authenticated;
