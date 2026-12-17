# План: Прогресс группы — кто сколько прочитал
Спека: specs/group-progress.md · Ветка: feature/group-progress · Задача: https://github.com/Beknazar007/projects-hub/issues/17

## Решение
Один security-definer RPC `group_progress(p_gym, p_week, p_part)` отдаёт **всю выбранную часть сразу**: список дней (до сегодня), по каждому ученику на каждый день «прочитано за день / накоплено на конец дня / норма / выполнил», живой итог и «итог к уроку». Переключение чипов дней — без запросов, только смена части грузит новую. Состав, цель и снимок «к уроку» берутся из существующей `hifz_chat_roster` (тот же состав и те же числа, что в отчёте бота — GP-12, GP-15), норма — из `hifz_pace_target` (та же, что на «Чтении» и в напоминаниях — GP-8), границы — `hifz_week_at / hifz_current_part / hifz_part_start / hifz_part_end`. Время в логике — параметр `p_now` внутренней функции `hifz_group_progress(...)`: публичный RPC передаёт `now()`, тесты — фиксированный момент (как у `hifz_chat_reports`). RLS таблиц не трогаем: ученик читает чужие числа только через RPC, и в ответе ученику нет `user_id`, страниц, tg и т. п. (GP-17). Отброшено: (а) ослабить RLS `readings` для одногруппников — утечёт время нажатий и страницы; (б) RPC на каждый день — 5–6 запросов при листании чипов; (в) расчёт нормы на фронтенде из сырых счётчиков — вторая копия логики, риск расхождения с ботом.

Метрика охвата (спека, «Зачем»): открытие экрана пишется в `progress_views` одной строкой на (ученик, день) — внутри RPC, когда `p_week is null` (первое открытие экрана).

## Модель данных и миграции
Одна миграция: `supabase/migrations/20261217000025_group_progress.sql` (после `20261217000024_chat_report.sql`). Только добавляет объекты, данные прода не меняет.

- **Индекс** `readings_gym_part_idx on readings (gym_id, week_start, part) where kind = 'page'` — одна выборка прочтений части по всей группе (без условия на `undone_at`: снимок к уроку учитывает отменённые после `t_cut`).
- **Таблица** `progress_views (user_id uuid references profiles on delete cascade, gym_id uuid references gyms on delete cascade, day date not null, primary key (user_id, day))` — событие «открыл экран» для метрики охвата. RLS включена, политик нет, `revoke all ... from anon, authenticated` (пишет только RPC; читает только аналитика из SQL-консоли).
- **Функции:** `hifz_group_progress` (внутренняя), `group_progress` (публичная) — см. ниже.

Ручной откат:
```sql
drop function if exists public.group_progress(uuid, date, text);
drop function if exists public.hifz_group_progress(uuid, date, text, timestamptz, uuid, boolean);
drop table if exists public.progress_views;
drop index if exists public.readings_gym_part_idx;
```

