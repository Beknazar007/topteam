# План: Kazyk · Хифз — трекер чтения и заучивания Корана (переделка TopTeam)
Спека: specs/hifz.md (Статус: утверждено) · Ветка: feature/hifz · Источник: reference/hifz/ · Объём: **XL** (7 этапов)

## Решение

1. **Каркас TopTeam остаётся**: вход через Telegram, `profiles`, `gyms` (= группа), `gym_members` с ролью, `has_gym_role`, очередь `notifications` с `notify-send` и pg_cron. Всё CrossFit сносится одной миграцией этапа 0.
   - Таблицы **не переименовываются** (`gyms` → группа только в интерфейсе). Иначе пришлось бы переписать вход, бота и RLS, а пользы нет.
   - Роли в БД: `owner` / `ustaz` / `student`.
   - «Владелец без группы» (AC-3) — это не роль в группе, а признак платформы. Он хранится в таблице `app_owners(tg_id)`, её заполняет скрипт после «да».
2. **Состояние ученика хранится на сервере.** Неделя страниц — строка `week_pages`: одна на (ученик, неделя). Она материализуется лениво от предыдущей недели: сдвиг +2, а после «Не сдал» — без сдвига (AC-16a).
   - Каждое нажатие +1 — строка `readings` с клиентским UUID: он и ключ идемпотентности, и защита офлайн-очереди от дублей.
   - Отмена не удаляет строку, а помечает её `undone_at` своим op-id, поэтому повторная отправка безопасна.
   - Все записи идут через пакетный RPC `sync_reps(jsonb)`: очередь отправляет пачку операций, у каждой свой результат.
3. **Расчёты дат и нормы** (неделя от воскресного урока, границы частей, норма AC-28) есть в двух местах — в SQL и в `lib/hifz-week.ts` — и проверяются одними и теми же примерами в db-тестах и vitest. Время — Бишкек (UTC+6, без перехода на летнее время).
4. **Мусхаф** (`mushaf-data.js`, 2.6 МБ) лежит статикой в `apps/web/public/mushaf/` и побайтно совпадает с reference.
   - Грузится отдельным `<script>` после входа, не попадает в JS-бандл.
   - Кешируется Workbox по стратегии CacheFirst, отдельно от precache (лимит precache — 2 МБ).
   - SHA-256 проверяется в vitest и в `postbuild` (AC-35).
   - Сервер знает только справочник `surahs` (114 строк: число аятов, название) — для проверок и текстов бота.
5. **Порядок работы.** Этапы — отдельные PR в интеграционную ветку `feature/hifz`, в прод уходит один финальный PR `feature/hifz → main` (= релиз).
   - Почему так: мерж каждого этапа в `main` выкатил бы в прод полуготовое приложение со снесённым CrossFit.
   - Удаление пользователей и данных прода — не миграция, а скрипт `wipe-legacy.mjs` после отдельного «да».

**Отброшено:**
- переименование `gyms`/`gym_members`;
- хранение мусхафа в Supabase (Storage или БД): лишний трафик бесплатного тарифа, сервер текст не использует;
- разбиение мусхафа на 604 JSON: ломает AC-35, 604 запроса;
- запись одного счётчика на неделю вместо строк-нажатий: нельзя гарантировать идемпотентность офлайн-очереди, нет «серии дней» и активности;
- миграция, которая сама стирает пользователей: противоречит решению 10.

---

## Модель данных и миграции

Одна миграция на этап (это отступление от шаблона «одна на фичу»: фича — переделка из 7 PR). В прод все миграции уйдут вместе при финальном мерже. Номера — строго после `20261127000012`:

| Этап | Файл |
|---|---|
| 0 | `supabase/migrations/20261217000013_hifz_reset.sql` |
| 1 | `supabase/migrations/20261217000014_hifz_reading.sql` |
| 2 | `supabase/migrations/20261217000015_hifz_ustaz.sql` |
| 3 | `supabase/migrations/20261217000016_hifz_marks.sql` |
| 4 | `supabase/migrations/20261217000017_hifz_goals.sql` |
| 5 | `supabase/migrations/20261217000018_hifz_reminders.sql` |
| 6 | `supabase/migrations/20261217000019_hifz_import.sql` |

Если этап начинается в другой день, дата в имени — день создания, но порядок номеров сохраняется (13…19).

### Общие помощники (этап 0)
- `is_gym_member(g)` и `has_gym_role(g, roles[])` — остаются.
- `is_group_staff(g) = has_gym_role(g, array['ustaz','owner'])`.
- `can_read_student(g uuid, u uuid) → bool`: `u` состоит в `g` **и** (`u = auth.uid()` или вызывающий — staff группы `g`).
  - Удалённый из группы теряет доступ: сам не видит свои данные, устаз их тоже не видит. После возвращения данные снова видны (AC-45).
- `can_see_profile(other)`: свой профиль; staff видит профили участников своей группы; участник видит профили staff своей группы.
- `is_app_owner() → bool`: в `app_owners` есть `tg_id` текущего профиля.
- Все функции — `security definer`, `set search_path = public`, `stable`.

### Схема (итог после этапа 6)

```sql
-- этап 0
create table app_owners (tg_id bigint primary key, note text, created_at timestamptz not null default now()); -- без политик: только service
alter table gyms add column lesson_sun time not null default '18:00',
                 add column lesson_thu time not null default '21:00',
                 add column morning_at time not null default '08:00',
                 add column reps_default int not null default 30 check (reps_default between 1 and 200);
-- gym_members.role: athlete→student, coach→ustaz (UPDATE, данные не теряются), check in ('student','ustaz','owner'), default 'student'
create unique index gym_members_one_group on gym_members (user_id);   -- AC-5; при дублях в проде миграция падает (см. предполётную проверку)
alter table profiles drop column sex, drop column default_scale, drop column week_goal,
                     add column lang text not null default 'ru' check (lang in ('ru','ky'));
-- grant update (display_name, notify, lang) on profiles to authenticated

-- этап 1
create table surahs (n int primary key check (n between 1 and 114), name_ar text not null, name_ru text not null,
                     start_page int not null check (start_page between 1 and 604), ayahs int not null check (ayahs > 0));
create table student_settings (gym_id uuid references gyms on delete cascade, user_id uuid references profiles on delete cascade,
                               reps int check (reps between 1 and 200), updated_by uuid references profiles on delete set null,
                               updated_at timestamptz not null default now(), primary key (gym_id, user_id));
create table week_pages (
  gym_id uuid references gyms on delete cascade, user_id uuid references profiles on delete cascade,
  week_start date not null check (extract(dow from week_start) = 0),   -- дата воскресенья по Бишкеку
  page_a int not null check (page_a between 1 and 604), page_b int not null check (page_b between 1 and 604),
  reps int not null check (reps between 1 and 200),                    -- цель, действовавшая в эту неделю (AC-15)
  auto boolean not null default true,                                  -- false = назначено устазом вручную
  set_by uuid references profiles on delete set null, set_at timestamptz not null default now(),
  a_passed boolean, a_comment text check (length(a_comment) <= 300),
  b_passed boolean, b_comment text check (length(b_comment) <= 300),
  verdict_by uuid references profiles on delete set null, verdict_at timestamptz,
  primary key (gym_id, user_id, week_start));
create table readings (
  user_id uuid not null references profiles on delete cascade, id uuid not null,   -- id = клиентский op-id
  gym_id uuid not null references gyms on delete cascade,
  kind text not null check (kind in ('page','goal')),
  week_start date, part text check (part in ('A','B')), goal_id uuid,               -- FK на hifz_goals — в этапе 4
  read_at timestamptz not null, on_time boolean not null default false,
  undone_at timestamptz, undo_op uuid, created_at timestamptz not null default now(),
  primary key (user_id, id), unique (user_id, undo_op),
  check ((kind = 'page' and week_start is not null and part is not null and goal_id is null)
      or (kind = 'goal' and goal_id is not null and week_start is null and part is null)));
create index readings_week_idx on readings (user_id, week_start, part) where kind = 'page' and undone_at is null;
create index readings_goal_idx on readings (goal_id) where goal_id is not null;
create index readings_time_idx on readings (user_id, read_at);
create index readings_gym_idx  on readings (gym_id);

-- этап 3
create table word_marks (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade, user_id uuid not null references profiles on delete cascade,
  word_key text not null check (word_key ~ '^[0-9]{1,3}:[0-9]{1,3}:[0-9]{1,3}$'),   -- «сура:аят:слово», как ключ в reference
  page int not null check (page between 1 and 604), word text not null check (length(word) <= 100),
  note text not null default '' check (length(note) <= 1000),
  author text not null check (author in ('student','ustaz')), author_id uuid references profiles on delete set null,
  goal_id uuid,                                                                    -- FK — этап 4 (on delete set null)
  fixed boolean not null default false, fixed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (gym_id, user_id, word_key));
create index word_marks_open_idx on word_marks (gym_id, user_id) where not fixed;

-- этап 4
create table hifz_goals (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references gyms on delete cascade, user_id uuid not null references profiles on delete cascade,
  surah int not null references surahs, ayah_from int not null check (ayah_from >= 1), ayah_to int not null,
  check (ayah_from <= ayah_to),
  due_date date not null, reps_target int check (reps_target between 1 and 200),
  status text not null default 'active' check (status in ('active','ready','passed','failed')),
  verdict text check (verdict in ('passed','failed')), verdict_at timestamptz, verdict_by uuid references profiles on delete set null,
  created_by uuid references profiles on delete set null, by_ustaz boolean not null,
  ustaz_note text check (length(ustaz_note) <= 1000), note_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index hifz_goals_user_idx on hifz_goals (gym_id, user_id, status);
alter table readings   add constraint readings_goal_fk   foreign key (goal_id) references hifz_goals on delete cascade;   -- AC-56
alter table word_marks add constraint word_marks_goal_fk foreign key (goal_id) references hifz_goals on delete set null;  -- ошибки остаются

-- этап 5
create unique index notifications_hifz_once on notifications (user_id, kind, ref)
  where kind in ('hifz_morning','hifz_evening','hifz_lesson');   -- частичный: не ломается о старые строки с ref
```

