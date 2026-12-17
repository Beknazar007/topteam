# План: Отчёт по чтению в Telegram-группу шакиртов
Спека: specs/chat-report.md · Ветка: feature/chat-report

> **Поправка человека (2026-12-17, сильнее спеки, в том числе решения 3 и CR-14).** Сообщение в день урока
> («кто дошёл до цели, кто нет») уходит **в момент начала урока**, а не за 2 часа: Чт — в `lesson_thu` (21:00),
> Вс — в `lesson_sun` (18:00), по настройкам группы. Считается **сдаваемая часть** на момент начала урока.
> В остальные дни — отчёт 23:59 о норме дня. В дни уроков отчёт 23:59 не отправляется (решение 2).
> Ниже везде «урочное сообщение» = это сообщение. Затронуты тексты спеки: CR-1 (текст карточки), П1, Т3/Т4, CR-14 —
> новые формулировки даны в разделе «Тексты» плана. Человек сказал «в воскресенье в 6:00» — план понимает это как
> 18:00 (время урока, `lesson_sun`); см. вопрос 1.

## Решение
Привязка «группа ↔ чат» хранится в отдельной таблице `group_chats`. Её не делаем колонкой `gyms`, потому что строку
`gyms` по RLS читают ученики, а им нельзя видеть чат (CR-21). Код привязки одноразовый: таблица `chat_link_codes`,
8 символов, 15 минут. Webhook проверяет его через service-role RPC `link_group_chat`, вся логика прав в SQL, поэтому
её покрывают тесты PGlite.
Отчёты по расписанию собирает SQL-функция `hifz_chat_reports(p_now)`, её раз в минуту вызывает pg_cron. Функция
сохраняет снимок (кто выполнил, кто нет) в журнал `chat_reports`. Уникальный ключ `(gym, kind, ref)` защищает от
дублей (CR-15).
Отправляет записи журнала уже существующая `notify-send` (cron раз в минуту, секрет уже в Vault): она берёт их через
`claim_chat_reports`, превращает снимок в HTML-текст чистым TS-модулем (экранирование, упоминания, разбиение до 3
сообщений), отправляет `sendMessage` с `parse_mode: HTML` и сообщает итог в `chat_report_result`. Там же
обрабатываются 403, исключение бота и `migrate_to_chat_id`.
Отброшенные варианты:
- очередь `notifications`: у неё `user_id not null`, кнопка web_app не работает в группах, а правила срока годности
  другие;
- отдельная Edge Function и второй pg_net-cron: лишний секрет и лишнее задание;
- сборка текста в SQL: экранирование и разбиение на части проще и надёжнее проверить в vitest.

## Модель данных и миграции
Одна миграция: `supabase/migrations/20261217000024_chat_report.sql`. Таблицы только новые, существующие данные прода не
трогаются.

**`group_chats`** — одна строка на группу (CR-5):
- `gym_id uuid pk references gyms on delete cascade`
- `chat_id bigint not null unique`, чат ровно у одной группы (CR-4 «чат привязан к другой группе»)
- `chat_type text not null check (chat_type in ('group','supergroup'))`
- `title text not null check (length(title) <= 255)`
- `enabled boolean not null default true` (CR-7)
- `linked_by uuid references profiles on delete set null`, `linked_at timestamptz not null default now()`
- `blocked_at timestamptz`, `blocked_reason text`, `last_error text` (CR-17)
- `last_report_at timestamptz` (CR-19)

**`chat_link_codes`**:
- `code text pk check (code ~ '^[A-Z2-9]{8}$')`
- `gym_id uuid not null references gyms on delete cascade`, `created_by uuid not null references profiles on delete cascade`
- `created_at timestamptz default now()`, `expires_at timestamptz not null`, `used_at timestamptz`, `used_chat_id bigint`
- индекс `(gym_id) where used_at is null`

**`chat_reports`** — журнал и очередь отправки:
- `id bigserial pk`, `gym_id uuid not null references gyms on delete cascade`
- `kind text check (kind in ('daily','lesson'))`
- `ref text not null`: для daily — дата `YYYY-MM-DD`, для lesson — `<week_start>:<A|B>` сдаваемой части
- `payload jsonb not null` — снимок, см. ниже
- `status text not null default 'pending' check (status in ('pending','sending','sent','failed','skipped'))`
- `attempts int default 0`, `created_at`, `expires_at timestamptz not null`, `claimed_at`, `sent_at`, `error text`, `message_ids bigint[]`
- **`unique (gym_id, kind, ref)`** — CR-15, повторный cron даёт `on conflict do nothing`
- индекс `(created_at) where status = 'pending'`