### Логика `hifz_group_progress(g, p_week, p_part, p_now, p_viewer, p_staff) returns jsonb`
1. `cur_w := hifz_week_at(g, p_now)`, `cur_pt := hifz_current_part(g, p_now)`, `today := bishkek_date(p_now)`.
2. **Часть по умолчанию (GP-9)**, если `p_week is null`: сданная последней часть `(lw, lp)` = `cur_pt = 'B' ? (cur_w, 'A') : (cur_w - 7, 'B')` (как в `hifz_chat_reports`); если `p_now >= hifz_part_end(g, lw, lp)` и `bishkek_date(hifz_part_end(...)) = today` → `(w, pt) := (lw, lp)`, `focus := 'lesson'`; иначе `(cur_w, cur_pt)`, `focus := 'today'`. Плюс `insert into progress_views ... on conflict do nothing`.
3. **Проверки явной части:** `p_part not in ('A','B')` → `bad_part`; `extract(dow from p_week) <> 0` → `bad_week`; порядковый номер части `seq = (w - date '2000-01-02') / 7 * 2 + (pt = 'B')::int`; `seq(cur) - seq(w,pt)` вне `0..8` → `out_of_range` (будущее и старше 4 недель = 8 частей назад, GP-14).
4. `v_from/v_to := hifz_part_start/end(g, w, pt)`; `lesson_done := p_now >= v_to`.
5. **Состав и цель:** `select user_id, name, reps from hifz_chat_roster(g, w, pt, p_now, null)` — текущие участники-ученики с страницей на неделю `w` (GP-15), цель той недели (`week_pages.reps`, AC-15).
6. **Итог к уроку (GP-12):** если `lesson_done` — `cnt` из `hifz_chat_roster(g, w, pt, v_to, null)` → `lesson: {read, reached: read >= reps}`; иначе `lesson: null`.
7. **Прочтения по дням — одна выборка:** `select user_id, bishkek_date(read_at) d, count(*) from readings where gym_id = g and kind = 'page' and week_start = w and part = pt and (undone_at is null or undone_at > p_now) and read_at <= p_now and created_at <= p_now group by 1, 2` (условия как в ростере при `t_cut = p_now` → совпадает со `student_week`, GP-8).
8. **Дни:** `generate_series(bishkek_date(v_from), least(bishkek_date(v_to), today))` (будущих нет — GP-11). Для дня D: `before` = сумма за даты < D, `read` = за D, `total = before + read`; момент дня `t_D := least(case when D = today then p_now else (D + time '23:59') at time zone 'Asia/Bishkek' end, v_to - interval '1 second')` — день урока считается внутри сдаваемой части; `norm := hifz_pace_target(reps, total, before, t_D, v_from, v_to)`; `done := read >= norm`; `goal := before >= reps` (норма 0 из-за набранной цели → «✓ цель»). Пример GP-10 (Вт: before 12, дни Вт–Чт = 3 → ceil(18/3) = 6) проверяется тестом.
9. **Ответ** (ученики — по имени, сортировку по выбранному дню делает фронтенд):
```json
{ "week_start": "2026-12-13", "part": "A", "from": 0, "to": 0, "today": "2026-12-16", "server_now": 0,
  "focus": "today|lesson", "lesson_done": false, "lesson_at": 0,
  "prev": {"week": "...", "part": "B"} | null, "next": {...} | null,
  "days": ["2026-12-13", "..."], "group_assigned": true, "staff": false,
  "students": [ { "name": "...", "me": true, "reps": 30, "total": 17,
                  "lesson": {"read": 30, "reached": true} | null,
                  "days": [ {"date": "...", "read": 6, "total": 12, "norm": 6, "done": true, "goal": false} ] } ] }
```
   `user_id` в строке ученика — **только при `p_staff`** (для перехода в карточку, GP-21). Время — мс эпохи, как в `student_week`. `prev` = null на `seq` 8 назад, `next` = null на текущей части. `group_assigned` = `(ensure_group_week(g, w)).page_a is not null` — без номера страницы (GP-7).

## RPC и доступ
| Функция / таблица | Кто может | Вход | Выход | Ошибки |
|---|---|---|---|---|
| `group_progress(p_gym uuid, p_week date default null, p_part text default null)` — security definer, `set search_path = public`, `#variable_conflict use_column`; `revoke from public, anon`, `grant to authenticated` | **ученик** своей группы — да, без `user_id` в строках; **устаз / владелец** своей группы — да, с `user_id`; устаз/владелец/ученик **другой** группы, **посторонний**, **удалённый** (нет строки `gym_members`) → `forbidden`; **аноним** — нет execute | группа; неделя и часть (null — по умолчанию GP-9) | jsonb выше | `not_authenticated` (нет `auth.uid()`), `forbidden` (`p_gym is null` или нет `gym_members(gym_id = p_gym, user_id = auth.uid())`), `bad_part`, `bad_week`, `out_of_range` |
| `hifz_group_progress(g, p_week, p_part, p_now, p_viewer, p_staff)` — security definer | никто из клиентов: `revoke from public, anon, authenticated` (только из `group_progress` и тестов под суперпользователем) | — | jsonb | те же, кроме прав |
| `progress_views` | RLS вкл., политик нет; `anon`, `authenticated` — ни select, ни insert/update/delete | — | — | `permission denied` |
| `readings`, `week_pages`, `student_settings`, `profiles`, `errors`, `hifz_goals` | **без изменений** (GP-19): ученик не видит чужих строк напрямую | | | |

`p_staff` вычисляет публичный RPC: `is_group_staff(p_gym)`; `p_viewer = auth.uid()` → флаг `me`.