**RLS для всех новых таблиц.**
- `enable row level security`.
- Чтение: одна политика `for select to authenticated using (can_read_student(gym_id, user_id))`. Исключения: `surahs` читают все вошедшие; `app_owners` — без политик.
- Запись — только через RPC: `revoke insert, update, delete on … from authenticated, anon`.
- Явный `revoke all on <новые таблицы> from anon`. В Supabase default privileges выдают anon доступ к новым таблицам — старый `revoke all on all tables` в миграции 2 их не покрывает.

**Переписываемые политики (этап 0):**
- `profiles: я и мой зал` → `profiles: я и моя группа` на `can_see_profile(id)`;
- `gym_members: члены зала` → `user_id = auth.uid() or is_group_staff(gym_id) or (role in ('ustaz','owner') and is_gym_member(gym_id))`. Ученик не видит одногруппников — AC-42.

### Ленивая неделя (`ensure_week`, внутренняя, revoke от всех)

Вызов `ensure_week(g, u, w)`:
1. Если строка `(g,u,w)` есть — вернуть её.
2. Иначе взять последнюю строку `< w`. Если её нет — `null` («Страница не назначена», AC-11/22).
3. Иначе пройти по неделям до `w` включительно:
   - есть `a_passed = false` или `b_passed = false` → те же страницы;
   - иначе `page_a = wrap(page_a + 2)`, `page_b = wrap(page_a + 1)`.
   - `reps = coalesce(student_settings.reps, gyms.reps_default)`, `auto = true`.
   - Промежуточные недели вставляются; материализуются только недели `≤` текущей.
4. Предохранитель — не больше 520 итераций.

### Как откатить вручную
Миграции 13–19 сносят таблицы CrossFit — их данные есть только в дампе (см. «Выкатка»). Откат:
1. revert мерж-коммита в `main`: фронтенд и функции вернутся автоматически, миграции — нет.
2. Восстановить БД из дампа: `drop schema public cascade; create schema public;`, восстановить `public` из дампа, вернуть гранты Supabase. Если уже был wipe — восстановить и `auth.users`.
3. Удалить из `supabase_migrations.schema_migrations` версии `>= 20261217000013`.
4. Выполнять только с «да» человека.

---

## RPC и доступ

Все RPC: `security definer`, `set search_path = public`, первой строкой `if auth.uid() is null then raise exception 'not_authenticated'`, `revoke execute … from public, anon`, `grant execute … to authenticated`. При конфликте OUT-параметров — `#variable_conflict use_column`. Внутренние (`ensure_week`, `hifz_*` для времени, `hifz_reminders`, `claim_notifications`) — `revoke … from public, anon, authenticated`.

**Права по ролям.** «staff» — `ustaz` и `owner` этой группы. «Ученик» — роль `student`, член группы. «Посторонний» — нет членства в группе объекта; он всегда получает `forbidden` или пустую выборку. Аноним получает отказ на уровне grant (42501): во фронтенде отображается как `not_authenticated`, RPC до него не доходит.

| Функция / таблица | Этап | owner | ustaz | student | посторонний | Вход → Выход | Ошибки |
|---|---|---|---|---|---|---|---|
| `is_app_owner()` | 0 | ✓ (о себе) | ✓ | ✓ | ✓ | → bool | — |
| `create_group(p_name text)` | 0 | только из `app_owners`, без группы | forbidden | forbidden | forbidden | → `gyms` (код, Вс 18:00, Чт 21:00, 08:00, 30) | `forbidden`, `already_in_group`, `invalid_name` (2–80) |
| `join_group(p_code text)` | 0 | — | — | любой вошедший | любой вошедший | → `gyms`; роль student | `invalid_invite_code`, `already_in_group` (detail = название) |
| `set_member_role(p_gym, p_user, p_role)` | 0 | ✓ student↔ustaz | forbidden | forbidden | forbidden | → void | `forbidden`, `cannot_change_own_role`, `invalid_role`, `not_a_member` |
| `remove_member(p_gym, p_user)` | 0 | ✓ любой, кроме себя | ✓ только student | forbidden | forbidden | → void (данные не удаляются) | `forbidden`, `cannot_change_own_role`, `not_a_member` |
| `profiles` update (`lang`, `notify`, `display_name`) | 0 | свой | свой | свой | свой | column grant + RLS | — |
| `gyms`, `gym_members`, `profiles` select | 0 | группа | группа | группа / свои / staff | только свой профиль | RLS | пусто |
| `surahs` select | 1 | ✓ | ✓ | ✓ | ✓ (публичный справочник) | — | — |
| `student_week(p_user uuid default null)` | 1 | ученики группы | ученики группы | только себя | forbidden | → jsonb: `week_start, assigned, page_a, page_b, reps, parts{A,B:{from,to,count,on_time,before_today,today}}, days[8], verdicts` | `forbidden`, `not_a_student` |
| `student_stats(p_user uuid default null)` | 1 (+4) | ученики группы | ученики группы | себя | forbidden | → jsonb: `streak, total, weeks_on_time, past_weeks[≤8], activity[84 дня]` (+ этап 4: `learned_ayahs, learned_surahs, passed_goals[]`) | `forbidden` |
| `sync_reps(p_ops jsonb)` | 1 (+4 goal) | forbidden (не student) | forbidden | только свои | forbidden | ops `[{id, op:'add'\|'undo', kind:'page'\|'goal', week, part, goal, at}]` ≤ 200 → `{results:[{id,status}], counts}` | пакет: `forbidden`, `too_many_ops`; на операцию: `dup`, `invalid_time`, `invalid_week`, `no_page`, `forbidden_past_week`, `too_fast`, `forbidden`, `goal_closed` |
| `week_pages`, `readings`, `student_settings` select | 1 | ученики группы | ученики группы | свои | пусто | RLS `can_read_student` | — |
| `update_group_settings(p_gym, p_lesson_sun time, p_lesson_thu time, p_morning_at time, p_reps int)` | 2 | ✓ | ✓ | forbidden | forbidden | → `gyms`; пересчёт `reps` и `on_time` текущей недели | `forbidden`, `invalid_reps` |
| `group_students(p_gym)` | 2 (+3, +4) | ✓ | ✓ | forbidden | forbidden | → jsonb[]: `user_id, name, avatar, assigned, page_a/b, reps, week_start, count/on_time/before_today/today по A и B, open_marks (эт.3), ready_goals (эт.4)` | `forbidden` |
| `assign_page(p_gym, p_user, p_page int)` | 2 | ✓ | ✓ | forbidden | forbidden | → `week_pages` текущей недели, `auto=false` | `forbidden`, `invalid_page`, `not_a_student` |
| `set_student_reps(p_gym, p_user, p_reps int)` (null = как у группы) | 2 | ✓ | ✓ | forbidden | forbidden | → void; меняет `reps` текущей недели | `forbidden`, `invalid_reps`, `not_a_student` |
| `set_part_verdict(p_gym, p_user, p_week date, p_part text, p_passed boolean, p_comment text)` | 2 | ✓ | ✓ | forbidden | forbidden | → `week_pages`; пересчёт W+1, если `auto` | `forbidden`, `verdict_closed` (после конца W+1), `no_page`, `invalid_part`, `comment_too_long` |
| `mark_word(p_user, p_word_key, p_page, p_word, p_note, p_goal uuid default null)` | 3 | ✓ (author ustaz) | ✓ (author ustaz) | только себе (author student); чужую метку устаза не правит | forbidden | → `word_marks` (upsert по слову); уведомление AC-40a при новом замечании устаза | `forbidden`, `invalid_word`, `invalid_page`, `note_too_long`, `invalid_goal` |
| `set_mark_fixed(p_mark uuid, p_fixed bool)` | 3 | ✓ | ✓ | свои (в т. ч. от устаза) | forbidden | → `word_marks` | `forbidden` |
| `delete_mark(p_mark uuid)` | 3 | ✓ любые | ✓ любые | только `author='student'` | forbidden | → void | `forbidden` |
| `word_marks` select | 3 | ученики группы | ученики группы | свои | пусто | RLS | — |
| `save_goal(p_id uuid, p_user uuid, p_surah, p_from, p_to, p_due date, p_reps int)` | 4 | ✓ любой несданный | ✓ любой несданный | создать себе; править только свой (`by_ustaz=false`) несданный | forbidden | → `hifz_goals` | `forbidden`, `goal_closed`, `invalid_surah`, `invalid_ayah` (detail = N), `invalid_range`, `invalid_due` (< сегодня или > +60 дн.), `invalid_reps`, `too_many_goals` (>10 открытых) |
| `delete_goal(p_id)` | 4 | ✓ несданный | ✓ несданный | свой несданный | forbidden | → void (повторения каскадом, ошибки остаются) | `forbidden`, `goal_closed` |
| `set_goal_ready(p_id, p_ready bool)` | 4 | forbidden | forbidden | только свой | forbidden | → `hifz_goals` (ready ↔ active/failed по `verdict`) | `forbidden`, `goal_closed` |
| `set_goal_verdict(p_id, p_passed bool)` | 4 | ✓ | ✓ | forbidden | forbidden | → `hifz_goals`; уведомление ученику (решение 2) | `forbidden`, `goal_closed` (смена «Сдал» после 7 дней) |
| `set_goal_note(p_id, p_note text)` | 4 | ✓ | ✓ | forbidden | forbidden | → `hifz_goals`; AC-40a, если раньше было пусто | `forbidden`, `note_too_long` |
| `hifz_goals` select | 4 | ученики группы | ученики группы | свои | пусто | RLS | — |
| `hifz_reminders(p_now timestamptz default now())` | 5 | — | — | — | — | только pg_cron → int (поставлено в очередь) | — |
| `claim_notifications(p_limit)` | 5 (изм.) | — | — | — | — | только service_role → `(id, tg_id, text, lang)` | — |
| `import_legacy(p_data jsonb)` | 6 | forbidden | forbidden | себе | forbidden | → jsonb `{readings, marks, weeks}` | `forbidden`, `invalid_file`, `file_too_large` |