Формат `payload`:
```json
{"kind":"daily","date":"2026-03-03","dow":2,"total":7,
 "done":[{"user_id":"…","name":"Адилет","read":6,"target":6}],
 "missed":[{"user_id":"…","name":"Азамат","tg_id":123,"read":2,"target":6}]}
{"kind":"lesson","week":"2026-03-01","part":"A","dow":4,"time":"21:00","reps":30,"total":7,"done":[…],"missed":[…]}
```
Числа `read` и `target` хранятся только для метрики спеки (доля ученико-дней с нормой). В текст они **не выводятся**
(решение 1). Устаз видит в приложении только статус, payload ему не отдаётся.

**RLS.** На все три таблицы: `enable row level security`, политик нет, `revoke all … from anon, authenticated`. Доступ
есть только у security-definer RPC и у service_role. Так ученик не прочитает chat_id или название даже напрямую через
PostgREST (CR-21).

**pg_cron.** Задание `hifz-chat-reports`, расписание `'* * * * *'`, команда `select public.hifz_chat_reports()`. Блок
`do` с проверкой `pg_extension`, как в миграции 18: в PGlite расписание пропускается.

**Ручной откат.**
```sql
select cron.unschedule('hifz-chat-reports');
drop function hifz_chat_reports, claim_chat_reports, chat_report_result, chat_migrate, chat_bot_status,
  link_group_chat, chat_link_code, group_chat_status, set_chat_report, unlink_group_chat, hifz_chat_roster;
drop table chat_reports, chat_link_codes, group_chats;
```
Другие таблицы откат не затрагивает. Перед откатом вернуть `allowed_updates: ['message']`, то есть задеплоить старый
webhook и вызвать `?setup=1`.

## Логика расписания: `hifz_chat_reports(p_now timestamptz default now()) returns int`
Функцию вызывает только cron. Цикл идёт по `group_chats gc join gyms` при `gc.enabled`. Сначала дешёвые проверки окна
и «уже есть в журнале», только потом расчёт ростера.

**Отчёт 23:59 (daily)**, CR-8…CR-12:
- `D` — дата отчёта. Если по Бишкеку время ≥ 23:59, это сегодня; если время < 00:30, это вчера (страховка, если cron
  пропустил минуту). Отсечка `t_cut = (D + '23:59') at time zone 'Asia/Bishkek'`.
- Окно генерации: `p_now ∈ [t_cut, t_cut + 31 мин)`. Позже 00:30 отчёт за прошедший день не создаётся (CR-12).
- **Если `extract(dow from D) in (0, 4)`, ничего не делать** (решение 2: в Вс и Чт отчёта 23:59 нет).
- `w := hifz_week_at(g, t_cut)`, `pt := hifz_current_part(g, t_cut)`, затем `v_from` и `v_to`.
- Ростер (общая внутренняя функция `hifz_chat_roster`):
  - текущие `gym_members.role = 'student'`, **без** фильтра `notify` (решение 5, CR-25);
  - `wp := ensure_week(g, u, w)`, ученик входит в ростер, только если `wp.page_a is not null`;
  - `reps := coalesce(wp.reps, ss.reps, gy.reps_default)`.
- Прочтения: `kind = 'page'`, та же неделя и часть, `undone_at is null`, `read_at <= t_cut` **и `created_at <= t_cut`**.
  Офлайн-прочтения, которые пришли позже, в отчёт не попадают (CR-12). Прочтения фрагментов (`kind = 'goal'`) не
  считаются.
- `target := hifz_pace_target(reps, cnt, before, t_cut, v_from, v_to)`. Ученик выполнил норму, если `today_cnt >= target`;
  при `target = 0` это тоже выполнено (CR-8).
- Ростер пустой → вставить строку со `status = 'skipped'`, `error = 'no_students'`. Так функция не пересчитывает ростер
  каждую минуту, а метрика видит этот день (CR-12).
- Иначе вставить `pending` с `expires_at = t_cut + 31 мин` и `on conflict do nothing`.

**Урочное сообщение (lesson)** — поправка человека, заменяет CR-14:
- Сдаваемая часть — та, что закончилась последней: если `hifz_current_part(g, p_now) = 'B'`, это (`w_cur`, A), иначе
  (`w_cur − 7`, B). Её конец — `v_end = hifz_part_end(...)`, это и есть начало урока (`lesson_thu` или `lesson_sun`).
