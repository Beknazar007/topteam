-- Kazyk · Хифз, этап 5: напоминания в боте (план specs/hifz.plan.md, «Этап 5»; AC-39, 39a, 40, 41, 45).
-- hifz_reminders(p_now) ставит в очередь notifications утреннее, вечернее и «за 2 ч до урока» сообщения;
-- отправляет их notify-send (pg_cron раз в минуту, задание topteam-notify-send из миграции 009).
-- Время — Бишкек (UTC+6). Идемпотентность — частичный уникальный индекс (user_id, kind, ref): cron каждые 5 минут
-- и повторный запуск не дублируют сообщений (AC-41).

-- ===== Не чаще одного раза: утро и вечер — на дату, урок — на (неделя, часть) =====
-- Частичный: у старых уведомлений TopTeam ref мог повторяться, о них индекс не спотыкается.
create unique index if not exists notifications_hifz_once on public.notifications (user_id, kind, ref)
  where kind in ('hifz_morning', 'hifz_evening', 'hifz_lesson');

-- ===== Норма дня как pace() во фронтенде и в reference (мелочь м5 ревью этапа 1) =====
-- До конца части — hifz_norm (остаток до цели на дни до урока включительно, считая от сегодня или начала части).
-- После урока (p_now > p_to) — весь оставшийся остаток goal − cnt, а не goal − before_today, как в pace().
-- Боту нужна только текущая часть (p_now < p_to), но функция совпадает с pace() во всех случаях.
create or replace function public.hifz_pace_target(goal int, cnt int, before_today int,
                                                   p_now timestamptz, p_from timestamptz, p_to timestamptz) returns int
language sql immutable set search_path = public as $$
  select case when p_now > p_to then greatest(0, goal - cnt)
              else hifz_norm(goal, before_today, bishkek_date(p_now), bishkek_date(p_from), bishkek_date(p_to)) end
