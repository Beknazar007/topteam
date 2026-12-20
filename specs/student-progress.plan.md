# План: Прогресс ученика за период и план страниц до Орозо
Спека: specs/student-progress.md · Ветка: feature/student-progress · Задача: https://github.com/Beknazar007/projects-hub/issues/19

## Решение
**Этап 1.** Один security-definer RPC `student_progress(p_user, p_from, p_to)` отдаёт плитки, данные графика по дням и (только себе, устазу и владельцу) «Задания за период». Право — «вызывающий состоит в той же группе, что и ученик». Расчёт — во внутренней `hifz_student_progress(..., p_now, p_full)`: время передаётся параметром, как в `hifz_group_progress`, поэтому тесты идут на фиксированных датах. Режим «только цифры» собирает ответ из другого набора ключей, а не вырезает поля из полного: так в ответ одногруппнику ничего не утечёт. RLS таблиц не меняется. «Больше всех / Меньше всех» считается во фронтенде: параметр `order` в `sortRows` / `sortLesson` и новое поле `progressOrder` в `kz.prefs`. `group_progress` теперь отдаёт `user_id` всем участникам: строка ведёт на `/progress/:id` (AC-2).

**Этап 1b** (раздел «Этап 1b» ниже). Вид «Недели» в «Прогрессе группы» и три статуса части. Момент «дошёл» считает одна оконная выборка `hifz_part_reach`; её используют и «Итог части», и новый RPC `group_progress_week`.

**Этап 2.** План хранит только метаданные: название, первую неделю, необязательную дату «До», время напоминания. Страницы недель он **не хранит**. Страница любой недели плана — та же цепочка группы, что в `ensure_group_week`. Поправки будущих недель лежат в отдельной таблице `group_week_overrides` (неделя → `page` с номером A или `repeat`). Это свойство цепочки группы, а не плана, поэтому после удаления плана поправки остаются (AC-28). Шаг цепочки («+2», «повтор» или «своя страница») вынесен в одну функцию `hifz_group_step`. Её вызывают и `ensure_group_week` (запись прошлых и текущей недель), и чистый расчёт плана `hifz_plan_parts` (будущее, без записи). Поэтому расчёт и материализация не расходятся, а «Изменить для всех» на текущей неделе сам сдвигает все будущие недели без поправок (AC-23). Цифры r, P, s, N считает `hifz_plan_state(plan, p_now, viewer)` одной выборкой прочтений по группе (индекс `readings_gym_part_idx` уже есть). Отсюда берут данные экран `/plan`, ежедневное напоминание и недельный отчёт в чат.

**Отброшено:**
- (а) Записывать будущие недели прямо в `group_week_pages`. «Повтор» превратился бы в абсолютный номер и перестал бы сдвигаться после «Изменить для всех». Кроме того, сломался бы инвариант «будущие недели не записаны»: на нём стоят тесты и бэкфилл `ensure_week`.
- (б) Хранить расписание у плана. Получились бы две правды о странице недели (AC-23 запрещает).
- (в) Считать предпросмотр плана во фронтенде. Это вторая копия цепочки. Вместо неё — RPC `group_plan_preview`.
- (г) Ослабить RLS `readings` для одногруппников.

## Решения architect (неясности спеки)
1. **Две миграции — по одной на этап** (`…027_student_progress.sql`, `…028_group_plan.sql`). Это отступление от правила «одна миграция на фичу». Причина: спека требует отдельный релиз каждого этапа, и этап 1 можно выпустить без этапа 2. Обе миграции — в одной ветке, как просил человек. Этап 1b — третья миграция `…029` (см. раздел «Этап 1b»).
2. **Метрика охвата этапа 1** пишется в новую таблицу `student_progress_views (viewer_id, student_id, gym_id, day)`, одна строка на (кто, кого, день). `progress_views` (группа) не трогаем: у неё PK `(user_id, day)`, а менять PK на проде — лишний риск.
3. **График.** Сервер всегда отдаёт ряд по дням (`chart: [{date, page, goal}]`). Недели по 7 дней от «С» (период > 31 дня) собирает чистая функция `bucketChart` во фронтенде (vitest).
4. **Блок «План группы» на `/progress/:id` (AC-31)** берёт цифры из `group_plan` (строка ученика по `user_id`). `student_progress` в этапе 2 не меняется.
5. **`user_id` в ответах ученику** (`group_progress`, `group_plan`) теперь есть: AC-2 и AC-24 требуют перехода на `/progress/<id>`. UUID без RLS-доступа ничего не открывает. `tg_id`, username и страницы по-прежнему не отдаются.
6. **Поправка недели — свойство группы.** Она живёт в `group_week_overrides`, не зависит от плана и после удаления плана остаётся (AC-28). «Как по плану» удаляет строку поправки. Поправку можно поставить только на неделю позже текущей (`week_closed`) и не дальше 53 недель вперёд (`range_too_long`).
7. **Метки «Повтор» и «Изменено»** берутся только из `group_week_overrides`. «Изменить для всех» на текущей неделе меткой не помечается.
8. **«Прочитана учеником» (r).** Сравниваем номер страницы части у ученика (`week_pages.page_a` / `page_b`) со страницей группы этой части. Флаг `personal` для этого не используем: так верно считаются и импортированные недели, и совпавшая «своя» страница. **«Сдана» (s)** — части плана с `week_start ≤ текущей недели` (отметку можно поставить и до урока), с тем же условием совпадения страницы.
9. **Недели на `/plan`.** С датой — все недели, где хотя бы одна часть входит в план. Часть после «До» в последней неделе помечается «после dd.mm, не в плане». Неделя, где в план не входит ни одна часть (14.02 в примере AC-22), не показывается. Без даты — недели от первой недели плана до текущей + 8 следующих и `more_after: true`. **X** (осталось недель) — недели плана, где не все части плана уже сданы на уроке. По AC-33 это 5 на Пн 11.01.
10. **Действующий план** = `deleted_at is null and (due_date is null or due_date >= bishkek_date(p_now))`. **Завершённый** — `due_date < сегодня`; он виден на `/plan` ещё 90 дней. «Удалить план» — мягкое удаление (`deleted_at`): строка остаётся для метрики спеки.
11. **`update_group_plan`** не принимает первую неделю и страницу, поэтому код `plan_started` не нужен: интерфейс эти поля в правке не показывает (AC-27). Правка — полная замена: название, «До» (null = «Дата пока неизвестна»), время.
12. **Время напоминания** — с 05:00 до 21:00, иначе `invalid_time` (ru «Время — с 05:00 до 21:00»). Ночью сообщение мешает, а позже 21:00 окно в 3 часа перешло бы за полночь.
13. **Отчёт в Telegram-группу** — только на кыргызском, как весь chat-report (решение 5 той спеки). Имена — **упоминания** `tg://user?id` через существующий `mention()` (решение человека 13, 2026-12-19; было «без упоминаний»); без `tg_id` — просто имя. В payload у ученика `{name, tg_id}`. Отчёта нет, если P = 0 (ещё не сдана ни одна часть плана): строка `skipped / no_parts`. Окно — Вс 23:59 … Пн 00:15, `expires_at = 00:15`.
14. **Тексты бота о плане** собираются в SQL на ru и ky, как утренние напоминания в `hifz_reminders`. ky пишет developer. ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ (AC-44): формулировки AC-27, AC-32, AC-33, AC-37.
15. **Порядок «Прогресса группы» в `kz.prefs`** — поле `progressOrder: 'least' | 'most'`, по умолчанию и при неизвестном значении — `'least'` (AC-2c).
16. **Свои даты (AC-7)** хранятся в `sessionStorage['kz.period']` (`{preset, from, to}`): «до конца сессии», общие для своего и чужого прогресса.

## Модель данных и миграции

### Миграция этапа 1: `supabase/migrations/20261219000027_student_progress.sql`
Только добавляет объекты и заменяет тело `hifz_group_progress`. Данные прода не меняет.
- **Таблица** `student_progress_views (viewer_id uuid references profiles on delete cascade, student_id uuid references profiles on delete cascade, gym_id uuid references gyms on delete cascade, day date not null, primary key (viewer_id, student_id, day))`. RLS включена, политик нет, `revoke all … from anon, authenticated`.
- **`hifz_group_progress`** — копия тела из `…026`. Единственное изменение: `user_id` в строке ученика отдаётся всегда, условие `p_staff` для `user_id` убрано (AC-2, меняет GP-17). Сигнатура и гранты прежние.
- **`hifz_student_progress(g uuid, u uuid, p_from date, p_to date, p_now timestamptz, p_full boolean, p_me boolean) returns jsonb`** — внутренняя, `revoke … from public, anon, authenticated`.
- **`student_progress(p_user uuid, p_from date, p_to date) returns jsonb`** — публичная.

Индексов не добавляем. Прочтения ученика за период берём по `readings_time_idx (user_id, read_at)` с границами `read_at >= (p_from::timestamp) at time zone 'Asia/Bishkek'` и `< ((p_to + 1)::timestamp) at time zone 'Asia/Bishkek'`, а не через `bishkek_date(read_at) between`: иначе индекс не работает. Недели ученика — `week_pages` по PK.

Ручной откат этапа 1:
```sql
drop function if exists public.student_progress(uuid, date, date);
drop function if exists public.hifz_student_progress(uuid, uuid, date, date, timestamptz, boolean, boolean);
drop table if exists public.student_progress_views;
-- hifz_group_progress: повторно выполнить определение из 20261217000026_group_progress_totals.sql
```

#### Логика `hifz_student_progress`
1. `today := bishkek_date(p_now)`. Проверки по порядку (AC-7):
   - `p_from`/`p_to` null или `p_from > p_to` → `invalid_range`;
   - `p_to > today` → `invalid_range`;
   - `p_to - p_from + 1 > 366` или `p_from < today - 366` → `range_too_long`.
2. `t0 := p_from::timestamp at time zone 'Asia/Bishkek'`, `t1 := (p_to + 1)::timestamp at time zone 'Asia/Bishkek'`.
3. **Прочтения:** `readings where user_id = u and gym_id = g and undone_at is null and read_at >= t0 and read_at < t1`.
   - `page_reads` = count с `kind = 'page'`, `goal_reads` = count с `kind = 'goal'`;
   - `days_read` = число разных `bishkek_date(read_at)`, `days_total = p_to - p_from + 1`;
   - `chart` = `generate_series(p_from, p_to)` left join агрегата по дню → `[{date, page, goal}]`.