- Окно генерации: `p_now ∈ [v_end, v_end + 10 мин)`. Ключ `ref = week:part`. `expires_at = v_end + 30 мин`. Если отправить
  не удалось, сообщение не досылается.
- Ростер и `reps` те же, но берутся по неделе сдаваемой части. Прочтения части считаются при `read_at <= v_end`.
  Ученик дошёл до цели, если `cnt >= reps` (личная цель AC-15 учитывается).
- Payload: `dow`, `time` (время урока HH:MM), `reps` группы (`gyms.reps_default`) для строки «Бул бөлүктүн максаты — N жолу».

Возвращает число новых строк `pending`.

## RPC и доступ
| Функция / таблица | Кто может | Вход | Выход | Ошибки |
|---|---|---|---|---|
| `chat_link_code` | устаз и владелец этой группы (`is_group_staff`). Ученик, чужие, посторонний → forbidden; anon → грант закрыт (`permission denied`) | `p_gym uuid` | `{code, expires_at, command:"/link@<bot> CODE"}`. Прежние неиспользованные коды группы гасятся (`expires_at = now()`), CR-2 | `not_authenticated`, `forbidden` |
| `group_chat_status` | устаз и владелец | `p_gym` | `{linked, title, enabled, blocked, last_report_at, pending_code:{code,expires_at}\|null}`. **Без chat_id** | `not_authenticated`, `forbidden` |
| `set_chat_report` | устаз и владелец | `p_gym, p_enabled boolean` | статус, как выше | `forbidden`, `not_linked` |
| `unlink_group_chat` | устаз и владелец | `p_gym` | статус (`linked = false`). Строка `group_chats` удаляется, `pending` и `sending` группы → `skipped / 'unlinked'` (CR-6) | `forbidden` |
| `link_group_chat` | **только service_role** (webhook). У authenticated и anon прав нет | `p_code, p_tg_id, p_chat_id, p_chat_type, p_title` | `{ok:true, gym_name}` или `{ok:false, error}` | возвращает код ошибки, а не raise, чтобы webhook выбрал текст: `not_group`, `bad_code` (нет, погашен или просрочен), `not_staff` (по `p_tg_id` нет профиля или он не ustaz/owner **группы кода**: ученик, устаз чужой группы, посторонний, незарегистрированный), `chat_taken` (chat_id у другой группы) |
| `hifz_chat_reports` | только pg_cron (у public, anon, authenticated прав нет) | `p_now` | int | — |
| `claim_chat_reports` | service_role | `p_limit` | `id, chat_id` (**текущий** из `group_chats`), `kind, payload` | строки без привязки, выключенные или просроченные → `skipped` с error `unlinked` / `disabled` / `expired` |
| `chat_report_result` | service_role | `p_id, p_ok, p_message_ids bigint[], p_error text, p_blocked boolean, p_retry boolean` | void | ok → `sent`, `group_chats.last_report_at = now()`, `blocked_at = null`. `p_blocked` → `failed` и `blocked_at`, `blocked_reason`. `p_retry` и `attempts < 3` → снова `pending`, если не просрочено |
| `chat_migrate` | service_role | `p_old bigint, p_new bigint` | void | `chat_id = p_new`, `chat_type = 'supergroup'`. Если `p_new` уже занят другой группой — ничего не делать (CR-18) |
| `chat_bot_status` | service_role | `p_chat_id, p_status text, p_can_send boolean, p_title text` | void | `left` / `kicked` / (`restricted` и `not p_can_send`) → `blocked_at`. Название обновляется. Для непривязанного чата — no-op (CR-17) |
| `group_chats`, `chat_link_codes`, `chat_reports` | RLS без политик, revoke от anon и authenticated: никто напрямую, только RPC | | | |

Как работает `link_group_chat`:
- Проверки по порядку: `not_group` → код (`select … for update`, `used_at is null and expires_at > now()`) →
  `not_staff` → `chat_taken`.
- Привязку подтверждает **любой** текущий устаз или владелец группы кода. `created_by` хранится для аудита.
  Совпадение с выдавшим код не требуется, CR-3 говорит «устаз или владелец G».
- Затем `insert … on conflict (gym_id) do update`: новый chat_id и title, `enabled = true`, `blocked_* = null`; код
  гасится (CR-3, CR-5).
- Повторная привязка того же чата к той же группе тоже `ok`.