Для этапов 0–1 у staff нет записи чтений: в `sync_reps` нет параметра пользователя, а роль должна быть `student` (AC-19).

---

## Этапы

Каждый этап:
1. ветка `feature/hifz-s<N>-<slug>` от актуальной `feature/hifz`;
2. одна миграция и тесты;
3. developer ✓✓ → reviewer → qa по AC этапа на стенде (`vite preview` + подмена Supabase);
4. PR в `feature/hifz`.

Мерж в `feature/hifz` — по указанию человека, но это **не деплой**. Перед каждым коммитом зелёные: `cd supabase/tests && npm test`, `cd apps/web && npm run lint && npm test && npm run build`.

### Этап 0 — Снос CrossFit, новая схема ролей, каркас (объём L)
**AC:** 1, 2, 3, 4, 5, 6 (каркас навигации), 9, 20, 37 (язык в профиле, вкладки ky), 44, 45, 46, 47, 48, база тем 62–64.

**Миграция `20261217000013_hifz_reset.sql`** (одна транзакция, данные пользователей не трогает):
1. **pg_cron** (блок `if exists pg_extension pg_cron`): `cron.unschedule` для заданий, если они есть в `cron.job`:
   - `topteam-daily-podium`;
   - `topteam-close-weeks`;
   - `topteam-streak-reminders`;
   - `topteam-notify-today`;
   - `topteam-nominations`.

   `topteam-notify-send` и `topteam-cleanup` остаются.
2. **Очередь.** `update notifications set sent_at = now(), error = 'legacy_skipped' where sent_at is null` — бот не досылает CrossFit-уведомления. Строки не удаляются.
3. **Триггеры:** `drop trigger if exists profiles_done`, `profiles_create_stats`.
4. **Представление** `wod_leaderboard` и **таблицы** (`drop table if exists … cascade`): `user_badges, badges, xp_events, user_stats, game_config, comments, fires, feed_items, nominations, nomination_types, personal_records, results, wods, benchmarks, exercises`.
5. **Функции** — все перегрузки, циклом по `pg_proc` в `public`, `drop function <regprocedure> cascade`:

   | Группа | Функции |
   |---|---|
   | Хелперы и триггеры | `tg_profiles_create_stats`, `tg_profiles_done`, `wod_gym`, `feed_item_gym`, `cfg`, `level_for_xp`, `format_score` |
   | Игра и бейджи | `award_badge`, `roll_week`, `check_badges`, `grant_daily_xp`, `apply_result_game`, `revert_result_game` |
   | WOD и результаты | `create_wod`, `update_wod`, `move_wod`, `delete_wod`, `copy_week`, `set_day_visibility`, `log_result`, `delete_result`, `pair_candidates`, `unlink_pair_result` |
   | Лента | `feed_item_label`, `toggle_fire`, `add_comment`, `delete_comment` |
   | Кроны и уведомления | `daily_podium`, `close_weeks`, `streak_reminders`, `notify_day`, `notify_today` |
   | Номинации | `period_end`, `athlete_points`, `nomination_candidates`, `nomination_standings`, `award_nominations`, `award_due` |
   | Заменяются новыми | `create_gym`, `join_gym` |

   Остаются: `bishkek_today`, `bishkek_date`, `bishkek_week_start`, `gen_invite_code`, `is_gym_member`, `has_gym_role`, `upsert_tg_profile`, `claim_notifications`, `cleanup_notifications`.
6. **`profiles`:** drop `sex`, `default_scale`, `week_goal`; add `lang`. Гранты update — на `(display_name, notify, lang)`. В `upsert_tg_profile` запасное имя «Атлет» заменяется на «Ученик» (`create or replace`).
7. **`gym_members`:** роли переименовываются через `update`, новый check и default. Затем предполётная проверка: при дублях по `user_id` — `raise exception 'hifz_reset: участник в нескольких группах — см. план, предполётная проверка'`, иначе создаётся `gym_members_one_group`.
8. **`gyms`:** колонки уроков, напоминания и цели.
9. **`app_owners`**, помощники `is_group_staff`, `can_read_student`, `can_see_profile`, `is_app_owner`, новые политики `profiles` и `gym_members`.
10. **RPC:** `create_group`, `join_group`, `set_member_role` (`create or replace`, роли student/ustaz), `remove_member`. Гранты по правилам.

**Скрипты:**
- удалить `supabase/scripts/publish-day.mjs`. В рабочем дереве у него есть незакоммиченные правки: файл удаляется целиком, правки не нужны, но developer упоминает это в отчёте;
- новый `supabase/scripts/wipe-legacy.mjs`: Management API, как `migrate.mjs`, `REF` зашит. По умолчанию — пробный прогон с числом строк. С `--confirm ayvhxjbhfypzixnuwshy` выполняет одну транзакцию:
  `delete from notifications; delete from login_requests; delete from analytics_events; delete from gym_members; delete from gyms; delete from profiles; delete from auth.users;` и печатает счётчики после. `app_owners` не трогает;
- новый `supabase/scripts/set-owner.mjs <tg_id> [--confirm]`: по умолчанию пробный прогон. Делает `insert into app_owners … on conflict do nothing` и печатает, есть ли уже профиль с этим `tg_id`.

**Агенты:**
- удалить `.claude/agents/coach-assistant.md`;
- в `.claude/skills/pipeline/SKILL.md` и `CLAUDE.md` убрать упоминания coach-assistant и publish-day. Правку `CLAUDE.md` developer готовит **отдельным коммитом** и в PR явно просит человека одобрить (AC-48).

**Фронтенд — удалить:**
- `features/today/`, `features/week/WeekPage.tsx` (старый), `features/wod/`, `features/leaderboard/`, `features/feed/`, `features/profile/`, `features/share/`;
- `lib/wod.ts`, `stats.ts`, `pair.ts`, `social.ts`, `nominations.ts`, `game.ts`, `rank.ts`, `format.ts` и их `*.test.ts`;
- `components/ui/LevelBar.tsx`;
- зависимости `canvas-confetti`, `html-to-image`, `@types/canvas-confetti`.

**Фронтенд — новое и переписанное:**

| Файл | Что сделать |
|---|---|
| `src/styles/index.css` | токены двух тем: `:root, [data-theme=paper]` и `[data-theme=night]` — переменные `--bg --surface --surface2 --line --text --muted --dim --gold --teal --ok --err --sheet --ink --sheet-accent --frame --hl` по палитре reference/style.css. В «Бумаге» нет `#fff`; в «Ночи» текст `#ece8dc` / `#e6e0cd` |
| `tailwind.config.js` | цвета через `color-mix` на новые переменные; убрать `xp/rare/epic` |
| `index.html` | `<title>Kazyk · Хифз</title>`, `meta theme-color`, inline-скрипт до React: ставит `data-theme` из `localStorage['kz.theme']` / `prefers-color-scheme`, чтобы не было вспышки |
| `src/lib/theme.tsx` | `ThemeProvider`, `useTheme()`: `paper \| night \| system`, слушает `matchMedia`, обновляет `meta theme-color` и `webApp.setHeaderColor/setBackgroundColor` |
| `src/lib/prefs.ts` | настройки устройства: вид (`frame/flow`), шрифт, «Не гасить экран», вибрация, звук, последняя страница мусхафа |
| `src/lib/i18n/{index.ts,ru.ts,ky.ts}` | `useT()`; язык — `profile.lang`, до входа — `navigator.language`. Строки ru и ky переносятся из `T.ru` / `T.ky` reference, новые пишутся в том же стиле |
| `src/lib/me.ts` | `Role = 'owner'\|'ustaz'\|'student'`, `Profile { lang, notify, … }`, `Group { lesson_sun, lesson_thu, morning_at, reps_default, … }`, `isAppOwner` (rpc `is_app_owner`), `isStaff`; `me.test.ts` переписать |
| `src/lib/supabase.ts` | `errorText()` — новые коды (`already_in_group` с названием, `invalid_invite_code` → «Код не найден. Проверьте код у устаза.», …); убрать `[TopTeam]` из warn |
| `src/lib/telegram.ts` | цвета шапки из темы; `BOT_USERNAME` остаётся (см. вопрос 1) |
| `src/app/guards.tsx` | `RequireAuth`; `RequireMember` (нет группы → `/onboarding`); `RequireStaff` / `RequireStudent` (чужая роль → главный экран роли, AC-42); `RoleHome` (`/` → ученик «Чтение», staff → `/students`) |
| `src/app/App.tsx` | маршруты всех этапов; на этапе 0 — заглушки «Скоро» для будущих экранов. Явные редиректы `/feed /leaderboard /profile /athlete/:id /stats /wod/new` → `RoleHome` (AC-47) |
| `src/app/AppLayout.tsx`, `components/ui/BottomNav.tsx`, `SideNav.tsx` | вкладки по роли (AC-6); бейдж «Ошибки» — в этапе 3 |
| `features/auth/LoginPage.tsx` | «Kazyk · Хифз», «Трекер чтения и заучивания Корана» (AC-1) |
| `features/onboarding/OnboardingPage.tsx` | язык → код группы и «Вступить», подсказка; у `isAppOwner` без группы — «Создать группу» с названием (AC-2, 3). Пола и уровня нет |
| `features/onboarding/JoinPage.tsx` | «группа» вместо «зал» |
| `features/group/GroupPage.tsx`, `InviteCard.tsx` | перенос из `profile/InviteCard`: код, ссылка, «Скопировать», «Поделиться», QR. «Участники»: owner — «Сделать устазом» / «Снять роль устаза» / «Убрать», ustaz — «Убрать» у учеников, с подтверждением (AC-9). Настройки уроков — этап 2 |
| `features/more/MorePage.tsx` | «Язык», «Тема», «Выйти»; остальные пункты добавляются по этапам |
| `vite.config.ts` | manifest `name: 'Kazyk · Хифз'`, `short_name: 'Хифз'`, `description`, цвета «Бумаги»; Workbox — см. «Мусхаф» |
| `public/` | иконки из `reference/hifz/icon-*.png`; удалить `icon.svg` TopTeam (или заменить новой) |
| `.env.example` | обновить |

