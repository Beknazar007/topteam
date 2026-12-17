-- Kazyk · Хифз: отчёт по чтению в Telegram-группу шакиртов (спека specs/chat-report.md, план specs/chat-report.plan.md).
-- Устаз или владелец привязывает групповой чат одноразовым кодом (startgroup-ссылка или /link@бот КОД). Каждый день
-- в 23:59 по Бишкеку (кроме дней уроков) бот пишет в чат, кто выполнил норму дня; в начале урока (Чт lesson_thu,
-- Вс lesson_sun) — кто дошёл до цели по сдаваемой части. Отправляет notify-send (claim_chat_reports → chat_report_result).
--
-- Миграция только добавляет таблицы и функции, данные прода не меняет.
-- Ручной откат:
--   select cron.unschedule('hifz-chat-reports');
--   drop function hifz_chat_reports, claim_chat_reports, chat_report_result, chat_migrate, chat_bot_status,
--     link_group_chat, chat_link_code, group_chat_status, set_chat_report, unlink_group_chat, hifz_chat_roster,
--     hifz_chat_status_json, hifz_chat_new_code;
--   drop table chat_reports, chat_link_codes, group_chats;

-- ===== Таблицы =====
-- Привязка «группа ↔ чат» — отдельная таблица, а не колонка gyms: строку gyms по RLS читают ученики,
-- а им нельзя видеть chat_id и название чата (CR-21). Одна строка на группу (CR-5), чат — ровно у одной группы (CR-4).
create table if not exists public.group_chats (
  gym_id         uuid primary key references public.gyms on delete cascade,
  chat_id        bigint not null unique,
  chat_type      text not null check (chat_type in ('group', 'supergroup')),
  title          text not null check (length(title) <= 255),
  enabled        boolean not null default true,           -- «Ежедневный отчёт» (CR-7): оба сообщения
  linked_by      uuid references public.profiles on delete set null,
  linked_at      timestamptz not null default now(),
  blocked_at     timestamptz,                             -- бот не может писать в чат (CR-17)
  blocked_reason text,
  last_error     text,
  last_report_at timestamptz                              -- «Последний отчёт» (CR-19)
);

-- Одноразовый код привязки (CR-2): 8 символов, 15 минут. Код приглашения группы для этого не годится — он есть у всех учеников.
create table if not exists public.chat_link_codes (
  code         text primary key check (code ~ '^[A-Z2-9]{8}$'),
  gym_id       uuid not null references public.gyms on delete cascade,
  created_by   uuid not null references public.profiles on delete cascade,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  used_chat_id bigint
);
create index if not exists chat_link_codes_gym_idx on public.chat_link_codes (gym_id) where used_at is null;

-- Журнал отчётов и очередь отправки. Уникальный ключ (группа, вид, ref) — не больше одного отчёта в день
-- и одного урочного сообщения на часть (CR-15): повторный запуск cron упирается в него.
--   daily:  ref = дата 'YYYY-MM-DD';  lesson: ref = '<week_start>:<A|B>' сдаваемой части.
-- payload — снимок «кто выполнил, кто нет» на момент отсечки; числа read/target — только для метрики спеки, в текст не идут.
create table if not exists public.chat_reports (
  id          bigserial primary key,
  gym_id      uuid not null references public.gyms on delete cascade,
  kind        text not null check (kind in ('daily', 'lesson')),
  ref         text not null,
  payload     jsonb not null,
  status      text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts    int not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  claimed_at  timestamptz,
  sent_at     timestamptz,
  error       text,
  message_ids bigint[],
  unique (gym_id, kind, ref)
);
create index if not exists chat_reports_pending_idx on public.chat_reports (created_at) where status = 'pending';

-- RLS без политик: напрямую через PostgREST никто (ученик не прочитает chat_id и название, CR-21), только RPC ниже.
alter table public.group_chats enable row level security;
alter table public.chat_link_codes enable row level security;
alter table public.chat_reports enable row level security;
revoke all on public.group_chats, public.chat_link_codes, public.chat_reports from anon, authenticated;
revoke all on sequence public.chat_reports_id_seq from anon, authenticated;

