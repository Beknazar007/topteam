-- Kazyk · Хифз, этап 6: окна напоминаний (ревью этапа 5, итерация 1: замечание 1, мелочи м1–м5, м7).
-- Было: утро досылалось до 20:00, а условие проверялось по части, идущей в момент запуска cron. В Вс 18:05 (после урока,
-- новая часть с 0) приходило «☀️ Сегодня: стр. 66 — 6 раз», в 20:05 — «0 из 6», в Чт 21:05 — вечернее по части,
-- которой 5 минут. Прилежный ученик получал их каждый урок.
-- Стало:
--   утро  — только пока идёт та же часть, что и в момент morning_at сегодня, и не дольше 3 ч после morning_at (м3);
--   вечер — только если текущая часть началась не сегодня: в Вс и Чт после урока на новую страницу норма дня
--           ещё не накоплена. До урока в тот же день (Чт 20:05 при уроке в 21:00) — как раньше;
--   срок годности в строке (expires_at): утро — morning_at + 3 ч, вечер — 22:00, урочное — начало урока (м2);
--   ученик без страниц недели и без окна урока пропускается до ensure_week и подсчётов (м1);
--   claim_notifications не отправляет hifz_* тому, кто уже не ученик группы (м5);
--   update_group_settings: «Утреннее напоминание» — с 05:00 до 12:00, иначе invalid_morning (м4).

-- ===== Срок годности сообщения =====
-- Необязательная колонка: у старых строк и у hifz_remark / hifz_verdict — null (действует общее правило «не старше суток»).
alter table public.notifications add column if not exists expires_at timestamptz;

-- ===== Напоминания (только pg_cron) =====
-- Получатели и тексты — как в миграции 18 (AC-39, 39a, 40, 41, 45). Меняются окна (см. шапку).
create or replace function public.hifz_reminders(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_today date := (p_now at time zone 'Asia/Bishkek')::date;
  t_m timestamptz; t_m_end timestamptz;
  t_e timestamptz := (v_today + time '20:00') at time zone 'Asia/Bishkek';
  t_e_end timestamptz := (v_today + time '22:00') at time zone 'Asia/Bishkek';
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
    t_m := (v_today + r.morning_at) at time zone 'Asia/Bishkek';
    t_m_end := least(t_m + interval '3 hours', t_e);

    -- Сначала дешёвые проверки окна и «уже отправлено», чтобы не считать прочтения каждые 5 минут впустую.
    -- Утро: часть та же, что была в morning_at (v_from ≤ t_m); иначе урок уже прошёл и началась новая часть.
    v_want_m := p_now >= t_m and p_now < t_m_end and v_from <= t_m
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_morning' and n.ref = v_today::text);
    -- Вечер: часть началась не сегодня (в Вс/Чт после урока норма на новую страницу ещё не накоплена)
    v_want_e := p_now >= t_e and p_now < t_e_end and bishkek_date(v_from) < v_today
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_evening' and n.ref = v_today::text);
    v_want_l := p_now >= v_to - interval '2 hours' and p_now < v_to
      and not exists (select 1 from notifications n where n.user_id = r.user_id and n.kind = 'hifz_lesson' and n.ref = w || ':' || pt);
    continue when not (v_want_m or v_want_e or v_want_l);
    -- Без единой строки недели страница не назначена: утро и вечер не нужны, а урочное — только о фрагментах (м1)
    if not v_want_l and not exists (select 1 from week_pages x where x.gym_id = r.gym_id and x.user_id = r.user_id) then
      continue;
    end if;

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
      insert into notifications (user_id, kind, text, ref, expires_at) values (r.user_id, 'hifz_morning', v_text, v_today::text, t_m_end)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;

    if v_want_e and v_assigned and v_today_cnt < v_target then
      v_text := case when v_ky
        then '📖 Бүгүн ' || v_target || ' ичинен ' || v_today_cnt || ' окулду. ' || v_page || '-бет, сабакка чейин ' || (v_reps - v_cnt) || ' калды'
        else '📖 Сегодня прочитано ' || v_today_cnt || ' из ' || v_target || '. Стр. ' || v_page || ', осталось ' || (v_reps - v_cnt) || ' до урока' end;
      insert into notifications (user_id, kind, text, ref, expires_at) values (r.user_id, 'hifz_evening', v_text, v_today::text, t_e_end)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;

    if v_want_l and ((v_assigned and v_cnt < v_reps) or v_lesson_goals is not null) then
      v_text := case when v_ky then '⏰ Сабакка 2 саат калды.' else '⏰ До урока 2 ч.' end;
      if v_assigned and v_cnt < v_reps then
        v_text := v_text || case when v_ky then ' ' || v_page || '-бет: ' else ' Стр. ' || v_page || ': ' end || v_cnt || '/' || v_reps;
      end if;
      if v_lesson_goals is not null then v_text := v_text || e'\n' || v_lesson_goals; end if;
      insert into notifications (user_id, kind, text, ref, expires_at) values (r.user_id, 'hifz_lesson', v_text, w || ':' || pt, v_to)
      on conflict do nothing;
      get diagnostics k = row_count; v_n := v_n + k;
    end if;
  end loop;
  return v_n;
end $$;
revoke execute on function public.hifz_reminders(timestamptz) from public, anon, authenticated;

-- ===== Очередь для notify-send =====
-- Как в миграции 18, плюс: просроченные (expires_at) не отправляются (м2); сообщения hifz_* тому, кто уже не ученик
-- группы (удалён между постановкой и отправкой), помечаются not_member и не отправляются (м5, AC-45).
-- Тип результата тот же — create or replace без drop.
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
                end
    from c, profiles p
    where n.id = c.id and p.id = n.user_id
    returning n.id, p.tg_id, n.text, p.lang, n.error
  )
  select u.id, u.tg_id, u.text, u.lang from u where u.error is null