Код генерируется из `gen_random_uuid()` (криптостойкий, есть в PG13+ и в PGlite): байты по модулю 32, алфавит
`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (A–Z и 2–9 без I, O). При коллизии код генерируется снова.

Всем функциям: `security definer`, `set search_path = public`, `revoke … from public, anon`, нужный grant.

## Telegram: webhook и отправка
**tg-webhook.** Логику переносим в чистый модуль `_shared/webhook-core.ts` с зависимостями `{rpc, send, db-lite}`,
чтобы vitest проверял его без Deno.
- `setup=1`: `allowed_updates: ['message', 'my_chat_member']`.
- `my_chat_member`: `chat_bot_status(chat.id, new_chat_member.status, new_chat_member.can_send_messages ?? true, chat.title)`.
- Сообщение в группе или супергруппе:
  - есть `migrate_to_chat_id` → `chat_migrate(chat.id, migrate_to_chat_id)`;
  - есть `migrate_from_chat_id` → `chat_migrate(migrate_from_chat_id, chat.id)`;
  - текст — команда привязки (`parseLinkCommand`: `/start@<bot> link_CODE`, `/start link_CODE`, `/link@<bot> CODE`,
    `/link CODE`; код без учёта регистра; суффикс чужого бота → null) → `link_group_chat`;
  - ответ в чат `reply_to_message_id`, простым текстом без parse_mode: П1 или текст ошибки CR-4 на кыргызском;
  - **любое другое сообщение** → `200 ok`, без запроса в БД и без записи текста (CR-24).
- Личный чат: `/link …` или `/start link_…` → «Бул буйрукту шакирттердин тобуна жөнөтүңүз.» Перехватывается **до**
  обычного `/start`. Остальные личные сценарии (login, join, stop, notify) не меняются.
- Имя бота берётся из `TELEGRAM_BOT_USERNAME`, по умолчанию `TopTeam07Bot`, сравнение без учёта регистра.

**notify-send.** После текущего цикла по уведомлениям вызывается `sendChatReports(deps)` из `_shared/chat-sender.ts`
(чистый модуль):
- `claim_chat_reports(5)` → `renderChatReport(payload)` даёт 1–3 HTML-части.
- Части отправляются по очереди: `sendMessage {chat_id, text, parse_mode:'HTML', disable_web_page_preview:true}`. Без
  `reply_markup`: кнопки web_app в группах не работают. Между частями пауза 1 с.
- Ответ `400` с `parameters.migrate_to_chat_id` → `chat_migrate`, затем повтор на новый id один раз (CR-18).
- `429` → ждать `retry_after`, если это ≤ 5 с, и повторить один раз.
- Признак `blocked` (CR-17): `403` или `400` с текстом
  `/chat not found|not enough rights|have no rights|CHAT_WRITE_FORBIDDEN|kicked|deactivated|not a member/i`.
- Сеть, 5xx или 429 до первой доставленной части → `p_retry = true`, повторной отправки не будет. После хотя бы одной
  доставленной части повтора нет, поэтому дублей нет (CR-15).

**Тексты** (`_shared/chat-report-texts.ts`, кыргызский, без зависимостей):
- `escapeHtml` заменяет `& < >`.
- Упоминание: `<a href="tg://user?id=${tg_id}">${escapeHtml(name)}</a>`, только для невыполнивших (решение 4).
  `@username` не используем: ссылка по id даёт уведомление и не зависит от смены ника.
- Сортировка: `Intl.Collator('ky')`.
- Дни недели: жекшемби, дүйшөмбү, шейшемби, шаршемби, бейшемби, жума, ишемби.
- Т1 и Т2 — как в спеке. Блок «аткаргандар» не выводится, если таких нет.
- П1 и Т3/Т4 по поправке человека (developer дошлифовывает в стиле `T.ky`; **формулировки должен посмотреть человек**,
  вопрос 2):
  - П1, третья строка: «Ар күнү саат 23:59да ким бүгүнкү окуу нормасын аткарганын жазып турам, ал эми сабак күнү —
    сабак башталганда ким максатка жеткенин.»
  - Т3: «🕘 Сабак убактысы · бейшемби, 21:00 / Бул бөлүктүн максаты — 30 жолу. / ✅ Максатка жеткендер (N): … Машаллах,
    баракелде! / ⏳ Максатка жете албагандар (M): [[…]] / Кийинки бөлүккө Куранга көбүрөөк убакыт бөлүп окуйлу —
    ошондо максатка жетебиз, ин шаа Аллах!»
  - Т4: «🕘 Сабак убактысы / 🌟 Машаллах! Баары максатка жетти (N/N). Баракелде!»
- Разбиение (CR-20):
  - части собираются по целым строкам и именам, каждая ≤ 4096 символов **исходного HTML** (строже лимита Telegram);
  - если частей больше 3, сначала список «аткаргандар» сворачивается до числа, затем имена в упоминаниях обрезаются до
    32 символов;
  - упоминания не теряются никогда. Этого хватает примерно на 58 упоминаний.
- Слов «жаттоо», «заучивание», «сүрө», «аят» нет (CR-16).

## Изменения по файлам
| Файл | Что сделать |
|---|---|
| `supabase/migrations/20261217000024_chat_report.sql` | 3 таблицы, RLS и revoke, индексы. Функции `hifz_chat_roster`, `hifz_chat_reports`, `claim_chat_reports`, `chat_report_result`, `chat_migrate`, `chat_bot_status`, `link_group_chat`, `chat_link_code`, `group_chat_status`, `set_chat_report`, `unlink_group_chat`; гранты; cron `hifz-chat-reports` |
| `supabase/tests/db.test.mjs` | секция `// ===== Этап 8 (chat-report) =====` на отдельной `freshDb`, неделя Вс 2026-03-01, см. «Тесты» |
| `supabase/functions/_shared/chat-report-texts.ts` | новый чистый модуль: `escapeHtml`, `mention`, `renderChatReport(payload) → string[]`, `linkReplies` (П1 и ответы CR-4), дни недели |
| `supabase/functions/_shared/bot-texts.ts` | `parseLinkCommand(text, botUsername)`. Остальное не трогать |
| `supabase/functions/_shared/webhook-core.ts` | новый: `handleUpdate(update, deps)` — текущие личные сценарии плюс группы, my_chat_member, migrate |
| `supabase/functions/_shared/chat-sender.ts` | новый: `sendChatReports(deps)` — claim → render → send → result, migrate, 403, 429, retry |
| `supabase/functions/tg-webhook/index.ts` | тонкий адаптер к `handleUpdate`; `allowed_updates: ['message','my_chat_member']` |
| `supabase/functions/notify-send/index.ts` | после уведомлений вызвать `sendChatReports`; в ответ добавить `{chat_sent, chat_failed}` |
| `apps/web/src/lib/api/group-chat.ts` | `useGroupChat(gymId)`: refetch каждые 5 с, пока есть `pending_code` и нет `linked`, иначе выключен; refetchOnWindowFocus — при возврате из Telegram. `useChatLinkCode`, `useSetChatReport`, `useUnlinkChat` |
| `apps/web/src/lib/group-chat.ts` | чистые функции: `startGroupUrl(code)` → `https://t.me/<bot>?startgroup=link_<CODE>`, `linkCommand(code)`, `chatCardState(status, now)` (`unlinked` / `code` / `linked` / `blocked`), `fmtHm` и `fmtDayTime` по Бишкеку (хелперы `lib/hifz-week.ts`, не `toISOString`) |
| `apps/web/src/lib/telegram.ts` | `openTelegramLink?(url)` в `WebApp`; хелпер `openTgLink(url)`: внутри Mini App через `openTelegramLink`, иначе `window.open` или `location` |
| `apps/web/src/features/group/ChatCard.tsx` | карточка «Telegram-группа»: CR-1 (текст «…в 23:59…, а в день урока — в начале урока, кто дошёл до цели»), CR-2 (команда, «Скопировать», «Код действует до ЧЧ:ММ»), CR-3 и CR-19 (название, «Последний отчёт: dd.mm в ЧЧ:ММ» / «Отчётов ещё не было»), CR-7 (`Switch` «Ежедневный отчёт»), CR-6 (`Sheet` с подтверждением), CR-17 (предупреждение `text-err`). Кнопки min-h-12, классы темы, 390px |
| `apps/web/src/features/group/GroupPage.tsx` | `<ChatCard group=…/>` после `InviteCard`. Экран и так только для staff, маршрут не меняется |
| `apps/web/src/lib/i18n/ru.ts`, `ky.ts` | ключи `group.chat.*` (одинаковый набор, проверяет i18n.test) |
| `apps/web/src/lib/*.test.ts` | см. vitest |
| `e2e/tests/chat-report/{ustaz,owner,student,outsider}.spec.ts` | пишет qa (план ниже) |
| App.tsx, SideNav | без изменений |
| `docs/04-architecture.md` | раздел 0: таблицы, cron `hifz-chat-reports`, путь отправки в группу |