**Тесты БД — `supabase/tests/db.test.mjs` переписывается.** Старые проверки CrossFit удаляются; заглушки и `as()` остаются; добавляется `asAnon()`. Пользователи: `owner` (в `app_owners`), `ustaz`, `st1`, `st2`, `out`, а также `owner2` с группой 2 для изоляции групп.
- AC-46: после всех миграций `profiles`, `gyms`, `notifications` пусты; `to_regclass` всех снесённых таблиц и `wod_leaderboard` равен null; в `pg_proc` нет ни одной снесённой функции.
- `create_group`:
  - owner — код `^[A-Z2-9]{6}$` и умолчания 18:00 / 21:00 / 08:00 / 30;
  - ustaz, student и посторонний — `forbidden`;
  - второй раз у owner — `already_in_group`;
  - аноним — ошибка прав.
- `join_group`: неверный код → `invalid_invite_code`, членства нет; роль `student`; повтор в ту же группу — без ошибки; во вторую группу → `already_in_group`.
- `set_member_role`: owner делает устазом и снимает роль; ustaz, student и посторонний — `forbidden`; себя → `cannot_change_own_role`; роль `owner` → `invalid_role`.
- `remove_member`:
  - owner убирает ustaz;
  - ustaz убирает student;
  - ustaz не может убрать ustaz или owner — `forbidden`;
  - student и посторонний — `forbidden`;
  - себя → `cannot_change_own_role`.
- **RLS:**
  - посторонний не видит `gyms`, `gym_members` и чужие профили;
  - ученик видит свою строку членства и staff, но не `st2`;
  - ustaz видит всех участников группы;
  - owner2 не видит группу 1 (AC-20);
  - удалённый ученик теряет доступ к группе;
  - нельзя сменить себе `tg_id`;
  - можно сменить `lang` и `notify`;
  - `app_owners` не читается учеником и устазом.
- Роли из старых данных: вставить `gym_members` с ролью `athlete` до миграции нельзя (тест прогоняет все миграции), поэтому переименование проверяется отдельным прогоном. Тест применяет миграции до `…012`, вставляет зал и участников `athlete`/`coach`, применяет `…013` и проверяет `student`/`ustaz` и сохранность строк. Для этого `db.test.mjs` получает функцию «применить миграции до N».

**vitest:** `me.test.ts` (роли и `isStaff`), `theme.test.ts` (выбор `system` → `paper`/`night` по `matchMedia`; сохранение), `i18n.test.ts` (у ru и ky одинаковый набор ключей).

**e2e (qa):** удалить старые `e2e/tests/{smoke,qr-join,ios,team-results}`. Новый стенд: фейковая сессия, `profile.lang` вместо `sex`, подмена RPC. Проверки:
- `hifz/outsider.spec.ts`: AC-1, AC-35 (часть «без входа `/mushaf` → `/login`»), AC-47 (редиректы);
- `hifz/owner.spec.ts`: AC-2, 3, 9;
- `hifz/student.spec.ts`: AC-4, 5, 6.

**Проверка AC-47 в сборке:** `apps/web/scripts/check-dist.mjs` (npm `postbuild`) ищет в `dist/**/*.{js,html,css,webmanifest}` строки `WOD`, `лидерборд`, `XP` (как слово, `\bXP\b`) и `TopTeam` (исключение — `TopTeam07Bot`, см. вопрос 1). Совпадение — сборка падает.

### Этап 1 — Мусхаф и чтение ученика (объём L)
**AC:** 21, 22, 23, 24, 25 (страницы), 26, 27, 28, 29 (без «Выучено»), 31, 34, 35, 36 (настройки вида), 42 (чтения), 54 (часть: серия и всего считают оба вида).

**Миграция `20261217000014_hifz_reading.sql`:**
- `surahs` + 114 строк. Генерируются разовым скриптом `supabase/scripts/gen-surahs.mjs` из `reference/hifz/mushaf-data.js` (`surahs[i] = [name_ar, name_ru, start_page, ayahs]`); результат вставляется в миграцию литералом.
- `student_settings`, `week_pages`, `readings`, индексы, RLS.
- Время (внутренние, `stable`, revoke от authenticated):
  - `hifz_week_at(g, ts) → date`: воскресенье по Бишкеку; если `ts` раньше воскресного урока — предыдущее;
  - `hifz_part_start(g, w, part)`, `hifz_part_end(g, w, part)`: A — от `w + lesson_sun` до `(w+4) + lesson_thu`; B — от неё до `(w+7) + lesson_sun`, всё `at time zone 'Asia/Bishkek'`;
  - `hifz_current_part(g, ts)`;
  - `hifz_norm(goal, before_today, today date, start_date date, lesson_date date) → int` = `ceil(greatest(0, goal − before) / (lesson_date − greatest(today, start_date) + 1))`; при числе дней ≤ 0 — остаток (AC-28).
- `ensure_week`, `student_week`, `student_stats`, `sync_reps`. Правила `sync_reps` для `op='add', kind='page'`:
  - `at > now() + 5 мин` или `at < now() − 14 дн.` → `invalid_time` (AC-26);
  - `week ∉ {hifz_week_at(at − 5 мин), hifz_week_at(at + 5 мин)}` → `invalid_week`;
  - нет `week_pages` → `no_page`;
  - конфликт `(user_id, id)` → `dup`;
  - предыдущее неотменённое прочтение той же части ближе 300 мс → `too_fast` (дубль защиты AC-23);
  - `on_time = at <= hifz_part_end(...)` (AC-27).

  Для `op='undo'`: `week ≠ текущей` → `forbidden_past_week`; помечается последнее неотменённое прочтение части; повтор того же `id` → `dup`. Каждая операция — в своём `begin … exception`, ошибка одной не откатывает пакет.
- Серия (AC-31): различные `bishkek_date(read_at)` неотменённых `readings` (оба вида), подряд до сегодня; если сегодня пусто — до вчера. «Неделя вовремя» — `count(on_time) >= reps` и для A, и для B.

**Мусхаф** — как устроен, см. раздел ниже.

**Фронтенд:**

| Файл | Что сделать |
|---|---|
| `public/mushaf/mushaf-data.js` | побайтная копия reference |
| `public/fonts/UthmanicHafs.woff2` | шрифт листа, `@font-face` в `index.css` (`font-display: swap`) |
| `src/lib/mushaf.ts` | `MUSHAF_SHA256`, `loadMushaf()` (вставляет `<script src="/mushaf/mushaf-data.js?v=<sha8>">` один раз → `window.MUSHAF`), типы. Помощники: `surahOfPage`, `pageSurahs`, `juzOf` (JUZ из reference), `pageTitle`, `findWord`, `pagesOfRange(s, from, to)` (для этапа 4), `wrapPage` |
| `src/lib/hifz-week.ts` | чистые функции по Бишкеку: `weekAt`, `partBounds`, `currentPart`, `norm` (AC-28), `pace` и `paceChip` (`по плану` / `последний день` / `срок прошёл` / `✓ Готово`, как `pace()` в reference), `fmtLeft`, `nextPages` |
| `src/lib/offline-queue.ts` | очередь `localStorage['kz.queue.<uid>']`: `enqueue({id: crypto.randomUUID(), op, kind, week, part, goal, at})`. Сброс через `sync_reps` пачкой (дебаунс 400 мс, событие `online`, `visibilitychange`, интервал 15 с). Ответы `ok/dup` убирают операцию; `invalid_*` / `forbidden_*` убирают её и показывают тост. Сеть или 5xx — повтор с бэкоффом. `pendingCount()`, `pendingDelta(week, part \| goal)` |
| `src/lib/api/reading.ts` | `useStudentWeek(userId?)`, `useStudentStats(userId?)`, `useAddRep()` / `useUndoRep()` — оптимистично: счётчик = сервер + `pendingDelta`; защита 300 мс на клиенте |
| `src/components/mushaf/MushafSheet.tsx` | лист: перенос `buildPage` / `fitFramed` / `fitPage` / `mountPage` из app.js. Режимы «Как в мусхафе» и «Крупный текст», шрифт A−/A+, классы ошибок и подсветки, `onWordTap` |
| `src/components/mushaf/{GotoSheet,ViewSheet}.tsx` | переход к странице, к одному из 30 джузов, к 114 сурам с поиском; вид и шрифт |
| `src/components/ui/{PlusButton,ProgressRing,Chip,Toast}.tsx` | +1 ≥ 96px с кольцом, отмена ≥ 48px, вибрация и звук по `prefs`, Wake Lock |
| `features/reading/ReadingPage.tsx` (`/`) | карточки A/B, чип темпа, «До урока», «Неделя», лист текущей страницы, +1 и отмена, «Сегодня x/норма», «Осталось», «Не отправлено: n», пустое состояние AC-22. Тост «Мааша Аллах! Страница готова. Покажи устазу» |
| `features/reading/WeekView.tsx` + `WeekPage.tsx` (`/week`) | AC-29: шапка «Вс dd.mm → Вс dd.mm», кольцо `A+B / 2×цель`, лента 8 дней, карточки частей с чипом сдачи, «Активность», «Итоги», «Прошлые недели» (≤ 8). `WeekView` переиспользуется в карточке ученика (`readOnly`) |
| `features/mushaf/MushafPage.tsx` (`/mushaf`) | «Стр. p / 604», сура, джуз, стрелки и свайп, переход, последняя страница в `prefs` (AC-34) |
| `features/more/MorePage.tsx` | + «Вид и размер шрифта», «Не гасить экран», «Вибрация», «Звук нажатия» |
| `src/app/AppLayout.tsx` | после входа в простое браузера — `loadMushaf()` и `fetch` шрифта, чтобы сработал кеш |

**Тесты БД:**
- Функции времени при заданных `lesson_sun` / `lesson_thu` и фиксированных `ts`:
  - суббота 23:00 → неделя прошлого воскресенья;
  - воскресенье 17:59 → прошлая неделя, 18:00 → новая;
  - границы A и B.