-- ===== Статус для карточки «Telegram-группа» =====
-- Без chat_id: устазу он не нужен. Время — миллисекунды эпохи, как в student_week (фронтенд сравнивает с Date.now()).
create or replace function public.hifz_chat_status_json(g uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'linked', gc.gym_id is not null,
    'title', gc.title,
    'enabled', coalesce(gc.enabled, false),
    'blocked', gc.blocked_at is not null,
    'last_report_at', (extract(epoch from gc.last_report_at) * 1000)::bigint,
    'pending_code', (
      select jsonb_build_object('code', c.code, 'expires_at', (extract(epoch from c.expires_at) * 1000)::bigint)
      from chat_link_codes c
      where c.gym_id = g and c.used_at is null and c.expires_at > now()
      order by c.created_at desc limit 1))
  from (select g) x
  left join group_chats gc on gc.gym_id = x.g
$$;
revoke execute on function public.hifz_chat_status_json(uuid) from public, anon, authenticated;

-- Код из 8 символов алфавита без I и O (A–Z, 2–9): 32 знака, байты gen_random_uuid() (криптостойкий) по модулю 32.
-- Байты 6 и 8 uuid v4 несут версию и вариант — их не берём, чтобы не терять случайность.
create or replace function public.hifz_chat_new_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := uuid_send(gen_random_uuid());
  idx constant int[] := array[0, 1, 2, 3, 4, 5, 9, 10];
  s text := '';
  i int;
begin
  foreach i in array idx loop
    s := s || substr(abc, get_byte(b, i) % 32 + 1, 1);
  end loop;
  return s;
end $$;
revoke execute on function public.hifz_chat_new_code() from public, anon, authenticated;

-- ===== RPC устаза и владельца (экран «Группа») =====
-- Ученик, устаз и владелец чужой группы, посторонний → forbidden (CR-21…23); аноним — грант закрыт.