## Тесты
**db.test.mjs, Этап 8.** Роли: own, ust, s1…s6, off (`notify = false`), gone (удалён), nop (без страницы — личная пустая
неделя, страница группы есть; сценарий «нет страницы» проверяется на отдельной группе), own2, ust2 и z (группа 2),
out (посторонний).

Безопасность:
- все функции фичи `security definer` с `search_path = public`;
- RLS включён на трёх таблицах.

Права:
- `chat_link_code`, `group_chat_status`, `set_chat_report`, `unlink_group_chat`:
  - own и ust — успех;
  - s1 → forbidden (CR-21), ust2 и own2 → forbidden на группу 1 (CR-22), out → forbidden (CR-23);
  - anon → `permission denied` (как во всём хифзе, решение по вопросу 2 hifz);
  - authenticated без sub → `not_authenticated`;
  - ответ статуса не содержит `chat_id`.
- Таблицы `group_chats`, `chat_link_codes`, `chat_reports`: select, insert и update от s1, ust, out и anon → denied.
- `link_group_chat`, `hifz_chat_reports`, `claim_chat_reports`, `chat_report_result`, `chat_migrate`, `chat_bot_status`
  → denied для authenticated и anon.

Код (CR-2):
- формат `^[A-Z2-9]{8}$`;
- `expires_at − now() ≈ 15 мин`;
- новый код гасит старый.