$$;
revoke execute on function public.hifz_pace_target(int, int, int, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;

-- ===== Напоминания (только pg_cron) =====
-- Получатели — текущие члены групп с ролью student и notify = true. Устаз, владелец, удалённый из группы
-- (строки gym_members нет, AC-45) и /stop (notify = false) — не получают (AC-41).
--   утро  (hifz_morning, ref = дата):  morning_at ≤ время < 20:00, страница назначена, текущая часть не набрала цель (AC-39);
--   вечер (hifz_evening, ref = дата):  20:00 ≤ время < 22:00, страница назначена, сегодня прочитано меньше нормы (AC-39a);
--   урок  (hifz_lesson,  ref = неделя:часть): за 2 ч до конца текущей части, если часть не набрала цель
--         или есть фрагменты «В работе» со сроком на этот урок; «Готов к сдаче» не считается (AC-40).
-- Строка «Заучивание: …» утром — по всем фрагментам «В работе», перед уроком — только со сроком на этот урок.
-- «До урока <d> дн.» — дни от сегодня до дня урока включительно (то же число, на которое делится норма, AC-28).
-- Тексты — на языке профиля (AC-37). Возвращает число новых сообщений в очереди.
create or replace function public.hifz_reminders(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_local timestamp := p_now at time zone 'Asia/Bishkek';
  v_today date := (p_now at time zone 'Asia/Bishkek')::date;
  v_time time := (p_now at time zone 'Asia/Bishkek')::time;
  v_evening boolean := v_time >= time '20:00' and v_time < time '22:00';
  w date; pt text; wp week_pages;
  v_from timestamptz; v_to timestamptz; v_lesson date;
  v_reps int; v_page int; v_assigned boolean;
  v_cnt int; v_before int; v_today_cnt int; v_target int; v_days int;
  v_want_m boolean; v_want_e boolean; v_want_l boolean;
  v_goals text; v_lesson_goals text; v_ky boolean;
  v_text text; v_n int := 0; k int;
begin
  for r in
    select m.gym_id, m.user_id, p.lang, gy.morning_at
    from gym_members m
    join profiles p on p.id = m.user_id
    join gyms gy on gy.id = m.gym_id
    where m.role = 'student' and p.notify
  loop
    w := hifz_week_at(r.gym_id, p_now);
    pt := hifz_current_part(r.gym_id, p_now);
    v_from := hifz_part_start(r.gym_id, w, pt);
    v_to := hifz_part_end(r.gym_id, w, pt);

    -- Сначала дешёвые проверки окна и «уже отправлено», чтобы не считать прочтения каждые 5 минут впустую
    v_want_m := v_time >= r.morning_at and v_time < time '20:00'
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_morning' and n.ref = v_today::text);
    v_want_e := v_evening
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_evening' and n.ref = v_today::text);
    v_want_l := p_now >= v_to - interval '2 hours' and p_now < v_to
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_lesson' and n.ref = w || ':' || pt);
    continue when not (v_want_m or v_want_e or v_want_l);

    wp := ensure_week(r.gym_id, r.user_id, w);
    v_assigned := wp.page_a is not null;
    v_page := case when pt = 'A' then wp.page_a else wp.page_b end;
    select coalesce(wp.reps, ss.reps, gy.reps_default) into v_reps
    from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = r.user_id where gy.id = r.gym_id;

    select count(*), count(*) filter (where bishkek_date(read_at) < v_today), count(*) filter (where bishkek_date(read_at) = v_today)
    into v_cnt, v_before, v_today_cnt
    from readings
    where user_id = r.user_id and gym_id = r.gym_id and kind = 'page' and week_start = w and part = pt
      and undone_at is null and read_at <= p_now;

    v_target := hifz_pace_target(v_reps, v_cnt, v_before, p_now, v_from, v_to);
    v_days := greatest(0, bishkek_date(v_to) - greatest(v_today, bishkek_date(v_from)) + 1);
    v_lesson := bishkek_date(v_to);
    v_ky := r.lang = 'ky';

    -- Строки фрагментов: «Заучивание: Аль-Мульк 1–10» (справочник сур один для ru и ky)
    select string_agg(case when v_ky then 'Жаттоо: ' else 'Заучивание: ' end || hifz_goal_label(gl), e'\n' order by gl.due_date, gl.created_at),
           string_agg(case when v_ky then 'Жаттоо: ' else 'Заучивание: ' end || hifz_goal_label(gl), e'\n' order by gl.created_at)
             filter (where gl.due_date = v_lesson)
    into v_goals, v_lesson_goals
    from hifz_goals gl
    where gl.gym_id = r.gym_id and gl.user_id = r.user_id and gl.status = 'active';

    if v_want_m and v_assigned and v_cnt < v_reps then
      v_text := case when v_ky
        then '☀️ Бүгүн: ' || v_page || '-бет — ' || v_target || ' жолу. Сабакка чейин ' || v_days || ' күн, окулду ' || v_cnt || '/' || v_reps
        else '☀️ Сегодня: стр. ' || v_page || ' — ' || v_target || ' раз. До урока ' || v_days || ' дн., прочитано ' || v_cnt || '/' || v_reps end;
      if v_goals is not null then v_text := v_text || e'\n' || v_goals; end if;
      insert into notifications (user_id, kind, text, ref) values (r.user_id, 'hifz_morning', v_text, v_today::text)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;

    if v_want_e and v_assigned and v_today_cnt < v_target then
      v_text := case when v_ky
        then '📖 Бүгүн ' || v_target || ' ичинен ' || v_today_cnt || ' окулду. ' || v_page || '-бет, сабакка чейин ' || (v_reps - v_cnt) || ' калды'
        else '📖 Сегодня прочитано ' || v_today_cnt || ' из ' || v_target || '. Стр. ' || v_page || ', осталось ' || (v_reps - v_cnt) || ' до урока' end;
      insert into notifications (user_id, kind, text, ref) values (r.user_id, 'hifz_evening', v_text, v_today::text)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;

    if v_want_l and ((v_assigned and v_cnt < v_reps) or v_lesson_goals is not null) then
      v_text := case when v_ky then '⏰ Сабакка 2 саат калды.' else '⏰ До урока 2 ч.' end;
      if v_assigned and v_cnt < v_reps then
        v_text := v_text || case when v_ky then ' ' || v_page || '-бет: ' else ' Стр. ' || v_page || ': ' end || v_cnt || '/' || v_reps;
      end if;
      if v_lesson_goals is not null then v_text := v_text || e'\n' || v_lesson_goals; end if;
      insert into notifications (user_id, kind, text, ref) values (r.user_id, 'hifz_lesson', v_text, w || ':' || pt)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;
  end loop;
  return v_n;
end $$;
revoke execute on function public.hifz_reminders(timestamptz) from public, anon, authenticated;

-- ===== Очередь для notify-send: + язык получателя (кнопка «Открыть Kazyk · Хифз» / «… ачуу») =====
-- Возвращаемый тип меняется — поэтому drop + create. Сообщения тем, кто успел выключить уведомления (/stop,
-- «Напоминания») между постановкой и отправкой, помечаются notify_off и не отправляются (AC-41).
-- Напоминания старше 2 ч не отправляются: утреннее в полночь или «за 2 ч до урока» после урока только мешают.
drop function if exists public.claim_notifications(int);
create function public.claim_notifications(p_limit int default 25)
returns table (id bigint, tg_id bigint, text text, lang text)
language sql security definer set search_path = public as $$
  with c as (
    select n.id from notifications n
    where n.sent_at is null and n.created_at > now() - interval '1 day'
      and (n.kind not in ('hifz_morning', 'hifz_evening', 'hifz_lesson') or n.created_at > now() - interval '2 hours')
    order by n.created_at
    limit p_limit
    for update skip locked
  ), u as (
    update notifications n
    set sent_at = now(), error = case when p.notify then null else 'notify_off' end
    from c, profiles p
    where n.id = c.id and p.id = n.user_id
    returning n.id, p.tg_id, n.text, p.lang, p.notify
  )
  select u.id, u.tg_id, u.text, u.lang from u where u.notify
$$;
revoke execute on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;

-- ===== pg_cron: каждые 5 минут =====
-- В PGlite (тесты) расширения нет — блок пропускается. cron.* — через execute, чтобы не требовать схемы cron при разборе.
do $do$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron не установлен — задание hifz-reminders не создаётся';
    return;
  end if;
  execute $s$select cron.schedule('hifz-reminders', '*/5 * * * *', 'select public.hifz_reminders()')$s$;
end
$do$;