- `hifz_norm` — все 4 примера AC-28: 10, 6, 6, остаток.
- `ensure_week`: +2 с переносом через 604 → 1 и 2; пропуск 3 недель; без строки → null.
- `sync_reps` (ученик):
  - добавление и повтор `id` → `dup`;
  - `at` +10 мин и −15 дн. → `invalid_time`;
  - нет страницы → `no_page`;
  - отмена прошлой недели → `forbidden_past_week`;
  - отмена идемпотентна;
  - пакет с одной плохой операцией применяет остальные;
  - `too_fast`;
  - прочтение A после конца A — `on_time = false`, но засчитано (AC-27).
- Запреты:
  - `sync_reps` от ustaz и owner → `forbidden` (AC-19);
  - от постороннего → `forbidden`;
  - от анонима → ошибка прав.
- `student_week` и `student_stats`:
  - ученик — свои;
  - ученик для `st2` → `forbidden` (AC-42);
  - ustaz — для своего ученика ✓, для ученика группы 2 → `forbidden` (AC-20);
  - посторонний → `forbidden`.
- RLS `readings`: `st1` не видит строки `st2`; посторонний видит 0; удалённый `st1` видит 0, после повторного вступления — снова свои (AC-45).
- `student_stats`: серия при вчерашнем прочтении и пустом сегодня; «Неделя вовремя».

**vitest:**
- `hifz-week.test.ts` — те же примеры, что в БД, плюс `paceChip` и `fmtLeft`;
- `offline-queue.test.ts` — порядок, дедуп по `id`, `pendingDelta`, повтор после сетевой ошибки, удаление после `invalid_time`;
- `mushaf.test.ts` — `wrapPage`, `juzOf`, `surahOfPage`, `pagesOfRange(67, 10, 20)` на реальных данных;
- `mushaf.integrity.test.ts` — SHA-256 `public/mushaf/mushaf-data.js` = `reference/hifz/mushaf-data.js` = `MUSHAF_SHA256` (AC-35).

**e2e (qa), `hifz/student.spec.ts`:**
- AC-21, 22, 23 (мгновенный рост, двойное нажатие), 24, 25 (офлайн через `context.setOffline`, «Не отправлено: n», после сети — один вызов, без дублей), 29, 34;
- AC-35: после первой загрузки офлайн лист открывается;
- 390px без горизонтального скролла.

### Этап 2 — Устаз: группа, ученики, назначения, сдача (объём M)
**AC:** 7, 8, 10, 11, 12, 13, 14, 15, 16, 16a, 19 (UI без +1), 30, 42, 43.

**Миграция `20261217000015_hifz_ustaz.sql`:**
- `update_group_settings` — сохраняет время и цель. Затем пересчитывает текущую неделю: `week_pages.reps` у учеников без личной цели и `readings.on_time` текущей недели (AC-8: прочтения не теряются).
- `group_students`, `assign_page` (AC-13: текущая неделя, `auto=false`, A=p, B=wrap(p+1)), `set_student_reps` (`student_settings` и `reps` текущей недели, AC-15).
- `set_part_verdict`:
  - правка разрешена, пока текущая неделя `≤ W+7` (AC-16);
  - после правки — пересчёт `W+1`, если строка есть и `auto` (AC-16a): «Не сдал» хотя бы у одной части → страницы W, иначе +2.

**Фронтенд:**

| Файл | Что сделать |
|---|---|
| `src/lib/api/group.ts` | `useGroupStudents`, `useAssignPage`, `useStudentReps`, `usePartVerdict`, `useGroupSettings` |
| `src/lib/students-sort.ts` | «Отстают первыми»: сначала без страницы (AC-11), затем по отставанию от нормы, затем по `count/reps`; «По имени» |
| `features/students/StudentsPage.tsx` (`/students`) | строки ≥ 64px по AC-10 (аватар, «Стр. A · B», «A n/цель» с полосой, «Сегодня x/норма», чип, ошибки, «К сдаче: k»), переключатель сортировки, «Назначить» |
| `features/students/StudentCard.tsx` (`/students/:id`) | `WeekView readOnly` + «Изменить страницу» (1–604, тост «Назначено: A — a · B — b»), «Цель ученика» (степпер 1–200 и «Как у группы»), «Ошибки (n)» (этап 3), блок «Сдача» A/B («Сдал» / «Не сдал», комментарий ≤ 300). Кнопки +1 нет. При открытии — `analytics_events` `student_card_open` (метрика 4 спеки) |
| `features/students/StudentMushafPage.tsx` (`/students/:id/page/:p`) | лист с ошибками ученика (этап 3) и кнопка «Сделать частью A этой недели для <имя>» (AC-14) |
| `features/group/GroupPage.tsx` | «Урок в воскресенье», «Урок в четверг», «Утреннее напоминание», степпер «Повторений на страницу» (AC-7) |
| `features/reading/WeekView.tsx` | чипы «Сдано устазу ✓» / «Не сдано» и комментарий |

**Тесты БД:**
- `update_group_settings`: staff ✓; student, посторонний и owner2 → `forbidden`; `reps` 0 или 201 → `invalid_reps`; после смены времени урока `on_time` пересчитан, число прочтений не изменилось.
- `assign_page`:
  - ustaz ✓ и номер 604 → B = 1;
  - student себе → `forbidden` (AC-30);
  - ustaz для ученика группы 2 → `forbidden`;
  - для ustaz-цели → `not_a_student`;
  - 0 или 605 → `invalid_page`;
  - прочтения текущей недели остались.
- `set_student_reps`: прошлые недели сохраняют старое `reps`; student → `forbidden`.
- `set_part_verdict`:
  - «Не сдал» у A → W+1 с теми же страницами;
  - смена на «Сдал» → снова +2;
  - ручное назначение W+1 не перезаписывается;
  - неделя W−2 → `verdict_closed`;
  - student и посторонний → `forbidden`.
- `group_students`: staff ✓; student и посторонний → `forbidden`; ученик без страницы — `assigned = false`.

**vitest:** `students-sort.test.ts`.

**e2e (qa), `hifz/ustaz.spec.ts`:**
- AC-7, 10, 11, 12, 13, 14, 15, 16, 16a;
- AC-42 у ученика: `/students` и `/group` → «Чтение»;
- AC-19: в карточке нет +1.

### Этап 3 — Ошибки и замечания (объём M)
**AC:** 17, 18, 32, 33, 40a (замечания на словах), 34 (ошибки на листе).

**Миграция `20261217000016_hifz_marks.sql`:**
- `word_marks`, RLS, `mark_word`, `set_mark_fixed`, `delete_mark`.
- `group_students` (`create or replace`) получает `open_marks`.
- Уведомления AC-40a ставит `mark_word`, когда staff создаёт метку или впервые пишет поверх метки ученика. При правке своей метки — нет. Условия: ученик — член группы, `notify = true`.
  - Текст ru: `✍️ Устаз оставил замечание: <name_ru> <s>:<a> — «<note>»`; пустая заметка → `— отмечено слово`.
  - Ky — с тем же смыслом, по `profiles.lang`.
  - Вспомогательная `notify_student(u, kind, text_ru, text_ky)` — внутренняя.

**Фронтенд:**

| Файл | Что сделать |
|---|---|
| `src/lib/api/marks.ts` | `useMarks(userId)`, `useMarkWord`, `useFixMark`, `useDeleteMark` |
| `src/components/mushaf/WordSheet.tsx` | слово крупно, «<сура> · s:a · Стр. p», поле «Заметка или замечание устаза» (ученик) / «Замечание устаза» (staff), «Отметить ошибку», «Исправлено» / «Вернуть», «Удалить» (у ученика — только на своих) |
| `src/components/mushaf/MushafSheet.tsx` | классы `mk` / `mk ok` по меткам, `hl` для подсветки слова |
| `features/errors/ErrorsPage.tsx` (`/errors`) | «К уроку · n» / «Исправлено · m», сортировка по странице, пометки «Устаз» и «Заучивание: …» (этап 4), переход в мусхаф с подсветкой (`/mushaf?p=&hl=`), галочка |
| `BottomNav` / `SideNav` | бейдж открытых ошибок на вкладке «Ошибки» |
| `features/students/StudentCard.tsx`, `StudentMushafPage.tsx` | «Ошибки (n)», список ошибок ученика, замечания на словах |

**Тесты БД:**
- Ученик:
  - отмечает своё слово;
  - правит свою заметку;
  - правит заметку устаза → `forbidden`;
  - ставит «Исправлено» на замечании устаза ✓;
  - удаляет замечание устаза → `forbidden`;
  - удаляет своё ✓.
- Устаз:
  - отмечает слово ученика → 1 уведомление `hifz_remark`, текст по шаблону;
  - правка → уведомлений по-прежнему 1;
  - пустая заметка → «отмечено слово»;
  - при `notify = false` уведомления нет;
  - удаляет метку ученика ✓.
- Запреты:
  - st1 для st2 → `forbidden`;
  - посторонний → `forbidden`;
  - ustaz группы 2 → `forbidden`;
  - неверный `word_key` → `invalid_word`.
- RLS: st1 не видит метки st2.

**vitest:** выборки и сортировка «Ошибок» (`lib/marks.ts`: `openCount`, сортировка по странице и ключу).

**e2e:** AC-17, 18 (ustaz), 32, 33 (student).

### Этап 4 — Заучивание (объём L)
**AC:** 49–61, 40a (общее замечание к фрагменту), решение 2 (вердикт в боте), 54.