Привязка (CR-3…CR-5):
- ust привязывает: `ok`, код погашен, второй раз → `bad_code`;
- own привязывает новым кодом;
- просроченный код → `bad_code`;
- s1, ust2, out и неизвестный tg_id → `not_staff`, `group_chats` не изменилась;
- `private` → `not_group`;
- чат группы 2 привязывается кодом группы 1 → `chat_taken`;
- привязка другого чата заменяет прежний (одна строка, новый chat_id, title);
- после привязки `enabled = true` и `blocked` сброшен.

Daily (CR-8…CR-12, CR-25, CR-26, решение 2), по примерам CR-9 и в Бишкеке:
- Пн 23:59: после урока Вс 6 + в Пн 6 → норма 6 → s1 выполнил;
- Вт: до сегодня 12 + сегодня 5 → норма 6 → s2 не выполнил, у него `tg_id` есть в missed;
- **Вс 23:59 и Чт 23:59 → 0 строк**;
- норма 0 (часть набрана) → выполнил;
- отменённые прочтения и `kind = 'goal'` не считаются;
- прочтение с `created_at` после 23:59 не считается; повторный запуск в 00:05 → 0 новых строк;
- после 00:30 → отчёта за D нет;
- в ростере нет own, ust и gone; off есть; nop нет;
- выполнили все → `missed = []`;
- `enabled = false` → строк нет; отвязан → строк нет;
- группа без страницы → `skipped / no_students`, claim её не возвращает;
- ручной дубль `(gym, 'daily', D)` упирается в уникальный ключ.

Lesson (поправка, CR-14, CR-15):
- Чт 20:59 → нет;
- Чт 21:00 → строка `ref = 2026-03-01:A`, done по `cnt ≥ reps`; личная цель 20 у s3 даёт «дошёл» при 20;
- 21:05 → 0 новых; 21:11 → нет;
- Вс 18:00 следующей недели → `ref = 2026-03-01:B`, считается неделя 03-01 часть B;
- после `update gyms set lesson_thu = '20:00'` окно сдвигается на 20:00;
- прочтения с `read_at` после начала урока в сдаваемую часть не входят.

Отправка (claim и result, CR-6, CR-7, CR-17, CR-18):
- claim возвращает текущий chat_id и `status = 'sending'`, повторный claim пуст;
- просроченная строка → `skipped / expired`;
- выключен → `disabled`; отвязан → `unlinked`;
- result ok → `last_report_at` и статус `sent`, `blocked` сброшен;
- result blocked → в статусе `blocked = true`;
- retry → `pending` и `attempts + 1`, после 3 — `failed`;
- `chat_migrate` → новый id, claim идёт туда; занятый `p_new` → no-op;
- `chat_bot_status('kicked')` → blocked; чужой чат → no-op.

Полнота payload (CR-16): только ключи `kind, date|week, part, dow, time, reps, total, done, missed`; в done и missed —
`user_id, name, tg_id?, read, target`; данных о фрагментах нет.