4. **Части периода (AC-8, AC-12):** `week_pages wp where gym_id = g and user_id = u and week_start between p_from - 7 and p_to` × части `A`/`B`, где `e := hifz_part_end(g, wp.week_start, part)`, `bishkek_date(e) between p_from and p_to` и `e <= p_now`. Для каждой части:
   - `count` = неотменённые прочтения части (все, как в «Чтении»);
   - `on_time_cnt` = из них с `on_time`;
   - `vovremya := on_time_cnt >= wp.reps`;
   - `passed` = `a_passed` / `b_passed`;
   - страница = `page_a` / `page_b`.

   Плитки: `parts_total` y, `parts_on_time` x, `parts_passed` s.
5. **Новые аяты:**
   - `passed := hifz_goals where gym_id = g and user_id = u and status = 'passed' and verdict_at is not null`;
   - аяты периода — distinct `(surah, a)` из `generate_series(ayah_from, ayah_to)` при `bishkek_date(verdict_at) between p_from and p_to`;
   - минус аяты, покрытые «Сдал» с `bishkek_date(verdict_at) < p_from`;
   - пример спеки (1–15 до, 10–30 в период → 15) — тест.
6. **Ошибки:** `marks_new` = `word_marks where gym_id = g and user_id = u and bishkek_date(created_at) between p_from and p_to`; `marks_fixed` = то же с `fixed and bishkek_date(fixed_at) between …`.
7. **Ответ.** Базовые ключи (видны всем):
   ```json
   { "name": "...", "me": false, "full": false, "from": "2026-12-13", "to": "2026-12-19", "today": "2026-12-19",
     "server_now": 0, "days_total": 7, "page_reads": 21, "goal_reads": 3, "days_read": 3,
     "parts_total": 2, "parts_on_time": 1, "parts_passed": 1, "new_ayahs": 15, "marks_new": 2, "marks_fixed": 1,
     "chart": [{"date": "2026-12-13", "page": 6, "goal": 0}] }
   ```
   При `p_full` добавляется `tasks`:
   ```json
   { "parts": [{"week": "...", "part": "A", "lesson_at": 0, "page": 64, "reps": 30, "count": 30, "on_time": true,
                "passed": true, "comment": "..."}],
     "goals": [{"id": "...", "surah": 67, "surah_name": "...", "ayah_from": 1, "ayah_to": 10, "due_date": "...",
                "status": "active", "count": 12}] }
   ```
   - parts — новые сверху, по `lesson_at desc`;
   - goals — `hifz_goals where due_date between p_from and p_to`, по `due_date desc`, `count` = неотменённые повторения фрагмента (за всё время, как `hifz_goal_json`).

   Ответ собирается двумя разными `jsonb_build_object`: базовый и `base || jsonb_build_object('tasks', …)`. `tg_id`, `username`, `avatar`, `user_id` в ответе нет никогда.

#### `student_progress(p_user, p_from, p_to)`
1. `auth.uid() is null` → `not_authenticated`.
2. `select gym_id, role into g, v_role from gym_members where user_id = p_user`. Если `g is null` или нет `gym_members(gym_id = g, user_id = auth.uid())` → `forbidden`. Одинаково для несуществующего ученика, чужой группы, постороннего и удалённого.
3. `v_role <> 'student'` → `not_a_student` (AC-16).
4. `perform ensure_week(g, p_user, hifz_week_at(g, now()))` — бэкфилл прошлых недель, как в `student_stats`.
5. `insert into student_progress_views … on conflict do nothing`.
6. `return hifz_student_progress(g, p_user, p_from, p_to, now(), p_user = auth.uid() or is_group_staff(g), p_user = auth.uid())`.

### Миграция этапа 2: `supabase/migrations/20261219000028_group_plan.sql`
Добавляет таблицы, колонку и функции. Заменяет тела `ensure_group_week`, `claim_notifications` и ограничение `chat_reports.kind`. Данные прода не меняет: новая колонка с default, старое ограничение расширяется. Пока у группы нет поправок, поведение `ensure_group_week` прежнее: шаг «+2», как раньше.

**Таблицы:**
```sql
create table public.group_plans (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms on delete cascade,
  title       text not null check (char_length(btrim(title)) between 2 and 80),
  start_week  date not null check (extract(dow from start_week) = 0),
  due_date    date,                                   -- null = «Дата пока неизвестна»
  remind_at   time not null default '13:00' check (remind_at between '05:00' and '21:00'),
  created_by  uuid references public.profiles on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index group_plans_gym_idx on public.group_plans (gym_id, created_at desc) where deleted_at is null;

create table public.group_week_overrides (
  gym_id     uuid not null references public.gyms on delete cascade,
  week_start date not null check (extract(dow from week_start) = 0),
  kind       text not null check (kind in ('page', 'repeat')),
  page_a     int check (page_a between 1 and 604),
  check ((kind = 'page') = (page_a is not null)),
  set_by     uuid references public.profiles on delete set null,
  set_at     timestamptz not null default now(),
  primary key (gym_id, week_start)
);

alter table public.profiles add column if not exists notify_plan boolean not null default true;
grant update (notify_plan) on public.profiles to authenticated;   -- как notify: ученик правит себе (RLS «правлю себя»)

alter table public.chat_reports drop constraint if exists chat_reports_kind_check;
alter table public.chat_reports add constraint chat_reports_kind_check check (kind in ('daily', 'lesson', 'plan'));

create unique index if not exists notifications_plan_once on public.notifications (user_id, kind, ref)
  where kind in ('hifz_plan_new', 'hifz_plan_due', 'hifz_plan_day');
```
**RLS:**
- `group_plans` и `group_week_overrides`: `enable row level security`, `revoke all from anon`, `revoke insert, update, delete from authenticated`, `grant select to authenticated`;
- политика `for select to authenticated using (is_gym_member(gym_id))` (AC-41: прямой select — только участникам).

Запись — только RPC.

**Функции цепочки (внутренние, `revoke … from public, anon, authenticated`):**
- `hifz_group_step(g uuid, w date, prev_a int) returns table (page_a int, kind text, set_by uuid)`. Поправка недели `w` из `group_week_overrides`:
  - `page` → её `page_a`;
  - `repeat` → `prev_a`;
  - нет поправки → `((prev_a + 1) % 604) + 1` (то же, что `((prev_a + 2 - 1) % 604) + 1`).
- `ensure_group_week(g, w)` — тело как в `…023`. Отличие: в цикле `r.page_a := step.page_a`, `r.auto := step.kind is null`, `r.set_by := step.set_by` вместо фиксированного «+2». Запись по-прежнему только при `r.week_start <= cur`. Предохранитель на 520 итераций оставить.
- `hifz_plan_parts(g uuid, p_start date, p_start_page int, p_until date) returns table (week_start date, part text, page int, override text, part_end timestamptz)` — **чистая, без записи**:
  - старт: `p_start_page`, если задан (предпросмотр или правка страницы текущей недели); иначе строка `group_week_pages` недели `p_start`; иначе последняя строка `< p_start` и шаги `hifz_group_step` до `p_start`;
  - дальше по неделям до `p_until` (не больше 60 недель): если в `group_week_pages` есть строка недели — она, иначе `hifz_group_step` от предыдущей;
  - на неделю две строки: A (`page_a`) и B (`page_a % 604 + 1`), `part_end = hifz_part_end(g, w, part)`;
  - страницы группы нет ни на старте, ни раньше → пусто.

**Расчёт плана (внутренняя):**
`hifz_plan_state(p_plan group_plans, p_now timestamptz, p_viewer uuid) returns jsonb`:
- `cur_w := hifz_week_at(g, p_now)`, `today := bishkek_date(p_now)`;
- `until`: при `due_date` — неделя, где лежит `due_date` (`due - dow(due)`), иначе `cur_w + 56` (8 следующих недель, AC-24);
- `in_plan := due_date is null or part_end <= (due_date + time '23:59') at time zone 'Asia/Bishkek'`;
- `passed := in_plan and part_end <= p_now`;
- `P` = distinct `page` по `passed`; `N` = distinct `page` по `in_plan` (только при дате); `first` = страница A первой недели; `last` = max по порядку частей `in_plan` (только при дате); `last_passed` — страница последней `passed` части;
- `W` = число недель хотя бы с одной `in_plan` частью; `X` = недели с хотя бы одной `in_plan and not passed` частью;
- **по ученикам** (текущие `gym_members.role = 'student'`), одной выборкой:
  ```sql
  with pp as (select * from parts where in_plan and week_start <= cur_w),
       rd as (select user_id, week_start, part, count(*) n from readings
              where gym_id = g and kind = 'page' and undone_at is null and week_start between p_plan.start_week and cur_w
              group by 1, 2, 3)
  select st.user_id, st.name,
         count(distinct pp.page) filter (where pp.passed and wpage = pp.page and coalesce(rd.n, 0) >= wp.reps) r,
         count(distinct pp.page) filter (where wpage = pp.page and vpassed) s
  from st cross join pp
  left join week_pages wp on (gym_id, user_id, week_start)
  left join rd on (user_id, week_start, part)
  -- wpage = case part when 'A' then wp.page_a else wp.page_b end; vpassed = case part … a_passed / b_passed is true
  ```
- ответ `{weeks:[…], more_after, p, n, w, x, first, last, last_passed, cur_week, today, students:[{user_id, name, r, s, me}]}` (`me = user_id = p_viewer`);
- неделя: `{week_start, page_a, page_b, a_in, b_in, a_end, b_end (мс), current, past, override}`. Без даты — недели от `start_week` до `cur_w + 56` (прошедшие, текущая и 8 следующих) и `more_after: true`; с датой — недели с хотя бы одной `in_plan` частью и `more_after: false`.

**Проверки плана (внутренняя):**
`hifz_plan_check(g, p_title, p_due, p_start, p_page, p_now)` — порядок кодов как в AC-20:
1. `invalid_name`: `btrim` не 2–80 символов.
2. `invalid_week`: не воскресенье, `> cur_w` или `< cur_w - 56`. Для прошлой недели у группы нет страницы (`hifz_plan_parts` пусто) → тоже `invalid_week`.
3. `invalid_page`: текущая неделя, `p_page` не 1–604; или null при отсутствии страницы группы.
4. `invalid_due`: `p_due <= today`.
5. `range_too_long`: `p_due > today + 366`.
6. `invalid_due`: ни одной `in_plan` части.