**Миграция `20261217000017_hifz_goals.sql`:**
- `hifz_goals`, внешние ключи для `readings` и `word_marks`, RLS.
- `save_goal`, `delete_goal`, `set_goal_ready`, `set_goal_verdict`, `set_goal_note`.
- `sync_reps` (`create or replace`) — операции `kind='goal'`: только свой фрагмент, статус не `passed`; без проверки недели; `on_time` не используется.
- `student_stats` — `learned_ayahs` (`count(distinct (surah, generate_series(from,to)))` по `status='passed'`), `learned_surahs` (сура покрыта полностью = число её уникальных аятов равно `surahs.ayahs`), `passed_goals` (новые сверху) — AC-61.
- `group_students` — `ready_goals`.
- Проверки `save_goal`:
  - `p_to > surahs.ayahs` → `invalid_ayah` (detail = ayahs, сообщение «В суре <название> N аятов»);
  - `from > to` → `invalid_range`;
  - `due < bishkek_today()` или `> +60` → `invalid_due`;
  - при создании открытых (`active, ready, failed`) ≥ 10 → `too_many_goals`.
- Статусы:
  - «Готов к сдаче»: `active`/`failed` → `ready`;
  - «Ещё не готов»: `ready` → `failed`, если `verdict = 'failed'`, иначе `active`.
- Вердикт: `passed`/`failed` из любого открытого. Смена `passed` ↔ `failed` — пока `now() − verdict_at < 7 дн.`, иначе `goal_closed`.
- Уведомления: вердикт («✅ Устаз принял заучивание: <сура> <с>–<по>» / «❌ Заучивание не сдано: <сура> <с>–<по>. Повтори и сдай снова»), замечание к фрагменту — если раньше было пусто (AC-40a: «<сура> <с>–<по> — «<текст>»»).

**Фронтенд:**

| Файл | Что сделать |
|---|---|
| `src/lib/api/goals.ts` | `useGoals(userId)`, `useSaveGoal`, `useDeleteGoal`, `useGoalReady`, `useGoalVerdict`, `useGoalNote` |
| `src/lib/goals.ts` | `validateGoal(surah, from, to, due)` — те же правила и тексты, что в RPC; `defaultDue(group, now)` = ближайший урок; группировка по статусу |
| `features/hifz/GoalsPage.tsx` (`/hifz`) | «В работе» / «К сдаче» / «Сданные», строка по AC-49, пустое состояние, «Новая цель» |
| `features/hifz/GoalSheet.tsx` | сура (114, поиск по названию и номеру), «Аят с» / «Аят по», «Срок» (сегодня…+60, по умолчанию ближайший урок), «Повторений» (1–200, необязательно); правка и «Удалить цель <сура> <с>–<по>?» |
| `features/hifz/GoalPage.tsx` (`/hifz/:id`) | шапка, листы `pagesOfRange` со стрелками «Стр. p (1/2)», подсветка слов фрагмента и приглушение остального, +1 и отмена через очередь (`kind='goal'`), кольцо при `reps_target`, «Замечание устаза», «Готов к сдаче» / «Ещё не готов». У staff: «Сдал» / «Не сдал», «Замечание к заучиванию» (≤ 1000) и замечания на словах с `p_goal` |
| `features/students/StudentCard.tsx` | блок «Заучивание»: все фрагменты, «Задать фрагмент» (`GoalSheet` с `p_user`), правка и удаление несданных (AC-58) |
| `features/reading/WeekView.tsx` | «Выучено аятов», «Выучено сур», «Сданные фрагменты» |
| `features/errors/ErrorsPage.tsx` | пометка «Заучивание: <сура> <с>–<по>» |

**Тесты БД:**
- AC-51:
  - Аль-Мульк (67, 30 аятов): 10–20 ✓; 10–31 → `invalid_ayah`; 20–10 → `invalid_range`;
  - срок вчера → `invalid_due`;
  - при любой ошибке строк не прибавилось.
- AC-52: 11-й открытый → `too_many_goals`; сданный не считается.
- AC-56, AC-57:
  - ученик правит свой ✓;
  - ученик правит или удаляет фрагмент устаза → `forbidden`;
  - правит сданный → `goal_closed`;
  - удаление фрагмента удаляет его `readings`, а `word_marks.goal_id` становится null.
- AC-57:
  - ученик ставит вердикт → `forbidden`;
  - создаёт фрагмент для st2 → `forbidden`;
  - отмечает повторение в чужом фрагменте → `forbidden`;
  - читает чужие фрагменты → 0 строк.
- AC-58, 59, 60:
  - ustaz создаёт фрагмент (`by_ustaz`), правит и удаляет несданный;
  - вердикт `passed`: смена на `failed` в течение 7 дней ✓, при сдвинутом `verdict_at` на −8 дней → `goal_closed`;
  - уведомление о вердикте и о первом замечании; правка замечания — без нового уведомления;
  - ustaz группы 2 и посторонний → `forbidden`;
  - `sync_reps` goal от ustaz → `forbidden`.
- AC-54: повторения фрагмента не меняют `count` A/B в `student_week`, но входят в `total` и серию.
- AC-61: 1–15 и 10–30 → `learned_ayahs = 30`, `learned_surahs = 1`.

**vitest:** `goals.test.ts` — `validateGoal` (примеры AC-51), `defaultDue`, группировка; `mushaf.test.ts` — `pagesOfRange` для фрагментов на 1 и на 2 листах.

**e2e:** AC-49–53, 55–57 (student); 58, 59 (ustaz); 60 (outsider).

### Этап 5 — Напоминания и бот (объём M)
**AC:** 39, 39a, 40, 40a (доставка), 41, 36 («Напоминания»), 37 (бот на ky).

**Миграция `20261217000018_hifz_reminders.sql`:**
- Частичный уникальный индекс `notifications_hifz_once`.
- `hifz_reminders(p_now)`: по каждой группе и каждому **текущему** члену-`student` с `notify = true`.
  - **Утро** (`kind='hifz_morning'`, `ref=<дата>`): если `local_time ≥ morning_at` и `< 20:00`, страница назначена и текущая часть не набрала цель. Текст: «☀️ Сегодня: стр. <p> — <норма> раз. До урока <d> дн., прочитано <n>/<цель>» + строки «Заучивание: …» по фрагментам `active`.
  - **Вечер** (`hifz_evening`, `ref=<дата>`): `20:00 ≤ local_time < 22:00` и сегодня прочитано меньше нормы. Текст: «📖 Сегодня прочитано <x> из <норма>. Стр. <p>, осталось <r> до урока».
  - **Урок** (`hifz_lesson`, `ref=<week>:<part>`): `part_end − 2ч ≤ p_now < part_end` и (часть не набрала цель или есть фрагменты со статусом `active` — «В работе» — и `due_date = дата урока`). Фрагменты «Готов к сдаче» сообщения не вызывают (AC-40). Текст: «⏰ До урока 2 ч. Стр. <p>: <n>/<цель>» + «Заучивание: …».
  - Вставка — `on conflict do nothing`, повторный запуск ничего не дублирует (AC-41). Тексты ru/ky по `profiles.lang`.
- `claim_notifications`: `drop function` + `create`, добавлена колонка `lang`; права — только service.
- pg_cron (блок с проверкой расширения): `cron.schedule('hifz-reminders', '*/5 * * * *', 'select public.hifz_reminders()')`.

**Edge Functions:**
- `tg-webhook/index.ts`:
  - тексты без TopTeam, WOD и «зала»;
  - приветствие `/start` — по AC-41; язык — `profiles.lang` по `tg_id`, иначе ru;
  - `join_<КОД>`: «Жми кнопку — вступишь в группу»;
  - вход: «✅ Вход выполнен! Вернись в браузер — или открой Kazyk · Хифз прямо здесь»;
  - `/stop` и `/notify` — прежние, тексты на двух языках;
  - `?setup=1`: кнопка меню `Kazyk · Хифз`, описания команд.
- `notify-send/index.ts`: кнопка «Открыть Kazyk · Хифз» / ky по `lang`.

**Фронтенд:** `MorePage` — переключатель «Напоминания» (`profiles.notify`, по умолчанию вкл., только у ученика).

**Тесты БД** (`hifz_reminders` с фиксированным `p_now`, группа с известными временами):
- **AC-39:** утро 08:05 при цели 30, уроке через 3 дня и 0 прочитанных → текст содержит «стр. 64 — 10 раз»; второй вызов в тот же день — 0 новых; 07:55 — 0. Нет сообщения, если часть выполнена или страница не назначена. Есть строка «Заучивание», если есть фрагмент `active`.
- **AC-39a:** 20:05 при сегодня < нормы → 1; при выполненной норме → 0.
- **AC-40:** 2 ч до урока → 1, повтор → 0; при набранной цели и без фрагментов `active` к уроку → 0; фрагмент `ready` к уроку при набранной цели → 0.
- **AC-41:**
  - `notify = false` → 0 по всем видам;
  - ustaz и owner не получают;
  - удалённый из группы не получает (AC-45);
  - ученик с `lang='ky'` получает текст ky;
  - в текстах нет `TopTeam` и `WOD`.
- `claim_notifications` возвращает `lang`; authenticated → ошибка прав.

**vitest:** нет новой чистой логики. Норма уже покрыта, тексты бота проверяются в БД.

**e2e (qa):** AC-36 — переключатель «Напоминания» включён по умолчанию и сохраняется. Бот проверяется на проде после релиза — release ставит `hifz-reminders` в `cron.job` и делает `setup=1`.

### Этап 6 — Импорт, «Как пользоваться», приёмка дизайна и ky (объём M)
**AC:** 38, 36 (импорт, «Как пользоваться»), 62, 63, 64, 65, 37 (полнота ky), 47 (финальная проверка сборки).

**Миграция `20261217000019_hifz_import.sql`:** `import_legacy(p_data jsonb)` — только `student` для себя в своей группе.
- Если `p_data` не объект, или `events` не массив, или `marks` не объект → `invalid_file`, ничего не сохраняется.
- Размер `jsonb` > 5 МБ или events > 100 000 → `file_too_large`.
- `events {t,g,w}` → `readings`:
  - `id = md5(user_id || t || g || w)::uuid` — детерминированный, повторная загрузка не создаёт дублей;
  - `week_start = w`, если это воскресенье, иначе событие пропускается;
  - `on_time` по текущим временам группы;
  - без ограничения «14 дней».