$$;
revoke execute on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;

-- ===== Настройки группы: разумное время утреннего напоминания (м4) =====
-- Тело — как в миграции 15, плюс проверка morning_at: 05:00–12:00 (ночью и после полудня «утреннее» только мешает).
create or replace function public.update_group_settings(
  p_gym uuid, p_lesson_sun time, p_lesson_thu time, p_morning_at time, p_reps int
) returns public.gyms
language plpgsql security definer set search_path = public as $$
declare
  gy gyms;
  old_w date; new_w date;
  m record;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  if p_reps is not null and (p_reps < 1 or p_reps > 200) then raise exception 'invalid_reps'; end if;
  if p_morning_at is not null and (p_morning_at < time '05:00' or p_morning_at > time '12:00') then raise exception 'invalid_morning'; end if;

  old_w := hifz_week_at(p_gym, now());
  -- Промежуточные недели материализуются до смены цели: они прошли со старой целью группы (AC-15)
  for m in select user_id from gym_members where gym_id = p_gym and role = 'student' loop
    perform ensure_week(p_gym, m.user_id, old_w);
  end loop;

  update gyms set
    lesson_sun   = coalesce(p_lesson_sun, lesson_sun),
    lesson_thu   = coalesce(p_lesson_thu, lesson_thu),
    morning_at   = coalesce(p_morning_at, morning_at),
    reps_default = coalesce(p_reps, reps_default)
  where id = p_gym
  returning * into gy;

  new_w := hifz_week_at(p_gym, now());
  update week_pages wp set reps = gy.reps_default
  where wp.gym_id = p_gym and wp.week_start in (old_w, new_w)
    and not exists (select 1 from student_settings ss where ss.gym_id = p_gym and ss.user_id = wp.user_id and ss.reps is not null);
  -- «Вовремя» = до урока своей части; урок сдвинулся — пересчитать только текущую неделю (прошлые прошли по старому времени)
  update readings r set on_time = r.read_at <= hifz_part_end(p_gym, r.week_start, r.part)
  where r.gym_id = p_gym and r.kind = 'page' and r.week_start in (old_w, new_w);
  return gy;
end $$;