Пример AC-22 проверяется тестом с `p_now`.

**RPC:** см. таблицу ниже. Тексты сообщений — внутри функций, ru/ky по `profiles.lang`.

**Напоминания и отчёт (внутренние, только cron):**
- `hifz_plan_reminders(p_now)`. Для каждого действующего плана:
  - окно `t := (today + remind_at) at time zone 'Asia/Bishkek'`, `p_now in [t, t + 3h)`;
  - выход, если всем уже поставлено. `hifz_plan_state` считается **один раз на план**;
  - `insert into notifications (user_id, kind = 'hifz_plan_day', text, ref = plan_id || ':' || today, expires_at = t + 3h)` получателям `role = 'student' and notify and notify_plan`, `on conflict do nothing`;
  - тексты AC-33 с датой и без, «Эта неделя — стр. a–b» — неделя `cur_w` из `weeks`.
- `hifz_plan_chat_reports(p_now)`:
  - отсечка `t_cut` = воскресенье 23:59 по Бишкеку; окно `[t_cut, t_cut + 16 min)`;
  - группы с `group_chats.enabled` и действующим на `t_cut` планом;
  - `state := hifz_plan_state(plan, t_cut, null)`;
  - `insert into chat_reports (kind 'plan', ref = to_char(вс, 'YYYY-MM-DD'), payload {kind:'plan', title, first, last: last_passed, done:[{name, tg_id}], missed:[{name, tg_id}]}, expires_at = t_cut + 16 min)`;
  - `done` — ученики с `r = P`, остальные — `missed`; `P = 0` → `status 'skipped'`, `error 'no_parts'`; `on conflict do nothing`.
- `hifz_plan_tick()` = `perform hifz_plan_reminders(now()); perform hifz_plan_chat_reports(now());`. **pg_cron** `hifz-plan` `* * * * *`, через `do $do$ … if not exists pg_cron … $do$`, как в `…024`. Без действующих планов — один пустой select.
- `claim_notifications` — тело из `…020`, плюс `error = 'plan_off'` для `kind like 'hifz\_plan\_%' and not p.notify_plan` (выключил между постановкой и отправкой). Тип результата тот же.

Ручной откат этапа 2:
```sql
select cron.unschedule('hifz-plan');
drop function if exists public.hifz_plan_tick(), public.hifz_plan_chat_reports(timestamptz), public.hifz_plan_reminders(timestamptz),
  public.group_plan(uuid), public.group_plan_preview(uuid, date, int, date), public.create_group_plan(uuid, text, date, date, int, time),
  public.update_group_plan(uuid, text, date, time), public.delete_group_plan(uuid), public.set_plan_week(uuid, date, text, int),
  public.hifz_plan_state(public.group_plans, timestamptz, uuid), public.hifz_plan_check(uuid, text, date, date, int, timestamptz),
  public.hifz_plan_parts(uuid, date, int, date);
-- ensure_group_week и claim_notifications: повторно выполнить определения из …023 и …020; затем
drop function if exists public.hifz_group_step(uuid, date, int);
drop index if exists public.notifications_plan_once;
delete from public.chat_reports where kind = 'plan';
alter table public.chat_reports drop constraint chat_reports_kind_check;
alter table public.chat_reports add constraint chat_reports_kind_check check (kind in ('daily', 'lesson'));
drop table if exists public.group_week_overrides, public.group_plans;
alter table public.profiles drop column if exists notify_plan;
```
Важно: если откатить после того, как неделя с поправкой уже материализовалась, `group_week_pages` сохранит её страницу. История не теряется.

## RPC и доступ
Все публичные: `security definer`, `set search_path = public`, `#variable_conflict use_column` там, где есть OUT-конфликт; `revoke execute … from public, anon`; `grant execute … to authenticated`. Первая проверка — `auth.uid() is null` → `not_authenticated`.

| Функция / таблица | Кто может | Вход | Выход | Ошибки |
|---|---|---|---|---|
| `student_progress` (этап 1) | **ученик** — себя (полный) и одногруппника (только цифры); **устаз/владелец** — любого ученика своей группы (полный); **ученик, устаз, владелец другой группы**, **посторонний**, **удалённый** → `forbidden`; **аноним** — нет execute | `p_user`, `p_from`, `p_to` | jsonb (см. выше) | `not_authenticated`, `forbidden`, `not_a_student`, `invalid_range`, `range_too_long` |
| `group_progress` (меняется только ответ) | как раньше (GP-20…23); теперь `user_id` в строке у всех ролей | — | — | как раньше |
| `hifz_student_progress`, `hifz_group_step`, `hifz_plan_parts`, `hifz_plan_state`, `hifz_plan_check`, `hifz_plan_reminders`, `hifz_plan_chat_reports`, `hifz_plan_tick` | никто из клиентов: `revoke … from public, anon, authenticated` | | | `permission denied` |
| `student_progress_views` | RLS, политик нет, `revoke all` от anon/authenticated | | | `permission denied` |
| `group_plan(p_gym)` (этап 2) | **любой участник** группы (ученик, устаз, владелец); другая группа, посторонний, удалённый, несуществующая группа → `forbidden` (AC-39…42) | группа | `{plan: null \| {id, title, due_date, remind_at, start_week, status: 'active'\|'done'}, staff, state…, start_options?, group_page?}`. `start_options` (текущая и до 8 прошлых недель со страницей группы) и `group_page` — только staff и только без действующего плана. План: последний не удалённый, действующий или завершённый ≤ 90 дней назад | `not_authenticated`, `forbidden` |
| `group_plan_preview(p_gym, p_start, p_page, p_due)` | **устаз/владелец** своей группы; ученик и все прочие → `forbidden` | как в создании | `{w, n, first, last}` (n/last null без даты) | `forbidden` + коды `hifz_plan_check`, кроме `plan_exists` |
| `create_group_plan(p_gym, p_title, p_due, p_start, p_page, p_remind)` | **устаз/владелец**; ученик (AC-39), чужие → `forbidden` | | `group_plan` json | `forbidden`, `invalid_name`, `invalid_week`, `invalid_page`, `invalid_due`, `range_too_long`, `invalid_time`, `plan_exists`. `perform 1 from gyms where id = p_gym for update` против гонки двух устазов. Если `p_start = cur_w` и `p_page` ≠ страницы группы, выполняется `perform set_group_page(p_gym, p_page)` (AC-21). Уведомление AC-32 (`hifz_plan_new`, ref = plan id) |
| `update_group_plan(p_gym, p_title, p_due, p_remind)` | **устаз/владелец** | | `group_plan` json | `forbidden`, `no_plan` (нет действующего), `plan_closed` (последний план завершён), `invalid_name`, `invalid_due`, `range_too_long`, `invalid_time`. Дата поставлена впервые или изменена, новая не null → AC-27 (`hifz_plan_due`, ref = `id:due`) |
| `delete_group_plan(p_gym)` | **устаз/владелец** | | `group_plan` json | `forbidden`, `no_plan`. `deleted_at = now()`; поправки и страницы не трогаются (AC-28) |
| `set_plan_week(p_gym, p_week, p_mode, p_page)` | **устаз/владелец** | `p_mode in ('page','repeat','auto')` | `group_plan` json | `forbidden`, `bad_week` (не воскресенье), `week_closed` (`p_week <= cur_w`, AC-26), `range_too_long` (`> cur_w + 371`), `invalid_mode`, `invalid_page`. `auto` = delete поправки |
| `group_plans`, `group_week_overrides` | select — участники группы (`is_gym_member`); посторонний и чужая группа — пусто; аноним — нет select; insert/update/delete — никому (только RPC) | | | `permission denied` |
| `profiles.notify_plan` | update — только себе (политика «правлю себя» + column grant) | | | |
| `readings`, `week_pages`, `hifz_goals`, `word_marks`, `student_settings` | **без изменений** | | | |

Права этапа 1b (`group_progress_week`, `hifz_part_reach`, `hifz_group_progress_week`) — в разделе «Этап 1b».

