-- Отчёт 23:59 в Telegram-группе: у каждого ученика кроме «сегодня / норма дня» — сколько прочитано за всю часть
-- от цели («Имя — 5/10 · жалпы 22/30», решение человека 2026-12-24). Тело — из 030; в ветке daily к записям
-- done / missed добавлены part_read (прочтений в текущей части, x.cnt) и part_target (цель части ученика, x.reps).
-- Старые строки журнала без этих полей рендерятся как раньше. Урочная ветка не меняется: там уже cnt/reps.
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
          v_done := v_done || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'read', x.day_cnt, 'target', v_target,
                                                 'part_read', x.cnt, 'part_target', x.reps);
        else
          v_missed := v_missed || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'tg_id', x.tg_id, 'read', x.day_cnt, 'target', v_target,
                                                   'part_read', x.cnt, 'part_target', x.reps);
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