## Изменения по файлам
| Файл | Что сделать |
|---|---|
| `supabase/migrations/20261217000025_group_progress.sql` | индекс, `progress_views`, `hifz_group_progress`, `group_progress`, гранты; шапка с описанием и ручным откатом |
| `supabase/tests/db.test.mjs` | блок «Этап 9 (group-progress)» на отдельной `freshDb()` — см. «Тесты» |
| `apps/web/src/lib/api/progress.ts` (новый) | типы `GroupProgress`, `ProgressStudent`, `ProgressDay`; `useGroupProgress(gid, sel?: {week, part})`: `rpc('group_progress')`, `queryKey ['group_progress', gid, week ?? 'auto', part ?? '']`, `refetchInterval: 60_000`, `refetchOnWindowFocus: true` (GP-11); кеш последнего ответа в localStorage `kz.progress.<uid>.<week|auto>.<part>` с `_fetchedAt` (GP-16, как `useStudentWeek`) |
| `apps/web/src/lib/api/reading.ts` | в `onFlushed` добавить ключ `'group_progress'` к инвалидации — своя строка обновляется после отправки нажатий (GP-16) |
| `apps/web/src/lib/group-progress.ts` (новый) | чистые функции: `sortRows(students, dayIdx)` (GP-6: total на конец дня ↓, read ↓, имя по `localeCompare`); для режима итога — по `lesson.read` ↓, имя; `summary(students, view)` → `{k, n}` (норма / дошли); `dayLabel(date, today, t)` → «Сегодня» / «Вчера» / «Пн 15»; `partLabel(week, part, days)` → «Часть A · 14.12–18.12» (через `partBounds`, `ddmm`); `barPct(n, reps)` = min(100, n/reps·100); `initialView(resp)` → индекс дня или `'lesson'` |
| `apps/web/src/lib/group-progress.test.ts` (новый) | vitest — см. «Тесты» |
| `apps/web/src/features/progress/ProgressPage.tsx` (новый) | экран GP-3: заголовок + «Назад» (`isStaff(me.role) ? '/students' : '/week'`), переключатель части ‹ › (по `prev`/`next`, кнопки ≥44×44, `disabled` без значения), лента чипов `overflow-x-auto` в своём контейнере (страница без горизонтального скролла), чип «Итог к уроку» (неактивен при `!lesson_done` с подписью «Урок Чт 21:00 — итог появится…», `weekdayTime(to)`), строка итога, список, пустое состояние (GP-7), плашки «Нет сети — данные на ЧЧ:ММ» / «Не отправлено: n» (ученик, `useQueueOps(uid)` без `ackedAt`), «Не удалось загрузить» + «Повторить». Смена части → `initialView` новой части (GP-14). Комментарий: строки ученика — не ссылки (GP-18) |
| `apps/web/src/features/progress/ProgressRow.tsx` (новый) | строка GP-4/GP-5: имя `truncate`, метка «Вы» и `bg-accent/10` при `me`; «n/цель» + полоса (`bg-ok` при n ≥ цель, «✓»); справа «Сегодня x/норма» + «✓» / «✓ цель»; в режиме итога — «итог/цель» и «✓ Дошёл» / «Не дошёл». Для staff — `<button>` с `nav('/students/'+user_id)` (GP-21), для ученика — `<div>` без обработчиков. Только классы темы, без hex |
| `apps/web/src/app/App.tsx` | lazy `ProgressPage`; `<Route path="progress">` внутри `AppLayout` (под `RequireMember`, **вне** `RequireStudent`/`RequireStaff`) — без группы редирект на онбординг как у остальных (GP-23) |
| `apps/web/src/features/reading/WeekPage.tsx` | первой карточкой под заголовком — кнопка-карточка «Прогресс группы / Кто сколько прочитал ›», `min-h-12`, `nav('/progress')` (GP-1) |
| `apps/web/src/features/students/StudentsPage.tsx` | под `GroupPageBlock` — кнопка «Прогресс группы», `min-h-12`, `nav('/progress')` (GP-2) |
| `apps/web/src/lib/i18n/ru.ts`, `ky.ts` | раздел `progress`: title, subtitle, back, partLabel, today, yesterday, lessonTotal, normDone `{k} из {n}`, reachedCount, reached, notReached, goalDone «✓ цель», you, lessonSoon `{when}`, noPage, offlineAt `{time}`, loadFail, retry, pending (можно переиспользовать существующие `reading.*`, если строки совпадают); ky — в стиле `T.ky` |
| `components/ui/SideNav.tsx`, `BottomNav.tsx` | **без изменений** (решение 2 спеки) |
| `e2e/tests/group-progress/{student,ustaz,outsider}.spec.ts` | пишет qa (ниже — что проверять); developer добавляет мок `rpc/group_progress` в стенд `e2e/`, если стенд мокает RPC по списку |