## Изменения по файлам
| Файл | Что сделать |
|---|---|
| `supabase/migrations/20261219000027_student_progress.sql` | Этап 1: `student_progress_views`, `hifz_group_progress` с `user_id` всем, `hifz_student_progress`, `student_progress`, гранты. Шапка: описание и откат |
| `supabase/migrations/20261219000028_group_plan.sql` | Этап 2: всё из раздела «Миграция этапа 2» |
| `supabase/tests/db.test.mjs` | Два новых блока на отдельных `freshDb()` (см. «Тесты»). В блоке group-progress поправить GP-17: ученику теперь отдаётся `user_id`. `ROW_KEYS` += `user_id`; из `FORBIDDEN` убрать `user_id`, `V.s1`, `V.s2`; проверка «у устаза дополнительно только user_id» → «у всех ролей один набор ключей» |
| `supabase/functions/_shared/chat-report-texts.ts` | `PlanPayload {kind:'plan'; title; first; last; done; missed}` в `ChatPayload`; `renderChatReport` для `kind === 'plan'` → `renderPlanReport`: заголовок «📅 <title> · <first> → <last>»-бет (ky), «✅ …:», «⬜ …:», имена через `mention()` (упоминание, экранирование; решение человека 13); пустой список не выводится; разбиение через `pack` (≤ 3 сообщений). ky-тексты ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ |
| `supabase/functions/_shared/chat-sender.ts` | без изменений, если `renderChatReport` сам разбирает `kind`. Проверить тип `Claimed.payload` |
| `apps/web/src/lib/group-progress.ts` | `export type ProgressOrder = 'least' \| 'most'`; `sortRows(students, date, order = 'least')`, `sortLesson(students, order)`, `sortFor(…, order)`: при `'least'` числовые ключи ↑, имя всегда А→Я (AC-2b). `user_id: string` в `ProgressStudent` — обязательное |
| `apps/web/src/lib/group-progress.test.ts` | пример AC-2b (Айбек/Бакыт/Нурлан/Эмир) в обоих порядках; «Итог части» в обоих порядках; равенство → имя |
| `apps/web/src/lib/prefs.ts` | поле `progressOrder: 'least' \| 'most'`, default `'least'`, `sanitize`: не `'most'` → `'least'` (AC-2c) |
| `apps/web/src/components/ui/Segmented.tsx` | необязательный проп `ariaLabel` → `role="group" aria-label` (AC-2a). Высота уже `min-h-12` (≥ 44px) |
| `apps/web/src/features/progress/ProgressPage.tsx` | `Segmented` «↓ Больше всех / ↑ Меньше всех» между строкой итога и списком, только если список не пуст (AC-2a). Значение — `prefs.progressOrder`, `savePrefs`. `onOpen` у всех ролей → `nav('/progress/' + s.user_id)` (AC-2). Комментарий GP-18 обновить |
| `apps/web/src/features/progress/ProgressRow.tsx` | комментарий: строка — кнопка у всех ролей |
| `apps/web/src/lib/period.ts` (новый) | чистые функции по Бишкеку (через `hifz-week.ts`): `weekRange(today, endKey)`, `monthRange(y, m, today)`, `shift(preset, range, dir, today)` с границей 366 дней (`canPrev`, `canNext`), `validateRange(from, to, today) → null \| 'invalid_range_order' \| 'not_yet' \| 'range_too_long'`, `periodLabel(range, preset, months)` («13.12 – 19.12», «Декабрь 2026»), `bucketChart(chart, from)` (≤ 31 дня → по дням, иначе по 7 дней от «С», подпись dd.mm), `loadPeriod/savePeriod` (`sessionStorage['kz.period']`) |
| `apps/web/src/lib/period.test.ts` (новый) | неделя из 7 дней до сегодня; месяц: текущий 1-е…сегодня, прошлый — целиком; «›» неактивна на текущем; граница 366; три ошибки AC-7; подписи; `bucketChart` на 31 и 32 днях |
| `apps/web/src/lib/api/student-progress.ts` (новый) | типы `StudentProgress`, `ProgressTasks`; `useStudentProgress(studentId, from, to)` → `rpc('student_progress')`, `queryKey ['student_progress', id, from, to, uid]`, кеш в localStorage `kz.sprog.<uid>` (до 20 последних периодов, LRU) с `_fetchedAt` (AC-13); `refetchOnWindowFocus` |
| `apps/web/src/features/progress/StudentProgressPage.tsx` (новый) | `/progress/:id` по AC-4…AC-13: «← Назад» (`nav(-1)`, если `history.state?.idx > 0`, иначе `/progress`); заголовок «Мой прогресс» / «Прогресс · <имя>» (`truncate`); `Segmented` Неделя/Месяц/Период; строка «‹ подпись ›» (кнопки 44×44, `disabled`); плитки сеткой `grid-cols-2`, `num`, без обрезки до 99 999; график; «Задания за период» только при `full`; staff — кнопка «Карточка ученика» → `/students/:id`; плашка «Нет сети — данные на ЧЧ:ММ», «Не удалось загрузить» + «Повторить». Ошибка `not_a_student` / `forbidden` → карточка `t.card.notFound` |
| `apps/web/src/features/progress/PeriodSheet.tsx` (новый) | шторка «Свои даты»: «С», «По» (`<input type="date">`, `max` = сегодня), «Показать»; ошибки по `validateRange`. Период при ошибке не меняется |
| `apps/web/src/features/progress/ProgressChart.tsx` (новый) | столбики `bg-gold` (страница) и `bg-teal` (заучивание), легенда, нажатие → подпись «<дата/диапазон>: страница n, заучивание m»; пусто → «За этот период прочтений нет». Без горизонтального скролла: ширина столбика — `flex-1` |
| `apps/web/src/features/progress/ProgressTasks.tsx` (новый) | части и фрагменты AC-11, фрагмент → `/hifz/:id` |
| `apps/web/src/app/App.tsx` | `progress/:id` → `StudentProgressPage` (lazy) внутри `RequireMember`, без `RequireStudent`/`RequireStaff` (AC-2, AC-17: без группы → онбординг). Этап 2: `plan` → `PlanPage` (lazy) там же |
| `apps/web/src/features/reading/WeekPage.tsx` | под «Прогресс группы» — карточка «Мой прогресс» (`min-h-12`, «›», → `/progress/<uid>`, AC-1). Этап 2: выше всех — `PlanCard`, если план действующий (AC-29) |
| `apps/web/src/features/students/StudentCard.tsx` | кнопка «Прогресс за период» в ряду кнопок (`btn`, `min-h-12`) → `/progress/:id` (AC-3) |
| `apps/web/src/lib/i18n/ru.ts`, `ky.ts` | строки этапа 1 (раздел «Строки интерфейса» спеки, названия месяцев, `aria-label` «Порядок списка»); этапа 2 — свои; плюс `invalid_time` |
| `apps/web/src/lib/me.ts` (этап 2) | `Profile.notify_plan: boolean` |
| `apps/web/src/lib/api/plan.ts` (новый, этап 2) | `useGroupPlan(gid)` (`queryKey ['group_plan', gid, uid]`, кеш localStorage для офлайна), `usePlanPreview(gid, args)` (debounce 300 мс, `enabled` при валидных полях), мутации `useCreatePlan`, `useUpdatePlan`, `useDeletePlan`, `useSetPlanWeek`. После успеха — invalidate `group_plan`, `group_page`, `group_students`, `student_week`, `group_progress` |
| `apps/web/src/lib/plan.ts` (новый) | чистые: `sortPlanRows(rows, order)` (r, затем s, имя А→Я; `least` обращает r и s, AC-24); `weekLine(week, days)` «Вс 20.12 → Вс 27.12 · Стр. a–b»; `planHeadline(state, t)`; `visibleWeeks` |
| `apps/web/src/lib/plan.test.ts` (новый) | сортировка в обоих порядках и при равенстве; подписи недель; «до dd.mm · осталось X нед.» |
| `apps/web/src/features/plan/PlanPage.tsx` (новый) | `/plan` по AC-24, AC-25, AC-28. Список недель: «Эта неделя» выделена и прокручена в видимую область при открытии (`scrollIntoView({block:'center'})`); прошедшие недели приглушены, «✓»; метки «Повтор» / «Изменено» / «после dd.mm, не в плане»; «Вы: …» у ученика; «Ученики» с тем же `Segmented` порядка (`prefs.progressOrder`); строка → `/progress/<id>`. Staff: будущая неделя → `PlanWeekSheet`, текущая → `AssignSheet` («Изменить для всех»), «Изменить план», «Удалить план» с подтверждением |
| `apps/web/src/features/plan/PlanSheet.tsx` (новый) | создание и правка (AC-19, AC-27). При правке поля первой недели и страницы скрыты. Живой итог из `usePlanPreview`; ошибки по коду RPC; после создания — `nav('/plan')` и тост «План сохранён» |
| `apps/web/src/features/plan/PlanWeekSheet.tsx` (новый) | «Неделя <Вс dd.mm>»: «Страница A» (1–604), «Повтор — …», «Как по плану», «Сохранить» (AC-26) |
| `apps/web/src/features/plan/PlanCard.tsx` (новый) | карточка на «Неделе» (AC-29) и блок «План группы» на `/progress/:id` (AC-31, вариант `compact`, строка ученика по `user_id`) |
| `apps/web/src/features/students/StudentsPage.tsx` | в `GroupPageBlock` кнопка «План» (`min-h-12`): действующего плана нет → `PlanSheet`, есть → `/plan` (AC-18); строка «План «…» завершён: P страниц» (AC-28) |
| `apps/web/src/features/more/PlanRemindersSwitch.tsx` (новый) + `MorePage.tsx` | второй переключатель «План группы» в секции напоминаний у ученика; `profiles.notify_plan`; `disabled` при `!profile.notify` (AC-36); откат при ошибке, как у `RemindersSwitch` |
| `apps/web/src/features/more/PlanRemindersSwitch.test.tsx` (новый) | по умолчанию включён, выключение пишет `notify_plan: false`, неактивен при `notify = false` |
| `apps/web/src/lib/chat-report-texts.test.ts` | отчёт плана: обе строки, только «✅», только «⬜»; имена экранированы и отмечены упоминанием; без tg_id — просто имя; нет чисел «r/P» |
| `docs/04-architecture.md` (раздел 0) | таблицы `group_plans`, `group_week_overrides`, `student_progress_views`; поправки цепочки; cron `hifz-plan` |
| `e2e/tests/student-progress/*` | пишет qa (см. «Тесты»); developer добавляет только `data-testid` |

Файлы этапа 1b — в разделе «Этап 1b».

## Тесты

### db.test.mjs — этап 1 (блок «student-progress», отдельная `freshDb()`)
Данные: группа G, уроки Вс 18:00 / Чт 21:00, ученики s1, s2, sp (своя страница), устаз, владелец; группа G2 с устазом и учеником z; посторонний; удалённый `gone`. Неделя W = Вс 2026-03-01 и прошлая. Строки `week_pages`, `readings`, `hifz_goals`, `word_marks` вставляются напрямую, как в блоке group-progress. Внутренняя функция вызывается с `p_now`.

- **Безопасность:** `student_progress`, `hifz_student_progress` — `prosecdef` и `search_path=public`; RLS на `student_progress_views`.
- **Права (каждая роль):**
  - s1 → себя: ok, `full = true`;
  - s1 → s2: ok, `full = false`;
  - устаз → s1: `full`; владелец → s1: `full`;
  - устаз G2, владелец G2, ученик z → s1: `forbidden`;
  - посторонний → `forbidden`; `gone` → себя и s1: `forbidden`; s1 → `gone`: `forbidden`;
  - несуществующий uuid → `forbidden`; s1 → устаза: `not_a_student`;
  - `authenticated` без sub → `not_authenticated`; аноним → `permission denied`;
  - после отказов ни `week_pages`, ни `student_progress_views` не появилось.
- **AC-14, точный набор ключей.** «Ученик смотрит другого»: ключи = базовый список, сортированный. «Ученик смотрит себя»: базовый + `tasks`. В JSON для одногруппника нет `tg_id`, `username`, `user_id`, `avatar`, `page`, `passed`, `comment`, `goals`, `surah`, `word`, `note`, а также номера страниц из данных.
- **AC-9:**
  - пример «Пн 6, Вт 5, Ср 0, Чт 10 + 3 повторения во Вт» → 21 / 3 / «3 из 4»;
  - период от первого прочтения до сегодня (данные внутри 366 дней от `p_now`): `page_reads + goal_reads = student_stats.total` того же ученика (под его сессией);
  - один период для s1, s2 и устаза → одинаковые базовые ключи.
