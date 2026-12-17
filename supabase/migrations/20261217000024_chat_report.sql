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