-- «Привязать Telegram-группу»: новый код, прежние неиспользованные коды группы гаснут (CR-2).
create or replace function public.chat_link_code(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_exp timestamptz := now() + interval '15 minutes';
  n int := 0;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  update chat_link_codes set expires_at = now() where gym_id = p_gym and used_at is null and expires_at > now();
  loop
    n := n + 1;
    v_code := hifz_chat_new_code();
    begin
      insert into chat_link_codes (code, gym_id, created_by, expires_at) values (v_code, p_gym, auth.uid(), v_exp);
      exit;
    exception when unique_violation then
      if n >= 5 then raise; end if;  -- коллизия при 32⁸ вариантах почти невозможна; предохранитель от вечного цикла
    end;
  end loop;
  return jsonb_build_object('code', v_code, 'expires_at', (extract(epoch from v_exp) * 1000)::bigint,
                            'command', '/link@TopTeam07Bot ' || v_code);
end $$;

create or replace function public.group_chat_status(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  return hifz_chat_status_json(p_gym);
end $$;

-- «Ежедневный отчёт» вкл/выкл (CR-7): привязка сохраняется.
create or replace function public.set_chat_report(p_gym uuid, p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  update group_chats set enabled = coalesce(p_enabled, enabled) where gym_id = p_gym;
  if not found then raise exception 'not_linked'; end if;
  return hifz_chat_status_json(p_gym);
end $$;

-- «Отвязать» (CR-6): строки привязки нет; ещё не отправленные отчёты группы не уйдут; неиспользованный код гаснет.
create or replace function public.unlink_group_chat(p_gym uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_gym is null or not is_group_staff(p_gym) then raise exception 'forbidden'; end if;
  delete from group_chats where gym_id = p_gym;
  update chat_reports set status = 'skipped', error = 'unlinked' where gym_id = p_gym and status in ('pending', 'sending');
  update chat_link_codes set expires_at = now() where gym_id = p_gym and used_at is null and expires_at > now();
  return hifz_chat_status_json(p_gym);
end $$;

revoke execute on function public.chat_link_code(uuid) from public, anon;
revoke execute on function public.group_chat_status(uuid) from public, anon;
revoke execute on function public.set_chat_report(uuid, boolean) from public, anon;
revoke execute on function public.unlink_group_chat(uuid) from public, anon;
grant execute on function public.chat_link_code(uuid) to authenticated;
grant execute on function public.group_chat_status(uuid) to authenticated;
grant execute on function public.set_chat_report(uuid, boolean) to authenticated;
grant execute on function public.unlink_group_chat(uuid) to authenticated;

-- ===== Привязка из webhook (только service_role) =====
-- Отправителя проверяем по tg_id из update Telegram (webhook защищён секретом). Подтверждает любой текущий устаз
-- или владелец группы кода (CR-3), совпадение с выдавшим код не нужно. Ошибки — кодом в ответе, а не raise:
-- webhook выбирает по нему текст ответа в чат (CR-4). Порядок проверок: not_group → bad_code → not_staff → chat_taken.
create or replace function public.link_group_chat(p_code text, p_tg_id bigint, p_chat_id bigint, p_chat_type text, p_title text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c chat_link_codes;
  v_user uuid;
  v_name text;
begin
  if p_chat_type is null or p_chat_type not in ('group', 'supergroup') or p_chat_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_group');
  end if;
  select * into c from chat_link_codes
  where code = upper(btrim(coalesce(p_code, ''))) and used_at is null and expires_at > now()
  for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'bad_code'); end if;
  select p.id into v_user
  from profiles p join gym_members m on m.user_id = p.id
  where p.tg_id = p_tg_id and m.gym_id = c.gym_id and m.role in ('ustaz', 'owner');
  if v_user is null then return jsonb_build_object('ok', false, 'error', 'not_staff'); end if;
  if exists (select 1 from group_chats where chat_id = p_chat_id and gym_id <> c.gym_id) then
    return jsonb_build_object('ok', false, 'error', 'chat_taken');
  end if;

  insert into group_chats (gym_id, chat_id, chat_type, title, enabled, linked_by, linked_at)
  values (c.gym_id, p_chat_id, p_chat_type, left(coalesce(p_title, ''), 255), true, v_user, now())
  on conflict (gym_id) do update set
    chat_id = excluded.chat_id, chat_type = excluded.chat_type, title = excluded.title, enabled = true,
    linked_by = excluded.linked_by, linked_at = excluded.linked_at,
    blocked_at = null, blocked_reason = null, last_error = null,
    -- Другой чат — «Отчётов ещё не было» (CR-19); тот же чат заново — прежняя дата
    last_report_at = case when group_chats.chat_id = excluded.chat_id then group_chats.last_report_at end;
  update chat_link_codes set used_at = now(), used_chat_id = p_chat_id where code = c.code;
  select name into v_name from gyms where id = c.gym_id;
  return jsonb_build_object('ok', true, 'gym_name', v_name);
end $$;
revoke execute on function public.link_group_chat(text, bigint, bigint, text, text) from public, anon, authenticated;
grant execute on function public.link_group_chat(text, bigint, bigint, text, text) to service_role;

-- ===== Ростер отчёта (внутренняя) =====
-- Ученики отчёта: текущие участники с ролью student (удалённые — нет, CR-26), без фильтра notify (решение 5, CR-25),
-- у кого на неделю w есть страница — группы или своя (ensure_week даёт page_a). Устаз и владелец не входят.
-- Прочтения — снимок на t_cut: страница этой части, не отменённые к t_cut, с read_at и created_at ≤ t_cut
-- (офлайн-нажатия, пришедшие позже, отчёт не меняют, CR-12). Повторения фрагментов (kind = 'goal') не считаются.
-- p_day — день отчёта 23:59 (before_cnt — до него, day_cnt — в него); для урочного null.
create or replace function public.hifz_chat_roster(g uuid, w date, pt text, t_cut timestamptz, p_day date)
returns table (user_id uuid, name text, tg_id bigint, reps int, cnt int, before_cnt int, day_cnt int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  m record;
  wp week_pages;
begin
  for m in
    select gm.user_id uid, p.display_name dn, p.tg_id tg
    from gym_members gm join profiles p on p.id = gm.user_id
    where gm.gym_id = g and gm.role = 'student'
    order by p.display_name
  loop
    wp := ensure_week(g, m.uid, w);
    continue when wp.page_a is null;
    user_id := m.uid; name := m.dn; tg_id := m.tg;
    select coalesce(wp.reps, ss.reps, gy.reps_default) into reps
    from gyms gy left join student_settings ss on ss.gym_id = gy.id and ss.user_id = m.uid where gy.id = g;
    select count(*)::int,
           count(*) filter (where bishkek_date(r.read_at) < p_day)::int,
           count(*) filter (where bishkek_date(r.read_at) = p_day)::int
    into cnt, before_cnt, day_cnt
    from readings r
    where r.user_id = m.uid and r.gym_id = g and r.kind = 'page' and r.week_start = w and r.part = pt
      and (r.undone_at is null or r.undone_at > t_cut) and r.read_at <= t_cut and r.created_at <= t_cut;
    return next;
  end loop;
end $$;
revoke execute on function public.hifz_chat_roster(uuid, date, text, timestamptz, date) from public, anon, authenticated;

-- ===== Отчёты по расписанию (только pg_cron, раз в минуту) =====
-- Для каждой привязанной группы с включённым отчётом:
--   daily  — отсечка D 23:59 по Бишкеку; создаётся с 23:59 до 00:30 (страховка, если cron пропустил минуту; позже
--            день пропускается, CR-12). В Вс и Чт (дни уроков) отчёта нет — было урочное (решение 2).
--            Норма — hifz_pace_target на 23:59 по части, идущей в 23:59 (CR-8); выполнил — прочитал за день ≥ норма.
--   lesson — в начале урока (поправка человека): сдаваемая часть — та, что закончилась последней; окно 10 минут
--            от начала урока, срок годности 30 минут (CR-14). Дошёл — прочтений части к началу урока ≥ цель ученика.
-- Нет ни одного ученика отчёта — строка skipped / no_students: день виден метрике и ростер не считается каждую минуту.
-- Сначала дешёвые проверки окна и «уже в журнале», ростер — только когда нужен (1–2 раза в день на группу).
-- Возвращает число новых строк pending.
create or replace function public.hifz_chat_reports(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  r record; x record;
  v_local timestamp := p_now at time zone 'Asia/Bishkek';
  v_day date; t_cut timestamptz;
  w date; pt text; v_from timestamptz; v_to timestamptz;
  lw date; lp text; v_end timestamptz; v_ref text;
  v_target int; v_done jsonb; v_missed jsonb; v_total int;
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
      v_done := '[]'; v_missed := '[]'; v_total := 0;
      for x in select * from hifz_chat_roster(r.gym_id, w, pt, t_cut, v_day) loop
        v_total := v_total + 1;
        v_target := hifz_pace_target(x.reps, x.cnt, x.before_cnt, t_cut, v_from, v_to);
        if x.day_cnt >= v_target then
          v_done := v_done || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'read', x.day_cnt, 'target', v_target);
        else
          v_missed := v_missed || jsonb_build_object('user_id', x.user_id, 'name', x.name, 'tg_id', x.tg_id, 'read', x.day_cnt, 'target', v_target);
        end if;
      end loop;
      insert into chat_reports (gym_id, kind, ref, payload, status, error, expires_at)
      values (r.gym_id, 'daily', to_char(v_day, 'YYYY-MM-DD'),
              jsonb_build_object('kind', 'daily', 'date', to_char(v_day, 'YYYY-MM-DD'), 'dow', extract(dow from v_day)::int,
                                 'total', v_total, 'done', v_done, 'missed', v_missed),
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

-- ===== pg_cron: раз в минуту =====
-- В PGlite (тесты) расширения нет — блок пропускается. cron.* — через execute, чтобы не требовать схемы cron при разборе.
-- Без привязанных чатов задание — один пустой select.
do $do$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron не установлен — задание hifz-chat-reports не создаётся';
    return;
  end if;
  execute $s$select cron.schedule('hifz-chat-reports', '* * * * *', 'select public.hifz_chat_reports()')$s$;
end
$do$;

-- ===== Отправка: notify-send (service_role) =====
-- Забрать отчёты к отправке. chat_id — текущий из group_chats (после миграции чата — новый, CR-18).
-- Не отправляются и помечаются skipped: группа отвязана (unlinked, CR-6), отчёт выключен (disabled, CR-7),
-- срок вышел (expired: после 00:30 / через 30 мин после начала урока, CR-12, CR-14).
-- Взятая строка — sending: повторный claim её не вернёт, дубля в чате нет (CR-15). Зависшая sending после срока — failed.
create or replace function public.claim_chat_reports(p_limit int default 5)
returns table (id bigint, chat_id bigint, kind text, payload jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  update chat_reports c set status = 'skipped',
    error = case when gc.gym_id is null then 'unlinked' when not gc.enabled then 'disabled' else 'expired' end
  from chat_reports c2 left join group_chats gc on gc.gym_id = c2.gym_id
  where c.id = c2.id and c.status = 'pending'
    and (gc.gym_id is null or not gc.enabled or c.expires_at <= now());
  update chat_reports set status = 'failed', error = coalesce(error, 'stuck')
  where status = 'sending' and expires_at <= now();

  return query
  with picked as (
    select c.id from chat_reports c
    where c.status = 'pending'
    order by c.created_at, c.id
    limit greatest(coalesce(p_limit, 5), 0)
    for update skip locked
  ), u as (
    update chat_reports c set status = 'sending', claimed_at = now(), attempts = c.attempts + 1
    from picked where c.id = picked.id
    returning c.id, c.gym_id, c.kind, c.payload
  )
  select u.id, gc.chat_id, u.kind, u.payload from u join group_chats gc on gc.gym_id = u.gym_id;
end $$;
revoke execute on function public.claim_chat_reports(int) from public, anon, authenticated;
grant execute on function public.claim_chat_reports(int) to service_role;

-- Итог отправки:
--   ok         → sent; «Последний отчёт» (CR-19); предупреждение о доступе снимается (CR-17);
--   p_blocked  → failed; на карточке предупреждение «Бот не может писать…» (CR-17);
--   p_retry    → снова pending, если попыток < 3 и срок не вышел (сеть, 5xx, 429 до первой доставленной части);
--   иначе      → failed (ошибка — в last_error группы).
create or replace function public.chat_report_result(p_id bigint, p_ok boolean, p_message_ids bigint[], p_error text,
                                                     p_blocked boolean, p_retry boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  c chat_reports;
  v_err text := left(p_error, 300);
begin
  select * into c from chat_reports where id = p_id and status = 'sending' for update;
  if not found then return; end if;
  if coalesce(p_ok, false) then
    update chat_reports set status = 'sent', sent_at = now(), message_ids = p_message_ids, error = null where id = p_id;
    update group_chats set last_report_at = now(), blocked_at = null, blocked_reason = null, last_error = null where gym_id = c.gym_id;
  elsif coalesce(p_blocked, false) then
    update chat_reports set status = 'failed', message_ids = p_message_ids, error = coalesce(v_err, 'blocked') where id = p_id;
    update group_chats set blocked_at = coalesce(blocked_at, now()), blocked_reason = coalesce(v_err, 'blocked'), last_error = v_err
    where gym_id = c.gym_id;
  elsif coalesce(p_retry, false) and c.attempts < 3 and c.expires_at > now() then
    update chat_reports set status = 'pending', error = v_err where id = p_id;
  else
    update chat_reports set status = 'failed', message_ids = p_message_ids, error = coalesce(v_err, 'error') where id = p_id;
    update group_chats set last_error = v_err where gym_id = c.gym_id;
  end if;
end $$;
revoke execute on function public.chat_report_result(bigint, boolean, bigint[], text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.chat_report_result(bigint, boolean, bigint[], text, boolean, boolean) to service_role;

-- Группа стала супергруппой и сменила id (migrate_to_chat_id): привязка переходит на новый id без устаза (CR-18).
-- Новый id уже привязан к другой группе — ничего не делаем (чат ровно у одной группы).
create or replace function public.chat_migrate(p_old bigint, p_new bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_old is null or p_new is null or p_old = p_new then return; end if;
  if exists (select 1 from group_chats where chat_id = p_new) then return; end if;
  update group_chats set chat_id = p_new, chat_type = 'supergroup' where chat_id = p_old;
end $$;
revoke execute on function public.chat_migrate(bigint, bigint) from public, anon, authenticated;
grant execute on function public.chat_migrate(bigint, bigint) to service_role;

-- Событие my_chat_member: бота удалили / исключили / запретили писать → предупреждение на карточке (CR-17).
-- Снимается оно только успешной отправкой или новой привязкой (CR-17), не возвратом бота в чат.
-- Название чата обновляется. Непривязанный чат — ничего.
create or replace function public.chat_bot_status(p_chat_id bigint, p_status text, p_can_send boolean, p_title text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status in ('left', 'kicked') or (p_status = 'restricted' and not coalesce(p_can_send, true)) then
    update group_chats set blocked_at = coalesce(blocked_at, now()), blocked_reason = p_status where chat_id = p_chat_id;
  end if;
  if nullif(btrim(coalesce(p_title, '')), '') is not null then
    update group_chats set title = left(p_title, 255) where chat_id = p_chat_id;
  end if;
end $$;
revoke execute on function public.chat_bot_status(bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function public.chat_bot_status(bigint, text, boolean, text) to service_role;