- **AC-8 и AC-12:**
  - части вовремя и сдано: часть A с `on_time` ≥ цели и «Сдал»;
  - часть B с прочтениями после урока → «не успел»;
  - текущая часть до начала урока не входит в y;
  - часть, где у ученика нет строки недели, не входит.
- **Новые аяты:** «Сдал» 1–15 до периода и 10–30 в период → 15; фрагмент без «Сдал» не считается.
- **Ошибки:** созданные в период; исправленные в период; созданные до, а исправленные в период → только в f.
- **AC-7:** `invalid_range` (С > По; По > сегодня); `range_too_long` (367 дней; С раньше сегодня − 366); 366 дней ровно — ok.
- **Отменённые и чужая группа:** прочтения с `undone_at` и прочтения той же строки пользователя с `gym_id` другой группы не считаются.
- **`group_progress` (AC-2):** ученику в строке отдаётся `user_id`; остальные ключи как в GP-17.
- **`student_progress_views`:** запись после вызова; ученик, устаз, посторонний и аноним не читают и не пишут.

### db.test.mjs — этап 2 (блок «group-plan», отдельная `freshDb()`)
Данные — пример AC-22: G, `group_week_pages(13.12.2026, 64, 65)`, уроки Вс 18:00 / Чт 21:00; ученики a (пример AC-30), b, c; устаз, владелец; G2; посторонний; `gone`. Вызовы с фиксированным `p_now` — внутренние функции. Публичные RPC проверяют права и ошибки с реальным `now()`; для них данные строятся от `hifz_week_at(g, now())`.

- **Цепочка и поправки:**
  - без поправок `ensure_group_week` даёт +2, как раньше: старые тесты group-page проходят без изменений;
  - `hifz_plan_parts` совпадает с тем, что `ensure_group_week` материализует, когда неделя наступает (проверка: поставить поправки, затем сдвинуть «текущую» неделю — вставить строку прошлой недели и вызвать `ensure_group_week` для недели ≤ cur);
  - `page` → +2 от неё; `repeat` → те же страницы, следующая +2;
  - `set_group_page` на текущей неделе сдвигает будущие недели без поправок, а `page`-поправка остаётся абсолютной (AC-23);
  - будущие недели в `group_week_pages` не записываются; смена `lesson_sun` (`update_group_settings`) не ломает цепочку и поправку.
- **AC-22:** N = 18, W = 9, стр. 64 → 81, неделя 14.02 не в плане. Без даты — недели с 13.12, `n = null`, `more_after`.
- **AC-26:** повтор 03.01 → N = 16, стр. 64 → 79.
- **AC-30:** `p_now` = Пн 11.01.2027:
  - P = 8, у a r = 5 (64, 65, 66, 70, 71), s = 3;
  - у b нет строк недель — r = 0;
  - отменённые прочтения не считаются.
- **AC-33:** `hifz_plan_reminders('2027-01-11T07:05Z')` (13:05, умолчание 13:00 — решение человека 13) → текст ровно «📅 До Орозо: до 16.02 осталось 5 нед., 10 стр. Эта неделя — стр. 72–73. Вы прочитали 5 из 8.»;
  - повторный запуск — без дубля;
  - вне окна (до 13:00 и после 16:00) — ничего;
  - `notify = false`, `notify_plan = false`, устаз, владелец, `gone` — не получают;
  - у ky-профиля — ky-текст.
- **AC-32 и AC-27:** создание → одно `hifz_plan_new` каждому ученику с включёнными напоминаниями (тексты с датой и без). Постановка или смена даты → `hifz_plan_due`; смена только названия → нет.
- **`claim_notifications`:** `hifz_plan_*` при `notify_plan = false` → `plan_off`, не отправляется; прочие виды — как раньше.
- **AC-37 и AC-38:**
  - `hifz_plan_chat_reports('<вс>T17:59Z')` → одна строка `kind 'plan'`: `done` = ученики с r = P, `missed` — остальные, без чисел;
  - повтор — без дубля; в 00:16 — ничего;
  - отчёт выключен или чат отвязан → строки нет / `claim` помечает `skipped`;
  - P = 0 → `skipped/no_parts`;
  - план другой группы не попадает в чат G (AC-43).
- **Права (каждая RPC × каждая роль):**
  - `group_plan`: ученик, устаз, владелец G — ok. Ученик и устаз G2, посторонний, `gone`, несуществующая группа, `null` → `forbidden` (одинаково, AC-42). Аноним → `permission denied`;
  - `create_group_plan`, `update_group_plan`, `delete_group_plan`, `set_plan_week`, `group_plan_preview`: ученик G → `forbidden` (AC-39); устаз G2 → `forbidden` (AC-40); посторонний и `gone` → `forbidden`; аноним → `permission denied`; устаз и владелец G — ok;
  - внутренние `hifz_plan_*`, `hifz_group_step` — `permission denied` ученику, устазу, постороннему и анониму.
- **AC-41, RLS `group_plans` и `group_week_overrides`:** участник видит строки своей группы; чужая группа и посторонний — пусто; аноним — отказ; insert, update и delete от ученика и устаза — отказ или 0 строк.
- **Ключи ответа ученику:** в `group_plan` у ученика строки `students` содержат ровно `me, name, r, s, user_id`; нет `tg_id`, `start_options`, `group_page`.
- **AC-20 и AC-21, ошибки по порядку:**
  - `invalid_name` (1 и 81 символ); `invalid_week` (9 недель назад, будущая, прошлая без страницы); `invalid_page` (0, 605); `invalid_due` (сегодня; нет частей до даты); `range_too_long` (+367 дней); `invalid_time`;
  - `plan_exists` при действующем; после завершения (`due < today`) создать можно; при ошибке ничего не записано;
  - прошлая первая неделя не меняет `group_week_pages`; текущая с другой страницей = «Изменить для всех».
- **AC-26 и AC-28:** `set_plan_week` для текущей и прошлой недели → `week_closed`; `auto` снимает поправку; `delete_group_plan` оставляет поправки и `group_week_pages`; `update` завершённого → `plan_closed`; завершённый виден ≤ 90 дней.
- **Нагрузка (риск спеки):** 40 учеников × 53 недели с прочтениями → `hifz_plan_state` выполняется < 500 мс на PGlite. Время пишется в лог теста.
- **Миграция 28 на «проде»:** копия БД с данными (как `lg8`): после миграции `group_week_pages`, `week_pages`, `readings`, `chat_reports` целы; `profiles.notify_plan = true` у всех.

### vitest
- `lib/group-progress.test.ts` — AC-2b (пример спеки, оба вида, оба порядка, равенство).
- `lib/prefs` — `progressOrder` по умолчанию `'least'`, неизвестное → `'least'` (тест рядом с существующими или новый `prefs.test.ts`).
- `lib/period.test.ts` — пресеты, сдвиги, граница 366, ошибки, подписи, `bucketChart`.
- `lib/plan.test.ts` — сортировка AC-24, подписи недель.
- `lib/chat-report-texts.test.ts` — отчёт плана.
- `features/more/PlanRemindersSwitch.test.tsx`.
- `lib/i18n/i18n.test.ts` — ключи ru/ky (существующий тест).

### e2e (qa, `e2e/tests/student-progress/<role>.spec.ts`, 390px, «Бумага» и «Ночь», ru и ky)
- **student:**
  - AC-1: карточка «Мой прогресс» на `/week` → `/progress/<id>`;
  - AC-2, AC-2a, AC-2c: строка одногруппника → его экран без «Заданий»; переключатель — по умолчанию «Меньше всех», переключение меняет первую строку, выбор переживает перезагрузку;
  - AC-5…AC-7: пресеты, «‹ ›», шторка с тремя ошибками;
  - AC-10 (график), AC-13 (офлайн-плашка);
  - AC-14 и AC-15: нет «Заданий» у чужого; `/students/:id` → «Чтение»;
  - AC-29: карточка плана первой; AC-24 / AC-25 без плана; AC-31: блок на прогрессе;
  - AC-36: переключатель «План группы», неактивен без «Напоминаний»;
  - AC-39: нет кнопок правки, недели не нажимаются.
- **ustaz:**
  - AC-3: кнопка в карточке; AC-2: строка → `/progress/:id`, «Карточка ученика»;
  - AC-18…AC-20: создание с датой и без, живой итог, ошибки;
  - AC-24: «Эта неделя» видна; AC-26: правка будущей недели и «Как по плану»; текущая → «Изменить для всех»;
  - AC-27: правка даты; AC-28: удаление с подтверждением, строка «завершён».
- **owner:** то же, что ustaz (смоук создания и правки плана, AC-16).
- **outsider:** AC-17 и AC-41: `/progress/:id` и `/plan` без группы → онбординг; ответы `forbidden` подменены → «Не удалось загрузить».

### Сверка критериев приёмки
| AC | Где покрыт |
|---|---|
| AC-1 | WeekPage, e2e student |
| AC-2, 2a, 2b, 2c | `group_progress` (`user_id`), ProgressPage, `group-progress.ts`, `prefs.ts`, vitest, e2e |
| AC-3, AC-4, AC-5 | StudentCard, StudentProgressPage, e2e |
| AC-6, AC-7 | `period.ts` + vitest, PeriodSheet, `hifz_student_progress` (коды), db-тест |
| AC-8, AC-9, AC-12 | `hifz_student_progress`, db-тест |
| AC-10 | ProgressChart, `bucketChart` vitest |
| AC-11 | `tasks`, ProgressTasks |
| AC-13 | `api/student-progress.ts` (кеш), e2e |
| AC-14…AC-17 | права `student_progress`, db-тест ключей и ролей, роут в `RequireMember`, e2e |
| AC-18…AC-21 | `create_group_plan`, `hifz_plan_check`, PlanSheet, StudentsPage, db-тест |
| AC-22, AC-23 | `hifz_group_step`, `ensure_group_week`, `hifz_plan_parts`, db-тест |
| AC-24, AC-25 | `group_plan`, PlanPage, `plan.ts` |
| AC-26, AC-27, AC-28 | `set_plan_week`, `update_group_plan`, `delete_group_plan`, PlanWeekSheet, PlanPage |
| AC-29, AC-30, AC-31 | PlanCard, `hifz_plan_state` (db-тест AC-30) |
| AC-32, AC-33, AC-34, AC-36 | `create/update_group_plan` (уведомления), `hifz_plan_reminders`, `claim_notifications`, `notify_plan`, PlanRemindersSwitch; `hifz_reminders` не меняется (AC-34) |
| AC-35 | перенесён, не делаем |
| AC-37, AC-38, AC-43 | `hifz_plan_chat_reports`, `chat_reports.kind`, `chat-report-texts.ts` |
| AC-39…AC-42 | права RPC и RLS, db-тест |
| AC-44 | нет религиозного текста в коде и тестах; ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ — тексты бота и отчёта |
| AC-45…AC-54 | см. сверку в разделе «Этап 1b» |