Миграция поверх данных: применить 1–23, вставить группы и прочтения, применить 24 — без ошибок, строки
`readings` и `week_pages` целы.

**vitest** (`apps/web/src/lib/`):
- `chat-report-texts.test.ts`:
  - Т1, Т2, Т3, Т4 по снимкам payload;
  - `<b>Ali</b> & Co` экранируется;
  - упоминания только у missed, формат `tg://user?id=`;
  - ky-сортировка (Ү, Ө, Ң);
  - нет чисел `x/норма` у учеников (решение 1);
  - запрещённые слова CR-16;
  - 60 учеников с длинными именами → ≤ 3 части, каждая ≤ 4096, число упоминаний = числу missed;
  - блок «аткаргандар» скрыт, если таких нет;
  - дни недели и `dd.mm`.
- `bot-texts.test.ts`: `parseLinkCommand` — все 4 формы, нижний регистр кода, суффикс чужого бота → null, длина ≠ 8 →
  null. Старые проверки остаются.
- `webhook-core.test.ts` (fake rpc и send):
  - привязка в группе → `link_group_chat` и ответ П1;
  - каждый код ошибки → свой текст CR-4;
  - личный `/link` → «…тобуна жөнөтүңүз», без rpc;
  - обычный текст и `/help@bot` в группе → ни rpc, ни send (CR-24);
  - my_chat_member kicked → `chat_bot_status`;
  - migrate_to и migrate_from → `chat_migrate`;
  - login, join и stop работают как раньше;
  - setup даёт `allowed_updates` с `my_chat_member`.
- `chat-sender.test.ts`:
  - 2 части → 2 sendMessage с `parse_mode: HTML` и ok-result;
  - 400 migrate → `chat_migrate` и повтор на новый id;
  - 403 → blocked;
  - 429 → один повтор;
  - сеть до первой части → retry; после первой → без retry.
- `group-chat.test.ts`: URL startgroup, команда, состояния карточки, время по Бишкеку.

**e2e** (qa; стенд PGlite, привязку имитирует `backend.sql("select link_group_chat(...)")`, `openTelegramLink` и
`window.open` подменяются через `addInitScript`):
- ustaz:
  - CR-1: текст и кнопка ≥ 48px, 390px без горизонтального скролла;
  - CR-2: открывается `startgroup=link_<8>`, видна команда, «Скопировать», «Код действует до»;
  - CR-3: после привязки — «Telegram-группа привязана: <название>» и включённый переключатель;
  - CR-5: перепривязка показывает новое название;
  - CR-7: выключение сохраняется после reload;
  - CR-6: подтверждение и возврат к CR-1;
  - CR-17: `blocked_at` из БД → предупреждение;
  - CR-19: «Отчётов ещё не было» → после `last_report_at` «Последний отчёт: dd.mm в ЧЧ:ММ».
- owner: те же CR-2, CR-3, CR-6, CR-7 в своей группе.
- student (CR-21): `/group` уводит, карточки нет; 4 RPC → forbidden.
- outsider (CR-22, CR-23): устаз другой группы и посторонний → forbidden; аноним → отказ.

CR-8…CR-18 и CR-20 в браузере не проверяются; их покрывают db-тесты и vitest (см. выше).

## Покрытие CR
| CR | Где |
|---|---|
| 1, 2, 19 | ChatCard; e2e ustaz/owner; `group-chat.test` |
| 3, 4, 5 | `link_group_chat`; db; `webhook-core.test`; e2e |
| 6, 7 | `unlink_group_chat`, `set_chat_report`; claim пропускает; db; e2e |
| 8–12 | `hifz_chat_reports` daily; db (Вс и Чт пропуск — решение 2); тексты в vitest |
| 13 | `chat-report-texts`; vitest |
| 14 | lesson в начале урока (поправка); db; vitest Т3/Т4 |
| 15 | unique `(gym, kind, ref)` + `sending` без повтора после доставки; db; `chat-sender.test` |
| 16 | payload без фрагментов; vitest со списком слов |
| 17 | `chat_bot_status`, `chat_report_result`; db; `chat-sender.test`; e2e предупреждение |
| 18 | `chat_migrate` (webhook и отправка); db; vitest |
| 20 | разбиение; vitest |
| 21–23 | гранты, RLS, `is_group_staff`; db; e2e student/outsider |
| 24 | webhook-core молчит; vitest |
| 25, 26 | ростер без `notify`, только текущие участники; db |