- `marks {"s:a:w": {p,w,note,ok,t}}` → `word_marks` (author student), `on conflict do nothing`.
- `pw {week: {a,b}}` только для `week < текущей` → `week_pages` (`auto = true`, `reps` группы), `on conflict do nothing`. Текущая неделя, назначенная устазом, не меняется.
- Возвращает `{readings, marks, weeks}` фактически вставленных строк.

**Фронтенд:**

| Файл | Что сделать |
|---|---|
| `features/more/ImportButton.tsx` | выбор `hifz-backup-*.json`, `JSON.parse`, вызов RPC; тосты «Данные загружены: n прочтений, m ошибок» / «Неверный файл» |
| `features/guide/Stories.tsx` (+ `guide/stories.ts`) | перенос плеера сторис из `playStories` / `STORY` reference. Тексты — под серверную версию: без «Не потеряй свои записи», новая глава «Заучивание», ru и ky. Обе темы. При первом входе ученика показывается один раз (`prefs`) |
| `src/styles/index.css` | доводка палитр под AC-65 |
| `src/lib/i18n/ky.ts` | полнота: все ключи ru есть в ky (тест этапа 0) |
| `apps/web/scripts/check-dist.mjs` | финальная проверка: SHA мусхафа и запрещённые строки |

**Тесты БД:**
- импорт: успех, повтор — 0 новых строк;
- `{}` / `{"events": 1}` → `invalid_file` и 0 строк;
- `pw` текущей недели не перезаписывает назначение устаза;
- ustaz, owner и посторонний → `forbidden`.

**vitest:**
- `theme.contrast.test.ts`: парсит переменные обеих тем из `index.css` и считает контраст WCAG — текст к фону ≥ 4.5, `--ink` к `--sheet` ≥ 7, `--err` / `--ok` / `--hl` к фону и тексту ≥ 3, `--ink` на `--hl` ≥ 7. В «Бумаге» у `--sheet` R − B ≥ 20; нигде нет `#fff`; в «Ночи» яркость фонов ≤ 12 %;
- `import.test.ts` — разбор и проверка файла на клиенте.

**e2e (qa):**
- AC-38 с фикстурой `hifz-backup-test.json`;
- AC-62–65: вычисленные цвета ключевых элементов на `/`, `/mushaf`, `/hifz/:id`, `/errors`, `/students` в «Бумаге», «Ночи» и «Как в системе» (`emulateMedia({colorScheme})`): `theme-color` и отсутствие `rgb(255,255,255)` у фонов и текста; переключение без перезагрузки; сохранение после перезапуска;
- AC-37: вкладки ky «Окуу, Жаттоо, Мусхаф, Каталар, Дагы»;
- сторис открываются.

---

## Мусхаф: хранение, кеш, SHA-256 (AC-35)

- **Где.** `apps/web/public/mushaf/mushaf-data.js` и `apps/web/public/fonts/UthmanicHafs.woff2` — побайтные копии `reference/hifz/`. `public/` Vite копирует без обработки, поэтому побайтное равенство гарантировано и проверяемо.
- **Загрузка.** `lib/mushaf.ts` вставляет `<script src="/mushaf/mushaf-data.js?v=<первые 8 символов SHA>">` один раз и возвращает Promise с `window.MUSHAF`. Файл не входит в JS-бандл и не грузится на `/login`. Предзагрузка начинается после входа (в простое), потому что лист есть уже на главном экране ученика. Экраны с листом без входа недоступны (`RequireAuth`; AC-35 «/mushaf → /login»). Сам файл — публичный текст Quran.com, его закрытость не требуется.
- **Кеш PWA.** В `vite.config.ts` → `VitePWA({ workbox })`:
  - `globIgnores: ['mushaf/**', 'fonts/**']` — precache по умолчанию берёт `**/*.js`, а файл больше лимита 2 МБ;
  - `runtimeCaching`: `/\/mushaf\/mushaf-data\.js/` и `/\/fonts\/.*\.woff2$/` — `CacheFirst`, `cacheName: 'mushaf-<sha8>'` и `'fonts-v1'`, `expiration.maxEntries: 2`, `cacheableResponse: {statuses: [0, 200]}`.

  После первой загрузки лист и шрифт работают офлайн. Новая версия данных даёт новый `?v=` и новое имя кеша.
- **Cloudflare Pages.** `apps/web/public/_headers`: для `/mushaf/*` и `/fonts/*` — `Cache-Control: public, max-age=31536000, immutable`. Сжатие brotli Cloudflare делает сам.
- **SHA-256.**
  - `MUSHAF_SHA256` — константа в `lib/mushaf.ts`;
  - vitest `mushaf.integrity.test.ts` хеширует `public/mushaf/mushaf-data.js` и `../../reference/hifz/mushaf-data.js` (`node:crypto`) и сравнивает оба с константой;
  - `scripts/check-dist.mjs` (`postbuild`) хеширует `dist/mushaf/mushaf-data.js`.

  Падают и тест, и сборка в CI. **Условие:** `reference/hifz/` сейчас не в git (untracked) — его надо закоммитить в этапе 0 или 1, иначе тест в CI не найдёт эталон.
- **Сервер** текст не хранит: только `surahs`. Литерал из `gen-surahs.mjs` проверяется тестом БД: 114 строк, `sum(ayahs) = 6236`, Аль-Мульк — 30.

---

## Снос и выкатка: точный порядок

Подготовка (до финального PR):
1. Все этапы влиты в `feature/hifz`; полный прогон: тесты БД, lint, vitest, build, весь e2e; verifier подтвердил.
2. **Предполётная проверка прода — только чтение, с «да» человека.** Через Management API:
   - `select user_id from gym_members group by 1 having count(*) > 1` — должно быть пусто, иначе миграция 13 остановится (откат транзакции, прод не изменится);
   - `select jobname from cron.job`;
   - `select count(*) from auth.users`;
   - `select count(*) from notifications where sent_at is null`.
3. **Дамп** (решение 10). Делает человек или release с выданным паролем БД:
   `pg_dump "$DB_URL" --schema=public --schema=auth --no-owner -Fc -f ~/Backups/topteam/topteam-prod-<YYYYMMDD-HHMM>.dump`.
   Проверка: `pg_restore --list` не пуст, размер > 0. Путь и время — в отчёте release. Хранится вне git.

Выкатка:

4. **«Да» на мерж** `feature/hifz → main` — это деплой. `deploy-supabase` прогоняет тесты БД, миграции 13→19 (каждая в своей транзакции) и функции; `deploy-web` выкладывает фронтенд.
   - Миграции **не удаляют** `auth.users`, `profiles`, `gyms`, `gym_members`. Они сносят только таблицы и функции CrossFit (их данные — в дампе) и помечают недосланные старые уведомления.
   - Пока шаг 6 не выполнен, старые пользователи входят как «ученики» старого зала без страниц. Напоминаний им нет: AC-39/40 требуют назначенной страницы или фрагмента.
5. **Проверки после деплоя.**
   - `cron.job`: нет `topteam-daily-podium`, `topteam-close-weeks`, `topteam-streak-reminders`, `topteam-notify-today`, `topteam-nominations`; есть `hifz-reminders`, `topteam-notify-send`, `topteam-cleanup` (AC-46).
   - Вызвать `tg-webhook?setup=1` (кнопка меню и команды).
   - Открыть сайт: вход работает.
6. **Отдельное «да» на удаление данных.** Сначала `node --env-file=supabase/.env.deploy supabase/scripts/wipe-legacy.mjs` (пробный прогон, показывает счётчики), затем `… --confirm ayvhxjbhfypzixnuwshy`. Одна транзакция: notifications, login_requests, analytics_events, gym_members, gyms, profiles, auth.users. После — повторный пробный прогон показывает нули. Если «нет» — система продолжает работать (см. шаг 4).
7. **«Да» на владельца.** `set-owner.mjs <tg_id> --confirm`. Человек входит через Telegram и создаёт группу (AC-3), назначает устазов (AC-9).
8. Release: версия, CHANGELOG, тег (по своим воротам). Docs, video и publisher убирают устаревшие инструкции и видео.

---

## Тесты (сводка)

- **db.test.mjs** — переписывается в этапе 0 и дополняется на каждом этапе секцией `// ===== Этап N =====`.
  - В каждой секции проверяются **все роли**: owner, ustaz, student (свой и чужой ученик группы), посторонний, owner2 (другая группа), аноним (ошибка прав). Запрет атлету-ученику и постороннему — обязательно.
  - Для фиксированного времени используются функции с явным `p_now` / `ts` (`hifz_*`, `hifz_reminders`). RPC с `now()` тестируются так: время уроков группы подбирается относительно текущего момента, а `read_at` прочтений лежит в прошлых днях.
- **vitest:**
  - `hifz-week` (неделя, границы, норма AC-28, чипы);
  - `offline-queue`;
  - `mushaf` (помощники, `pagesOfRange`, SHA);
  - `goals` (валидация AC-51);
  - `students-sort`;
  - `marks`;
  - `theme` и контраст (AC-62–65 на токенах);
  - `i18n` (одинаковые ключи ru и ky);
  - `import`;
  - `me`.
- **e2e (qa):** `e2e/tests/hifz/{student,ustaz,owner,outsider}.spec.ts`, стенд с подменой RPC. Распределение — по этапам выше. Финальный прогон всего набора перед релизом.

## Покрытие критериев приёмки