## Риски
- **Цепочка страниц группы (главный риск).** `ensure_group_week` используют все экраны и бот. Пока поправок нет, новая версия ведёт себя как старая: шаг «+2» в `hifz_group_step`. Существующие тесты group-page, chat-report и group-progress должны пройти без правок, кроме GP-17. Поправки только на недели позже текущей, а материализация только до текущей включительно — поэтому поправка не может переписать уже записанную неделю. Смена времени урока меняет только то, какая неделя «текущая». Ключ поправки — дата воскресенья, он не меняется.
- **Производительность.**
  - `hifz_plan_state` — до 60 недель, одна агрегирующая выборка `readings` по `readings_gym_part_idx` и join `week_pages` по PK; тест нагрузки 40 × 53;
  - `/plan` и карточка на «Неделе» дают один запрос `group_plan` при открытии и на фокусе, без `refetchInterval`;
  - `student_progress` на 366 днях — индекс `readings_time_idx`; ряд дней ≤ 366 строк;
  - cron `hifz-plan` раз в минуту без действующих планов — один пустой select; расчёт — раз в день на план (напоминание) и раз в неделю (отчёт).
- **Безопасность.**
  - Одногруппник получает цифры только через `student_progress` с отдельной сборкой ответа; тест точного набора ключей;
  - `user_id` одногруппников в ответах — осознанно (решение 5);
  - RLS новых таблиц — только чтение участникам, запись только RPC;
  - внутренние функции закрыты для `authenticated`;
  - `create_group_plan` вызывает `set_group_page` из security-definer: `auth.uid()` тот же, проверка staff срабатывает повторно.
- **Данные в проде.** Обе миграции только добавляют. `ensure_group_week` и `claim_notifications` заменяются, их тела проверены тестами. Ограничение `chat_reports.kind` расширяется: существующие строки `daily`/`lesson` проходят.
- **Давление и приватность.** «Меньше всех» по умолчанию и имена «Не прочитали» с упоминаниями в чате — решения человека (риски спеки, решение 13).
- **Много сообщений.** Не больше одного `hifz_plan_day` в день (уникальный индекс), выключатель `notify_plan`.
- ⚠ **ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ:** формулировки ru/ky сообщений AC-27, AC-32, AC-33 и отчёта AC-37 перед выкаткой.

## Порядок работы
Работа идёт в одной ветке `feature/student-progress`. Этап 1 — шаги 1–5, этап 2 — шаги 6–11, этап 1b — шаги 12–16 (раздел «Этап 1b»). Каждый шаг заканчивается зелёными проверками: `cd supabase/tests && npm test`; `cd apps/web && npm run lint && npm test && npm run build`. Коммит, пуш и PR — только по указанию человека.

**Этап 1**
1. Миграция `20261219000027_student_progress.sql` и блок db-тестов этапа 1, правка GP-17 в блоке group-progress → **тесты БД зелёные**.
2. `prefs.ts` (`progressOrder`), `group-progress.ts` (порядок, обязательный `user_id`), `Segmented` (`ariaLabel`), ProgressPage и ProgressRow (переключатель, переход у всех ролей), vitest AC-2b → **lint, vitest, build**.
3. `lib/period.ts` и `period.test.ts` → **vitest**.
4. `api/student-progress.ts`, StudentProgressPage, PeriodSheet, ProgressChart, ProgressTasks, роут `progress/:id`, карточка на WeekPage, кнопка в StudentCard, i18n ru/ky → **lint, vitest (включая i18n), build**; руками через `vite preview` + `page.route` на 390px в обеих темах.
5. Итог этапа 1: все проверки, самопроверка по `.claude/agents/verifier.md` (режим developer).

**Этап 2**
6. Миграция `20261219000028_group_plan.sql`, часть «данные и цепочка»: таблицы, RLS, `notify_plan`, `hifz_group_step`, новый `ensure_group_week`, `hifz_plan_parts`, `hifz_plan_check`, `hifz_plan_state`. db-тесты цепочки, AC-22, AC-26, AC-30, нагрузки; все старые тесты group-page, chat-report и group-progress зелёные → **тесты БД**.
7. Та же миграция: RPC `group_plan`, `group_plan_preview`, `create/update/delete_group_plan`, `set_plan_week` с уведомлениями AC-27 и AC-32. db-тесты прав по каждой роли, RLS, AC-20, AC-21, AC-28 → **тесты БД**.
8. Та же миграция: `hifz_plan_reminders`, `hifz_plan_chat_reports`, `hifz_plan_tick`, cron, `claim_notifications`, ограничение `chat_reports.kind`, индекс `notifications_plan_once`. db-тесты AC-33, AC-36, AC-37, AC-38 и «миграция на копии прода» → **тесты БД**.
9. `chat-report-texts.ts` (`renderPlanReport`) и vitest → **vitest**.
10. Фронтенд: `me.ts`, `api/plan.ts`, `lib/plan.ts` с vitest, PlanPage, PlanSheet, PlanWeekSheet, PlanCard (WeekPage, StudentProgressPage), кнопка и строка на StudentsPage, PlanRemindersSwitch в MorePage с тестом, роут `plan`, i18n → **lint, vitest, build**; ручная проверка на 390px в «Бумаге» и «Ночи», ru/ky.
11. `docs/04-architecture.md` (раздел 0). Финальный прогон всех проверок, самопроверка по `verifier.md`, список ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ в отчёте.

---

## Этап 1b — «Прогресс группы» по неделям и статусы «Вовремя / Позже / Не дошёл» (AC-45…AC-54, решение человека 14)

### Решение
- **«Итог части» (вид «Части»)** — расширяем существующий `group_progress` / `hifz_group_progress`. Сигнатура та же. В объект `lesson` добавляются `status` и `reached_on`, глубина листания — 16 частей вместо 8 (AC-51).
- **Вид «Недели»** — новый RPC `group_progress_week(p_gym, p_week)` и внутренняя `hifz_group_progress_week(g, p_week, p_now, p_viewer)`. Отдельный RPC, потому что у недели другая форма ответа: две ячейки A/B на ученика, без ленты дней и норм. Параметр-режим в старом RPC дал бы два разных набора ключей в одной функции и усложнил бы тест точных ключей (AC-53). Права те же, что у `group_progress`.
- **Момент «дошёл до цели»** считает одна внутренняя функция `hifz_part_reach(g, w_from, w_to, p_now)`. Это **одна оконная выборка** прочтений группы за диапазон недель: `row_number() over (partition by user_id, week_start, part order by read_at, created_at, id)`. Строка с номером, равным цели недели (`week_pages.reps`), и есть момент «дошёл». Её используют обе функции, поэтому статусы в «Частях» и «Неделях» совпадают (AC-47, AC-48).
- **Отброшено:**
  - (а) Хранить момент «дошёл» в таблице и обновлять из `sync_reps`. Отмена прочтения пересчитывает момент (термины спеки), получилась бы вторая правда и триггерная логика.
  - (б) Коррелированный подзапрос `offset reps - 1` на каждую пару ученик × часть: 40 × 18 отдельных выборок вместо одной.
  - (в) Считать статусы во фронтенде: ученику пришлось бы отдать время каждого прочтения одногруппников (AC-53 запрещает).
- **Зависимости.** Миграция 029 опирается только на объекты 027 и старше (`hifz_group_progress`, `hifz_progress_roster`, `readings_gym_part_idx`) и не зависит от 028. Если этап 2 позже уйдёт отдельным PR, 029 применится и без него.

### Решения architect (этап 1b)
17. **Граница «Вовремя».** «Вовремя» — `reached_at <= hifz_part_end(...)`, «Позже» — `reached_at > hifz_part_end`. Это то же условие, что `readings.on_time` (`read_at <= part_end`), на которое ссылается спека («то же условие, что прочтений до начала урока ≥ цели»). Расхождение со словами «в начале урока или позже» — только при совпадении до миллисекунды, тест фиксирует «ровно в начало урока → Вовремя».
18. **Снимок на `p_now`.** Прочтение учитывается, если `(undone_at is null or undone_at > p_now) and created_at <= p_now`, как в `lesson` CTE миграции 026. При `p_now = now()` это просто «не отменённые». С параметром времени тесты воспроизводят отмену в Сб 19.12 (AC-48).
19. **`reached_on`** — только дата по Бишкеку (`bishkek_date(reached_at)`), а не время (AC-53). Она отдаётся только при статусе `on_time` или `late`. У `running` и `missed` — `null`.
20. **Статус `running`** — часть, урок которой ещё не начался (`p_now < part_end`). Фронтенд показывает «Идёт · n/цель».
21. **Неделя по умолчанию** (`p_week = null`, AC-52): если сегодня по Бишкеку — день урока B прошлой недели (`bishkek_date(hifz_part_end(g, cur_w - 7, 'B')) = today`) и урок уже начался, открывается `cur_w - 7`. Иначе — `cur_w`. Плюс запись в `progress_views`, как при открытии части по умолчанию.
22. **Состав недели** — `hifz_progress_roster(g, w, 'A', p_now)`: тот же состав и цель, что у части (GP-15). Для текущей недели — ученики со страницей, для прошлой — со строкой `week_pages`. Удалённые и вступившие позже в прошлую неделю не попадают.
23. **Поле в `kz.prefs`** — `progressView: 'parts' | 'weeks'`, по умолчанию и при неизвестном значении — `'parts'` (AC-45).
24. **`lesson.reached`** в ответе части остаётся (= `status in ('on_time','late')`). Так старые места фронтенда и тесты не ломаются; новые места читают `status`.
25. **Порядок в «Итоге части»** не меняется: ключ — итог части (AC-2b). Статусы видны в строке, но в ключ не входят. Сортировка по статусам — только в виде «Недели» (AC-50).