## Риски
- **Производительность.** Cron раз в минуту: без привязанных чатов это один пустой select. Ростер считается только в
  окне и только если в журнале ещё нет строки, то есть 1–2 раза в день. `ensure_week` пишет недели (как
  `group_students`). Нужен индекс `readings_week_idx`; условие `created_at <= t_cut` по нему не фильтруется, но
  выборка уже узкая. Во фронтенде опрос каждые 5 с идёт только пока код активен (≤ 15 мин).
- **Безопасность.** chat_id и название ученику недоступны: таблицы без политик, статус только для staff. Код
  привязки: 32⁸ вариантов, 15 минут, одноразовый, сгорает при новом. `link_group_chat` проверяет отправителя по
  tg_id из update, а webhook защищён `x-telegram-bot-api-secret-token`. HTML строится только из экранированных имён.
  service_role и токен бота во фронтенд не попадают.
- **Приватность** (риск спеки). Вся группа видит, кто не дочитал. Смягчение: без чисел, упоминаются только
  невыполнившие, отчёт выключается одним переключателем.
- **Данные прода.** Миграция только добавляет таблицы, данные не меняет.
- **Cron.** Если cron или pg_net упали, отчёт не досылается после 00:30 (так и задумано). Если одна минута 23:59
  пропущена, отчёт создастся до 00:30, снимок всё равно на 23:59 (`created_at <= t_cut`).
- **Telegram.**
  - Если сменить `allowed_updates` без повторного `setup=1`, `my_chat_member` не придёт. CR-17 при этом всё равно
    сработает при отправке (403).
  - Privacy mode: в группе нужна команда с `@TopTeam07Bot`. Это работает: startgroup-ссылка сама её подставляет.
  - Ссылка `tg://user?id` у ученика с закрытой приватностью может не стать кликабельной (риск спеки).
- **Рефакторинг webhook.** Сценарии входа (login, join) переносятся в модуль. Регрессию ловят vitest и ручная проверка
  входа после деплоя.
- **Здоровье и безопасность:** контента о здоровье нет, пометка `⚠ ТРЕБУЕТ ПРОВЕРКИ ТРЕНЕРОМ` не нужна. Кыргызские
  тексты Т3/Т4/П1 изменились по поправке — их должен прочитать человек.

## Порядок работы
1. Миграция `…024_chat_report.sql`: таблицы, RLS, app-RPC, `link_group_chat`. Тесты db: права и привязка. ✓
   `cd supabase/tests && npm test`.
2. `hifz_chat_roster` и `hifz_chat_reports` (daily с пропуском Вс/Чт, lesson в начале урока), cron-блок. Тесты db:
   daily, lesson, идемпотентность. ✓ db.
3. `claim_chat_reports`, `chat_report_result`, `chat_migrate`, `chat_bot_status`. Тесты db: отправка, блокировка,
   миграция чата, миграция поверх данных. ✓ db.
4. `_shared/chat-report-texts.ts` + `parseLinkCommand` + vitest. ✓ `npm test`.
5. `_shared/webhook-core.ts` (перенос текущей логики + группы) и `chat-sender.ts`; тонкие `tg-webhook` и
   `notify-send`; vitest с fake API. ✓ `npm test`, `deno check` (если Deno есть локально).
6. Фронтенд: `lib/group-chat.ts` (+ тест), `lib/api/group-chat.ts`, `telegram.ts`, `ChatCard.tsx`, i18n ru/ky,
   подключить в `GroupPage`. ✓ `cd apps/web && npm run lint && npm test && npm run build`.
7. Проверка на 390px через `vite preview` и стенд e2e. Обновить `docs/04-architecture.md`. ✓ все проверки, затем
   передать verifier.

**Выкат (после мержа = деплой, только по «да» человека):**
1. `deploy-supabase.yml`: тесты → миграция 024 → функции `tg-webhook` и `notify-send`. Пока чат не привязан, cron
   ничего не создаёт.
2. По «да» человека: `POST …/functions/v1/tg-webhook?setup=1` с заголовком секрета. Затем проверить в ответе
   `getWebhookInfo`, что `allowed_updates` содержит `my_chat_member`.
3. Человек: @BotFather → `/setjoingroups` → Enable; `/setprivacy` не трогать.
4. Человек: «Группа» → «Привязать Telegram-группу» → выбрать чат шакиртов. Если писать могут только админы, разрешить
   боту писать.
5. Первый контроль: ближайший Пн/Вт/Ср/Пт/Сб в 23:59 и ближайший урок. В `chat_reports` статус `sent`, сообщения в чате.