| AC | Этап | Где проверяется |
|---|---|---|
| 1, 2, 3, 4, 5 | 0 | db: `create_group` / `join_group`; e2e: owner, student, outsider |
| 6 | 0 (+3 бейдж) | e2e: навигация по ролям |
| 7, 8 | 2 | db: `update_group_settings`; e2e: ustaz |
| 9 | 0 | db: `set_member_role` / `remove_member`; e2e: owner |
| 10, 11, 12 | 2 (+3, +4) | db: `group_students`; vitest: `students-sort`; e2e |
| 13, 14, 15 | 2 | db: `assign_page` / `set_student_reps`; e2e |
| 16, 16a | 2 | db: `set_part_verdict` + `ensure_week`; e2e |
| 17, 18 | 3 | db: `mark_word`; e2e: ustaz |
| 19 | 1–2 | db: `sync_reps` от ustaz → forbidden; e2e: нет +1 |
| 20 | 0–4 | db: owner2 / ustaz группы 2 → forbidden или пусто |
| 21–28 | 1 | db: `sync_reps`, `hifz_*`; vitest: `hifz-week`, `offline-queue`; e2e |
| 29, 31 | 1 (+4) | db: `student_stats`; e2e |
| 30 | 2 | db: `assign_page` / `set_student_reps` от student → forbidden |
| 32, 33 | 3 | db; vitest: `marks`; e2e |
| 34 | 1 (+3) | e2e: мусхаф |
| 35 | 1 | vitest: SHA; `postbuild`; e2e: офлайн и редирект |
| 36 | 1, 5, 6 | e2e: «Ещё» |
| 37 | 0, 5, 6 | db: текст ky; vitest: i18n; e2e: вкладки ky |
| 38 | 6 | db: `import_legacy`; e2e |
| 39, 39a, 40, 41 | 5 | db: `hifz_reminders` |
| 40a | 3, 4 (+5 доставка) | db: уведомления |
| 42, 43, 44 | 0–6 | db: запреты в каждой секции; e2e: redirects |
| 45 | 0 (+1, 5) | db: удалённый ученик и RLS / напоминания |
| 46 | 0 | db: таблицы, функции и пустые таблицы; release: `cron.job` |
| 47 | 0, 6 | e2e: редиректы; `check-dist.mjs` |
| 48 | 0 | git: файлов нет; правка CLAUDE.md — человеком |
| 49–61 | 4 | db; vitest: `goals`; e2e |
| 62–65 | 0 (база), 6 (приёмка) | vitest: контраст; e2e: вычисленные цвета |

## Риски

- **Данные прода.** Миграция 13 сносит таблицы CrossFit — их данные только в дампе. Пользователей удаляет только `wipe-legacy.mjs` после отдельного «да». Без дампа (шаг 3) мерж не делать.
- **Дубли членства в проде.** `gym_members_one_group` упадёт, если человек состоит в двух залах. Это ловит предполётная проверка; транзакция откатится без вреда.
- **Окно между деплоями.** `deploy-web` и `deploy-supabase` идут параллельно, и несколько минут новый фронтенд может обращаться к старой схеме. Допустимо, стоит выкатывать в тихое время (не перед уроком).
- **Объём `readings`.** Одна строка на нажатие: около 60 в день на ученика, 50 учеников → ~1 млн строк и ~200 МБ в год при лимите бесплатного Supabase 500 МБ. Пока терпимо. Позже — свёртка недель старше N в агрегаты (отдельной задачей в хабе).
- **Производительность.** `group_students` и `student_week` — по одному RPC на экран, агрегаты по индексам `readings_week_idx` и `word_marks_open_idx`. Нельзя запрашивать `readings` построчно во фронтенде. Список учеников обновляется не чаще раза в 30 с (`staleTime`).
- **Безопасность.**
  - Все RPC `security definer` проверяют роль до любого обращения к данным и отвечают одинаковым `forbidden`, чтобы посторонний не узнал, есть ли группа или ученик.
  - `can_read_student` — единственная точка RLS.
  - `ensure_week` и `hifz_reminders` недоступны `authenticated`.
  - Клиентский `id` прочтения связан с `user_id` (составной PK), чужой `id` не перехватить.
  - Время нажатия клиентское: подделка ограничена окном −14 дн. / +5 мин и ничего не даёт, кроме своих же счётчиков.
- **cron.** `hifz-reminders` запускается каждые 5 минут и идемпотентен благодаря уникальному индексу. Если cron пропустил запуски, утреннее напоминание придёт позже, но до 20:00; ночью — нет.
- **Мусхаф.** Первое открытие скачивает около 2.6 МБ (brotli — меньше) по мобильной сети. Предзагрузка идёт только после входа. Если `reference/hifz` не закоммитить, тест SHA в CI сломается.
- **Telegram Mini App.** `setHeaderColor` в старых клиентах может не работать — вызовы обёрнуты в try, как сейчас.
- **Религиозное содержание.** Текст мусхафа не меняется (SHA). Тексты сторис описывают только работу приложения. Советы о методике заучивания агенты не сочиняют. Если они понадобятся — пометка «требует проверки устазом» (аналог правила «⚠ ТРЕБУЕТ ПРОВЕРКИ ТРЕНЕРОМ» из CLAUDE.md). Здоровья и безопасности в смысле CLAUDE.md фича не касается.

## Вопросы к человеку

Начинать этап 0 эти вопросы не мешают. Ответы нужны до этапа 6 или до релиза.
1. **AC-47 и имя бота.** Бот остаётся @TopTeam07Bot (решение 1), поэтому строка `TopTeam07Bot` неизбежно есть в собранном фронтенде (ссылки входа и приглашения). Предлагаю считать её исключением в проверке «нет строки TopTeam». Согласны?
2. **Аноним и `not_authenticated` (AC-44).** По правилу CLAUDE.md RPC закрыты для `anon` грантом, поэтому аноним получает ошибку прав (42501), а не текст `not_authenticated`. Предлагаю считать это выполнением AC-44.
3. **Дамп.** Кто снимает `pg_dump` (нужен пароль БД или строка подключения), куда положить файл (предлагаю `~/Backups/topteam/`) и сколько хранить?
4. **Владелец.** Нужен Telegram id аккаунта владельца для `set-owner.mjs`, его можно назвать в момент шага 7. Скрипт работает и до первого входа.
5. **Номинации.** `nominations` и `nomination_types` в списке спеки не названы, но это CrossFit. План сносит их вместе с остальным (AC-46 «и т. д.»). Подтвердите.

## Что обновить после переделки

- **CLAUDE.md** (правит или одобряет человек, AC-48):
  - описание продукта и экраны;
  - таблица ролей owner / ustaz / student / посторонний;
  - `has_gym_role(gym, array['ustaz','owner'])`;
  - структура `features/` и `lib/`;
  - убрать coach-assistant, `publish-day.mjs` и исключение «агент публикует программу дня»;
  - стенд e2e: вместо «у профиля должен быть sex» — `lang` и роль;
  - правило о религиозных текстах вместо или рядом с правилом о здоровье.
- **docs/04-architecture.md** — новая схема, RPC, кроны. `docs/00-brief.md`…`03-design.md` — пометить как исторические или переписать (pm/docs).
- **`.claude/agents/`:**
  - удалить `coach-assistant.md`;
  - в `architect.md`, `developer.md`, `reviewer.md`, `qa.md`, `verifier.md` заменить роли athlete/coach на student/ustaz, «зал» — на «группу», убрать примеры WOD;
  - `docs.md` — гайды `docs/user-guide/{student,ustaz,owner}.md`;
  - `video-scriptwriter.md`, `video-producer.md`, `publisher.md` — бренд «Kazyk · Хифз», старые сценарии `videos/scenarios/*` и `videos/registry.json` вывести из оборота.
- **`.claude/skills/pipeline/SKILL.md`** — убрать coach-assistant.
- **Прочее:** `apps/web/.env.example`, `e2e/README.md`.
- **Память пользователя** «Daily program from photo» устарела — сказать человеку (агенты её не правят).

## Порядок работы

1. **Этап 0.** Ветка `feature/hifz-s0-reset`.
   - Закоммитить `reference/hifz/`.
   - Миграция 13 и переписанный `db.test.mjs`, включая прогон «до 012 → данные → 013»: тесты БД зелёные.
   - Скрипты wipe и set-owner (пробный прогон по умолчанию), удалить `publish-day.mjs` и `coach-assistant.md`.
   - Снос фронтенда CrossFit, темы, i18n, роли, guards, онбординг, группа (участники), «Ещё» (язык, тема, выход), `check-dist.mjs`.
   - Зелёные: lint, vitest, build (`postbuild` без запрещённых строк, кроме исключения из вопроса 1).
2. **Этап 1.** Ветка `feature/hifz-s1-reading`.
   - Миграция 14 (`surahs` через `gen-surahs.mjs`, недели, `readings`, `sync_reps`, `student_week`, `student_stats`): тесты БД зелёные.
   - `mushaf.ts`, `hifz-week.ts`, `offline-queue.ts` с vitest; SHA-тест зелёный.
   - Лист, «Чтение», «Неделя», «Мусхаф», настройки вида, Workbox: lint, vitest, build зелёные; ручная проверка офлайна в `vite preview`.
3. **Этап 2.** Ветка `feature/hifz-s2-ustaz`. Миграция 15 и тесты БД → «Ученики», карточка, страница ученика, настройки группы, сдача → все проверки зелёные.
4. **Этап 3.** Ветка `feature/hifz-s3-marks`. Миграция 16 и тесты БД (включая уведомления) → `WordSheet`, «Ошибки», бейдж, ошибки в карточке → зелёные.
5. **Этап 4.** Ветка `feature/hifz-s4-goals`. Миграция 17 и тесты БД (AC-51…61) → «Заучивание», фрагмент, блок в карточке, итоги → зелёные.
6. **Этап 5.** Ветка `feature/hifz-s5-reminders`. Миграция 18 и тесты `hifz_reminders` / `claim_notifications` → `tg-webhook`, `notify-send` (`deno check`, если доступен), переключатель «Напоминания» → зелёные.
7. **Этап 6.** Ветка `feature/hifz-s6-polish`. Миграция 19 и тесты импорта → импорт, сторис, контрастные тесты, полнота ky, финальный `check-dist` → зелёные. Затем полный e2e (qa) и verifier.
8. **Релиз.** PR `feature/hifz → main` по разделу «Снос и выкатка»: предполётная проверка → дамп → «да» на мерж → проверки после деплоя → отдельное «да» на wipe → «да» на владельца.

После каждого этапа: developer ✓✓ (verifier) → reviewer (≤ 3 итерации) → qa по AC этапа → мерж в `feature/hifz` по указанию человека. Ворота `main` — только на шаге 8.