### Миграция: `supabase/migrations/20261220000029_group_progress_weeks.sql`
Только функции, данные прода не меняет, индексов не добавляет: хватает `readings_gym_part_idx (gym_id, week_start, part) where kind = 'page'` из 025.

**`hifz_part_reach(g uuid, w_from date, w_to date, p_now timestamptz) returns table (user_id uuid, week_start date, part text, n int, reps int, reached_at timestamptz)`** — `language sql stable security definer set search_path = public`, `revoke … from public, anon, authenticated`:
```sql
with rd as (
  select r.user_id, r.week_start, r.part, r.read_at,
         row_number() over (partition by r.user_id, r.week_start, r.part
                            order by r.read_at, r.created_at, r.id) rn
  from readings r
  where r.gym_id = g and r.kind = 'page' and r.week_start between w_from and w_to
    and (r.undone_at is null or r.undone_at > p_now) and r.created_at <= p_now
)
select rd.user_id, rd.week_start, rd.part, count(*)::int, wp.reps,
       max(rd.read_at) filter (where rd.rn = wp.reps)
from rd
join week_pages wp on wp.gym_id = g and wp.user_id = rd.user_id and wp.week_start = rd.week_start
group by rd.user_id, rd.week_start, rd.part, wp.reps
```
- Порядок — `read_at`, затем `created_at` (термины спеки), `id` — только для детерминизма.
- `read_at` — время нажатия: офлайн-прочтение засчитывается по нему.
- Ученик без прочтений части в выдаче отсутствует: вызывающий делает `left join` и берёт `n = 0`, `reached_at = null`.
- Цель — `week_pages.reps` той недели (AC-51: «цель, что действовала на той неделе»). У прочтения строка недели есть всегда: `sync_reps` вызывает `ensure_week`.

**Эффективность.** Одна выборка по индексу на диапазон до 9 недель (вид «Недели» — одна неделя, часть — одна неделя). Объём на группу из 40 учеников × 2 части × ~35 прочтений ≈ 2,8 тыс. строк на неделю: окно сортирует их в памяти за один проход. Подзапросов на ученика нет. Тест нагрузки — ниже.

**Статус части (выражение, общее для обеих функций):**
```sql
case when p_now < v_end then 'running'
     when reached_at is null then 'missed'
     when reached_at <= v_end then 'on_time'
     else 'late' end
```

**`hifz_group_progress`** — копия тела из `…027` (с `user_id` у всех) с тремя изменениями:
1. Окно частей: `seq_cur - seq_sel not between 0 and 16` → `out_of_range`; `v_prev` — null при разнице 16 (AC-51, меняет GP-14).
2. CTE `lesson` заменяется на `left join hifz_part_reach(g, w, w, p_now) x on x.user_id = ros.user_id and x.part = pt`. `read` = `coalesce(x.n, 0)` — то же число, что раньше (условия снимка совпадают).
3. Объект `lesson` при `v_done`: `{read, reached, status, reached_on}`, `status` по выражению выше (при `v_done` `running` не бывает), `reached_on = case when status in ('on_time','late') then bishkek_date(reached_at) end`. Цель для статуса — `ros.reps` (та же, что `wp.reps`).

**`hifz_group_progress_week(g uuid, p_week date, p_now timestamptz, p_viewer uuid, p_staff boolean) returns jsonb`** — внутренняя, `#variable_conflict use_column`:
1. `cur_w := hifz_week_at(g, p_now)`, `today := bishkek_date(p_now)`.
2. `p_week is null` → неделя по умолчанию (решение 21) и `insert into progress_views … on conflict do nothing`. Иначе: не воскресенье → `bad_week`; `cur_w - p_week not between 0 and 56` → `out_of_range` (будущая и старше 8 недель).
3. `prev := case when cur_w - w < 56 then w - 7 end`, `next := case when w < cur_w then w + 7 end`.
4. Для A и B: `from`, `to` (мс), `done := p_now >= hifz_part_end(g, w, part)`.
5. `group_assigned := (ensure_group_week(g, w)).page_a is not null` — без номера страницы.
6. Ученики: `hifz_progress_roster(g, w, 'A', p_now)` left join `hifz_part_reach(g, w, w, p_now)` по каждой части:
   ```json
   { "user_id": "...", "name": "...", "me": false, "reps": 30,
     "parts": { "A": {"n": 30, "status": "late", "reached_on": "2026-12-18"},
                "B": {"n": 12, "status": "running", "reached_on": null} } }
   ```
   по имени, затем `user_id` (сортировку делает фронтенд).
7. Ответ: `{week_start, week_end (= w + 7), today, server_now, prev, next, parts: {A: {from, to, done}, B: {…}}, group_assigned, staff, students}`.

**`group_progress_week(p_gym uuid, p_week date default null) returns jsonb`** — публичная. Проверки как у `group_progress`: `not_authenticated`; `p_gym is null` или нет строки `gym_members(gym_id = p_gym, user_id = auth.uid())` → `forbidden`. Затем `hifz_group_progress_week(p_gym, p_week, now(), auth.uid(), is_group_staff(p_gym))`. `revoke … from public, anon`, `grant … to authenticated`.

Ручной откат:
```sql
drop function if exists public.group_progress_week(uuid, date);
drop function if exists public.hifz_group_progress_week(uuid, date, timestamptz, uuid, boolean);
-- hifz_group_progress: повторно выполнить определение из 20261219000027_student_progress.sql; затем
drop function if exists public.hifz_part_reach(uuid, date, date, timestamptz);
```

### RPC и доступ (этап 1b)
| Функция | Кто может | Вход | Выход | Ошибки |
|---|---|---|---|---|
| `group_progress_week(p_gym, p_week default null)` | **ученик, устаз, владелец** своей группы — да, один набор ключей (`user_id` у всех, AC-53); **ученик, устаз, владелец другой группы**, **посторонний**, **удалённый**, несуществующая группа и `null` → `forbidden`; **аноним** — нет execute | группа, воскресенье недели (null — по умолчанию) | jsonb выше | `not_authenticated`, `forbidden`, `bad_week`, `out_of_range` |
| `group_progress` (только ответ и глубина) | как раньше | | `lesson` + `status`, `reached_on`; `prev` до 16 частей | + `out_of_range` после 16 частей |
| `hifz_part_reach`, `hifz_group_progress_week` | никто из клиентов: `revoke … from public, anon, authenticated` | | | `permission denied` |
| `readings`, `week_pages` и прочие таблицы | **без изменений** | | | |

### Изменения по файлам (этап 1b)
| Файл | Что сделать |
|---|---|
| `supabase/migrations/20261220000029_group_progress_weeks.sql` | `hifz_part_reach`, новое тело `hifz_group_progress`, `hifz_group_progress_week`, `group_progress_week`, гранты; шапка с описанием и откатом |
| `supabase/tests/db.test.mjs` | новый блок «group-progress-weeks» на отдельной `freshDb()` (см. ниже). В блоке group-progress: ключи `lesson` теперь `reached, reached_on, read, status`; проверка `out_of_range` — на 17-й части назад вместо 9-й; `prev` = null на 16-й |
| `apps/web/src/lib/prefs.ts` | `progressView: 'parts' \| 'weeks'`, default `'parts'`, `sanitize` (AC-45) |
| `apps/web/src/lib/group-progress.ts` | `PartStatus = 'on_time' \| 'late' \| 'missed' \| 'running'`; `lesson` += `status`, `reached_on`. Типы `WeekProgress`, `WeekStudent`, `WeekCell`. Чистые функции: `sortWeek(students, order)` (AC-50: дошедшие ↑/↓, «Вовремя» ↑/↓, сумма n ↑/↓, имя А→Я; `running` не входит в ключи 1–2, входит в 3); `statusSummary(cells)` → `{k, m, x, started}` (AC-49; `started = 0` → «Неделя идёт…»); `weekSummary(w)`, `lessonSummary(p)`; `statusLabel(cell, t)` → «✓ Вовремя» / «⏱ Позже · Пт 18.12» / «✗ Не дошёл» / «Идёт · n/цель» (день недели по `dowOf`, без часового пояса телефона); `partToWeek(sel)`, `weekToPart(w)` (AC-52: B, если `parts.B.done`, иначе A); `weekLabel(week_start)` «Неделя 13.12 – 20.12» |
| `apps/web/src/lib/group-progress.test.ts` | см. vitest ниже |
| `apps/web/src/lib/api/progress.ts` | `useGroupProgressWeek(gid, week \| null, enabled)`: `rpc('group_progress_week')`, `queryKey ['group_progress_week', gid, week ?? 'auto', uid]`, `staleTime 0`, `refetchInterval 60_000`, `refetchOnWindowFocus`; кеш localStorage `kz.progressw.<uid>.<week\|auto>` с `_fetchedAt` (AC-54, как GP-16). В `useQueueRunner` (`api/reading.ts`) добавить `group_progress_week` в список invalidate |
| `apps/web/src/features/progress/ProgressPage.tsx` | под заголовком — `Segmented` «Части / Недели» (`ariaLabel`, `prefs.progressView`, AC-45). «Части» — как сейчас. «Недели» — `WeekProgressView`. Переход между видами (AC-52): «Части» → «Недели» передаёт `p.week_start`; «Недели» → «Части» — `weekToPart`, `picked = null` (дальше GP-14). В «Итоге части» строка итога — `lessonSummary` (AC-47, AC-49) вместо «Дошли до цели» |
| `apps/web/src/features/progress/WeekProgressView.tsx` (новый) | строка «‹ Неделя dd.mm – dd.mm ›» (кнопки 44×44, `disabled` по `prev`/`next`); строка итога AC-49; переключатель порядка AC-2a (тот же `prefs.progressOrder`); список `WeekRow`; пустое состояние «Устаз не назначал страницу на эту неделю» при `!group_assigned`; офлайн-плашка и «Не удалось загрузить» + «Повторить», как в ProgressPage |
| `apps/web/src/features/progress/WeekRow.tsx` (новый) | кнопка на всю ширину, `min-h-[64px]`, → `/progress/<user_id>` (AC-2); имя `truncate`, метка «Вы»; под именем две ячейки `grid grid-cols-2 gap-2`: «A n/цель» и статус, «B …»; статус переносится на вторую строку ячейки, не обрезается; цвета `text-ok` (Вовремя), `text-gold` (Позже), `text-err` (Не дошёл), `text-muted` (Идёт) |
| `apps/web/src/features/progress/ProgressRow.tsx` | в режиме «Итог части» справа — `statusLabel(lesson)` вместо «✓ Дошёл / Не дошёл»; ширину правой колонки увеличить или переносить статус под число, чтобы «⏱ Позже · Пт 18.12» помещался на 390px |
| `apps/web/src/lib/i18n/ru.ts`, `ky.ts` | строки из таблицы «Этап 1b» спеки; ky — черновик спеки, developer правит в стиле `T.ky`; `aria-label` «Вид списка» / ky |
| `docs/04-architecture.md` (раздел 0) | строка о «Прогрессе группы»: виды «Части» / «Недели», статусы, `hifz_part_reach` |