## Тесты
**db.test.mjs** (отдельная БД, неделя Вс 2026-03-01, уроки Вс 18:00 / Чт 21:00; роли: own, ust, s1…s4, s_pers (личная страница), nop (без страницы), gone (удалён), own2/ust2/z (группа 2), out (посторонний)):
- безопасность: обе функции `security definer` + `search_path=public`; RLS на `progress_views`; индекс существует.
- права `group_progress` (GP-20…23): ученик своей группы — ok; ученик/устаз/владелец группы 2 на группу 1 → `forbidden`; посторонний → `forbidden`; удалённый (после `delete from gym_members`) → `forbidden`; `p_gym null` → `forbidden`; authenticated без sub → `not_authenticated`; аноним → `permission denied`. Устаз и владелец своей группы — ok.
- `hifz_group_progress`: ученик, устаз, аноним → `permission denied`. `progress_views`: ученик, устаз, аноним — select/insert → `permission denied`.
- **GP-17 — точный набор ключей** для ученика: строка `{name, me, reps, total, lesson, days}`, день `{date, read, total, norm, done, goal}`; ни `user_id`, ни `tg_id`, `page_a`, `personal`, `a_passed` нигде в `JSON.stringify` ответа; у устаза в строке дополнительно только `user_id`. `me = true` ровно у вызывающего; у устаза `me` у всех false.
- состав (GP-15, = CR-26): own, ust, nop, gone не в списке; s_pers (личная страница) есть; группа 2 — по странице группы.
- **GP-10 пример** (через `hifz_group_progress(..., p_now)` под суперпользователем): s1 читал Вс 6 (после урока), Пн 6, Вт 5 → день Пн `{read 6, total 12, norm 6, done true}`, Вт `{read 5, total 17, norm 6, done false}`; часть набрана раньше (цель 20, личная) → `norm 0, done true, goal true`; отменённые и `kind = 'goal'` не считаются.
- GP-11: при `p_now` = Вт дни только Вс…Вт; для части в прошлом — Вс…Чт (5 дней), B — Чт…Вс (4).
- **GP-12:** при `p_now` после Чт 21:00 `lesson.read` каждого = `cnt` из `hifz_chat_roster(g, W, 'A', part_end, null)`; прочтения после начала урока не входят; `reached` = read ≥ reps. До урока `lesson = null`, `lesson_done = false`.
- **GP-9:** `p_week null` в Чт 21:30 → `part 'A'`, `focus 'lesson'`; в Пт 10:00 → `part 'B'`, `focus 'today'`; во Вт → текущая A, `focus 'today'`. Строка в `progress_views` появилась одна (повторный вызов не дублирует).
- **GP-14:** `prev`/`next`; явная будущая часть → `out_of_range`; 8 частей назад — ok, 9 → `out_of_range`; `bad_part`, `bad_week` (не воскресенье).
- GP-15: цель прошлой недели — из `week_pages.reps` той недели после смены `student_settings`.
- GP-7: группа без страницы недели → `students = []`, `group_assigned = false`.
- **GP-8:** на реальном `now()` (неделя `hifz_week_at(g, now())`): 3 ученика (цель группы 30, личная цель 20 через `set_student_reps`, личная страница через `assign_page`), прочтения `now() - 1 min` в текущей части; для каждого `group_progress` (день «сегодня») `total = student_week.parts[pt].count`, `read = .today`, `norm = hifz_pace_target(reps, count, before_today, now(), from, to)`.
- GP-19 регресс: ученик по-прежнему не читает чужие `readings`, `week_pages`, `student_settings` (пустой select) и получает `forbidden` на `assign_page`, `set_group_page`, `set_part_verdict`, `set_student_reps`.

**vitest** (`lib/group-progress.test.ts`): сортировка GP-6 (равенство total → по read → по имени, ru и ky имена); сортировка итога; `summary` для дня и итога, включая «0 из n» (GP-7); `dayLabel` — Сегодня/Вчера/«Пн 15» через границу суток по Бишкеку (телефон в другом поясе); `partLabel` «Часть A · 01.03–05.03»; `barPct` (0, >100 % → 100, reps 0 не делит на ноль); `initialView` — `focus 'lesson'` → итог, иначе последний день; прошедшая часть → итог. Тест ключей i18n проходит (GP-25).