### Тесты (этап 1b)

**db.test.mjs — блок «group-progress-weeks» (отдельная `freshDb()`).** Группа G, уроки Вс 18:00 / Чт 21:00. Неделя W = Вс 2026-12-13: часть A — до Чт 17.12 15:00Z, часть B — до Вс 20.12 12:00Z. `group_week_pages` и `week_pages` (reps 30) вставляются напрямую; прочтения — функцией `read(n, cnt, at, {created, undone, part, week})`, как в блоке group-progress. Внутренние функции вызываются с фиксированным `p_now`.
- **AC-48 (статусы), `p_now` = Пт 18.12 12:00 Бишкек (06:00Z):**
  - Айбек — 30-е прочтение Ср 16.12 → `on_time`, `reached_on` 2026-12-16, n 30;
  - Бакыт — 22 до урока, 30-е Пт 18.12 10:00 → `late`, 2026-12-18;
  - Нурлан — 30-е Чт 17.12 21:30 → `late`, 2026-12-17;
  - Эмир — 23 → `missed`, `reached_on` null, n 23;
  - ученик X — 30 до урока, одно из них отменено (`undone_at` раньше `p_now`), 30-е новое Пт 18.12 → `late` с датой нового 30-го;
  - часть B → `running` у всех, `reached_on` null.
- **Отмена после:** `p_now` = Сб 19.12 12:00 при отмене Бакыта в Сб 19.12 10:00 → Бакыт 29, `missed`; на Пт 18.12 — по-прежнему `late` (снимок по `undone_at > p_now`).
- **Порядок и граница:** два прочтения с одинаковым `read_at` → момент по `created_at`. Офлайн: `read_at` до урока, `created_at` после → `on_time`. 30-е ровно в `part_end` → `on_time` (решение 17).
- **AC-47 (одинаково в двух видах):** `hifz_group_progress(g, W, 'A', p_now, …)` → у каждого ученика `lesson.status`, `reached_on` и `read` совпадают с `hifz_group_progress_week`; `reached = status in (on_time, late)`.
- **AC-51 (глубина):**
  - неделя: `cur_w - 56` — ok, `prev` null; `cur_w - 63` → `out_of_range`; `cur_w + 7` → `out_of_range`; не воскресенье → `bad_week`; на текущей `next` null;
  - часть: 16-я назад — ok, `prev` null; 17-я → `out_of_range`.
- **AC-52 (неделя по умолчанию):** Вс 20.12 17:00 Бишкек (до урока) → 13.12; Вс 20.12 18:30 (после урока) → 13.12; Пн 21.12 → 20.12. Плюс одна строка `progress_views`.
- **Состав (GP-15):** удалённый не попадает; вступивший позже — не в прошлой неделе, но в текущей; у ученика со своей целью 20 статусы считаются от 20; ученик другой группы не попадает.
- **AC-53 (ключи для ученика):** верхние ключи ровно `group_assigned, next, parts, prev, server_now, staff, students, today, week_end, week_start`. Строка — ровно `me, name, parts, reps, user_id`; ячейка — ровно `n, reached_on, status`; `reached_on` соответствует `^\d{4}-\d{2}-\d{2}$` или null. В JSON нет `page_a`, `page_b`, `personal`, `a_passed`, `comment`, `tg_id`, `read_at`, `created_at`, номеров страниц из данных и подстроки с временем `T..:..`. У устаза и владельца набор тот же, отличается только `staff`.
- **Права `group_progress_week` по ролям:**
  - ученик, устаз, владелец G — ok;
  - ученик G2, устаз G2, владелец G2, посторонний, удалённый, `null`, несуществующая группа → `forbidden`;
  - без sub → `not_authenticated`; аноним → `permission denied`;
  - после отказов `week_pages` и `progress_views` не изменились.
  - `hifz_part_reach` и `hifz_group_progress_week`: ученик, устаз, посторонний, аноним → `permission denied`. `prosecdef` и `search_path=public` у всех трёх.
- **AC-54:** существующие тесты chat-report (урочное сообщение — снимок на начало урока, CR-14) и ежедневного отчёта проходят без изменений.
- **Нагрузка:** 40 учеников × 9 недель × 2 части × 35 прочтений (≈ 25 тыс. строк) → `hifz_group_progress_week` и `hifz_group_progress` по прошлой неделе выполняются каждая < 300 мс на PGlite; время пишется в лог.

**vitest (`lib/group-progress.test.ts`, `prefs`):**
- `sortWeek` — пример AC-50 (Айбек ✓✓, Бакыт ⏱✓, Эмир ✗⏱, Нурлан ✗✗): «Меньше всех» → Нурлан, Эмир, Бакыт, Айбек; «Больше всех» → обратно; `running` не считается в ключах 1–2, считается в ключе 3; равенство → имя.
- `statusSummary` — пример AC-49 «3 · 2 · 3»; неделя без начавшихся уроков → `started = 0`; одна часть — для «Итога части».
- `statusLabel` — «⏱ Позже · Пт 18.12» по дате Бишкека (тест в поясе UTC и UTC+6); «Идёт · 12/30».
- `weekToPart` / `partToWeek` — B, если урок B начался, иначе A (AC-52).
- `weekLabel` — «Неделя 13.12 – 20.12».
- `prefs` — `progressView` по умолчанию `'parts'`, неизвестное → `'parts'`.
- `i18n.test.ts` — ключи ru/ky.

**e2e (qa, дописать в `e2e/tests/student-progress/<role>.spec.ts`, 390px, обе темы, ru/ky, на подменённом `rpc/group_progress_week` и `rpc/group_progress`):**
- **student:**
  - AC-45: переключатель «Части / Недели», по умолчанию «Части», выбор переживает перезагрузку;
  - AC-46: строки с ячейками A/B, четыре вида статуса, «Вы»;
  - AC-49: строка итога и «Неделя идёт…»;
  - AC-50: порядок по умолчанию «Меньше всех», переключение меняет первую строку;
  - AC-51: «‹» неактивна на 8-й неделе назад;
  - AC-52: переход «Части» ↔ «Недели» сохраняет неделю;
  - AC-53: строка → `/progress/<id>`;
  - AC-54: офлайн-плашка;
  - нет горизонтального скролла.
- **ustaz:** AC-47 — статусы и строка итога в «Итоге части»; строка недели → `/progress/:id` → «Карточка ученика».
- **owner:** смоук вида «Недели».
- **outsider:** `/progress` без группы → онбординг.

### Сверка AC-45…AC-54
| AC | Где покрыт |
|---|---|
| AC-45 | `prefs.progressView`, `Segmented` в ProgressPage, vitest `prefs`, e2e |
| AC-46 | `hifz_group_progress_week`, `group_progress_week`, WeekProgressView, WeekRow, `statusLabel`, e2e |
| AC-47 | `hifz_group_progress` (`lesson.status`, `reached_on`), ProgressRow, `lessonSummary`, db-тест совпадения видов, e2e ustaz |
| AC-48 | `hifz_part_reach` (окно `row_number`), db-тест примера, отмены, границы и офлайна |
| AC-49 | `statusSummary` / `weekSummary` / `lessonSummary`, vitest, e2e |
| AC-50 | `sortWeek`, vitest примера, e2e |
| AC-51 | окна `0..56` дней и `0..16` частей в SQL, db-тест, e2e; состав — `hifz_progress_roster`, db-тест |
| AC-52 | неделя по умолчанию в `hifz_group_progress_week` (db-тест), `weekToPart` / `partToWeek` (vitest), e2e |
| AC-53 | права `group_progress_week` по ролям, точный набор ключей ученика, db-тест; строки → `/progress/:id` |
| AC-54 | `hifz_chat_reports` и урочное сообщение не трогаются (старые тесты), офлайн-кеш `useGroupProgressWeek`, e2e |

### Риски (этап 1b)
- **Производительность.** Одна оконная выборка на неделю по `readings_gym_part_idx`. `refetchInterval` 60 с у открытого экрана — как у части (GP-11). Тест нагрузки 40 × 9 × 2 × 35.
- **Утечка.** Ученику по одногруппнику отдаются только `n`, цель, статус и дата без времени. Точный набор ключей проверяется тестом.
- **«Позже» на уроке** (риск спеки). Дочитавший на уроке видит «⏱ Позже», хотя карточка показывает 30/30. Это решение спеки; граница та же, что у `on_time`.
- **Изменение GP-14 и GP-12.** Старые тесты group-progress правятся осознанно (16 частей, ключи `lesson`), остальные GP-проверки — без изменений.

### Порядок работы (этап 1b)
12. Миграция `20261220000029_group_progress_weeks.sql` и блок db-тестов «group-progress-weeks»; правка ключей `lesson` и глубины в блоке group-progress → **тесты БД зелёные** (все старые блоки тоже).
13. `prefs.ts` (`progressView`), `lib/group-progress.ts` (типы, `sortWeek`, `statusSummary`, `statusLabel`, `weekToPart` / `partToWeek`, `weekLabel`) и vitest → **vitest**.
14. `api/progress.ts` (`useGroupProgressWeek`, invalidate в `useQueueRunner`), WeekProgressView, WeekRow, переключатель видов и переходы в ProgressPage, статусы в ProgressRow, i18n ru/ky → **lint, vitest (включая i18n), build**.
15. Ручная проверка через `vite preview` + `page.route` на 390px: «Бумага» и «Ночь», ru и ky, длинные имена и «⏱ Позже · Пт 18.12» без обрезки и горизонтального скролла.
16. `docs/04-architecture.md`, финальный прогон всех проверок, самопроверка по `.claude/agents/verifier.md` (режим developer).

## Передать дальше
```
Передать дальше: developer с путями specs/student-progress.md и specs/student-progress.plan.md (этап 1b — шаги 12–16)
```