**e2e** (qa, моки `rpc/group_progress`, 390px, «Бумага»/«Ночь», ru/ky):
- student: карточка на «Неделе» ≥48px → `/progress` (GP-1); порядок блоков GP-3; строка «Вы» выделена (GP-5); обе цифры видны (GP-4); сортировка (GP-6); чип «Вт» меняет цифры (GP-10); нет будущих чипов (GP-11); «Итог к уроку» неактивен с подписью (GP-13); ‹ › (GP-14); строки не кликабельны, нет кнопок устаза (GP-18); офлайн — плашка «Нет сети…» из кеша и «Не отправлено» (GP-16); нет горизонтального скролла страницы (GP-3).
- ustaz: кнопка на «Ученики» ≥48px (GP-2); при `focus 'lesson'` открыт итог «✓ Дошёл / Не дошёл» без колонки дня (GP-9, GP-12); клик по строке → `/students/:id` (GP-21); «Назад» → `/students`.
- outsider: без группы `/progress` → онбординг (GP-23); ответ `forbidden` → «Не удалось загрузить» + «Повторить».
- GP-24: прогон существующих e2e hifz и chat-report — зелёный.

## Покрытие критериев
GP-1 WeekPage · GP-2 StudentsPage · GP-3 ProgressPage + e2e · GP-4/5 ProgressRow · GP-6 `sortRows` · GP-7 RPC `group_assigned` + экран · GP-8 тест БД на now() · GP-9 `focus` · GP-10 шаг 8 + тест · GP-11 дни до today + refetch 60 с/фокус · GP-12 шаг 6 + сверка с ростером · GP-13 чип неактивен · GP-14 `prev/next`, `out_of_range` · GP-15 ростер · GP-16 кеш + плашки · GP-17 тест ключей · GP-18 строки-div · GP-19 RLS без изменений + регресс-тест · GP-20…23 проверка членства + тесты · GP-24 бот и функции не меняются + регресс e2e · GP-25 i18n.

## Риски
- **Производительность.** На один вызов: 2 прохода `hifz_chat_roster` (у каждого `ensure_week` + count на ученика; ~40 учеников — десятки мс) и одна групповая выборка по новому индексу. Экран дёргает RPC раз в 60 с только пока открыт; чипы — без запросов. Второй проход ростера — только для прошедших частей.
- **Запись в RPC.** `ensure_week` дописывает недели учеников (как уже делают `student_week`, `group_students`, ростер) — функция `volatile`, а не `stable`. Плюс `progress_views` — одна строка на ученика в день.
- **Безопасность.** Security definer обходит RLS — единственная защита: проверка членства в начале `group_progress` и белый список ключей ответа (тест GP-17). Внутренняя функция без грантов. `user_id` ученикам не отдаётся.
- **Приватность.** Ученики видят числа отстающих — решение человека (вопрос 3), мест и медалей нет.
- **Прод.** Миграция только добавляет; cron и бот не меняются.
- **Время.** Все «сегодня» — `bishkek_date(p_now)` в БД и `dateKey` во фронтенде; `toISOString()` не использовать.

## Порядок работы
1. Миграция `20261217000025_group_progress.sql` (индекс, таблица, две функции, гранты). → `cd supabase/tests && npm test` зелёный (старые тесты не сломаны).
2. Блок тестов БД «Этап 9» по списку выше (права всех ролей, ключи GP-17, GP-8, GP-9, GP-10, GP-12, GP-14, GP-15). → `npm test` зелёный.
3. `lib/group-progress.ts` + `group-progress.test.ts`; строки `progress.*` в `ru.ts`/`ky.ts`. → `npm run lint && npm test` зелёные.
4. `lib/api/progress.ts` (хук, кеш), инвалидация в `reading.ts`. → `npm run lint && npm test`.
5. `ProgressPage.tsx`, `ProgressRow.tsx`, маршрут в `App.tsx`, карточка на `WeekPage`, кнопка на `StudentsPage`. → `npm run lint && npm test && npm run build` зелёные.
6. Ручная проверка через `vite preview` + моки (как в CLAUDE.md): 390px, обе темы, ru/ky, ученик/устаз, офлайн. → без горизонтального скролла, скриншоты для reviewer.
7. Обновить `pipeline/group-progress.json` (artifacts, history, next: reviewer). Коммит/пуш — только по указанию человека.
