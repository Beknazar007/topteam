# Независимая проверка: student-progress

## developer · попытка 1 — 2026-12-19 — ПОДТВЕРЖДЕНО
Перезапущено на `feature/student-progress` @ 475bb97: db tests 1358 OK / 0 FAIL, exit 0 · lint ok · vitest 34 файла, 272 passed · build ok, check-dist: SHA-256 мусхафа совпадает · скриншоты 390px на стенде (PGlite + vite preview, playwright из scratchpad): 12 экранов × 2 темы (paper/ru, night/ky).

| Утверждение агента / пункт списка | Что увидел | Итог |
|---|---|---|
| Ветка `feature/student-progress`, git status чистый, без пуша/мержа | ветка верная, status пустой, 10 коммитов d4b9c54…475bb97 поверх main | ✓ |
| Шаг 1: миграция 027 + db-тесты этапа 1, GP-17 | `20261219000027_student_progress.sql`, блок «Этап 10» в db.test.mjs, GP-17: `ROW_KEYS` += `user_id`, из `FORBIDDEN` убраны `user_id`, `V.s1`, `V.s2` | ✓ |
| Шаг 2: prefs `progressOrder`, group-progress order, Segmented `ariaLabel`, ProgressPage/Row | все файлы в диффе; на экране «Прогресс группы» переключатель «↓ Больше всех / ↑ Меньше всех», выбрано «Меньше всех» (Нурлан 0/30 выше Бакыта 3/30) | ✓ |
| Шаг 3: `lib/period.ts` + тест | есть оба файла | ✓ |
| Шаг 4: api/student-progress, StudentProgressPage, PeriodSheet, ProgressChart, ProgressTasks, роут, WeekPage, StudentCard, i18n | все файлы в диффе; `/progress/:id` открывается у ученика (себя и одногруппника) и у устаза | ✓ |
| Шаги 6–8: миграция 028 (таблицы, RLS, цепочка, RPC плана, напоминания, отчёт, cron, claim_notifications) | `20261219000028_group_plan.sql`, блок «Этап 11» в db.test.mjs | ✓ |
| Шаг 9: `renderPlanReport` + vitest | в `chat-report-texts.ts` упоминания через `mention()`, пустой список пропускается, `pack` ≤ 3 сообщений; `chat-report-texts.test.ts` в диффе | ✓ |
| Шаг 10: me.ts, api/plan, lib/plan, PlanPage, PlanSheet, PlanWeekSheet, PlanCard, StudentsPage, PlanRemindersSwitch, роут `plan`, i18n | все файлы в диффе, экраны открываются | ✓ |
| Шаг 11: docs/04-architecture.md | изменён (+13) | ✓ |
| Лишние файлы, секреты, отладка | лишних нет (pipeline/specs — артефакты конвейера); `.env*`, `sbp_`, `service_role`, JWT, дампов нет; `console.log` только в харнесе db.test.mjs (вывод OK/FAIL) | ✓ |
| Тесты БД 1358 OK, exit 0 | 1358 OK, 0 FAIL, «Все проверки БД прошли», exit 0 | ✓ |
| lint, vitest 34/272, build, check-dist | совпадает | ✓ |
| Миграции только новые | `git diff --name-status … -- supabase/migrations`: только `A` для 027 и 028; они идут после 026 | ✓ |
| RPC: права каждой роли | `student_progress`: себя, одногруппник, устаз и владелец своей группы; устаз, владелец и ученик группы 2, посторонний, удалённый, несуществующий — `forbidden`; владелец — `not_a_student`; аноним — отказ прав. `group_plan`: участники ✓, чужие — `forbidden`, аноним — denied. create/update/delete/set_plan_week/preview: ученик, устаз группы 2, посторонний, удалённый — `forbidden`, аноним — denied. Внутренние функции: execute запрещён ученику, устазу, постороннему, анониму | ✓ |
| RLS, security definer, гранты | `student_progress_views`, `group_plans`, `group_week_overrides` — `enable row level security`; select-политика `is_gym_member` и запрет записи покрыты тестами; у всех функций `security definer set search_path = public`; у публичных `revoke from public, anon` + `grant to authenticated`; у внутренних `revoke from public, anon, authenticated`; `claim_notifications` — только service_role | ✓ |
| Одногруппнику — только цифры | в SQL базовый ответ собирается отдельно, а `tasks` добавляется только при `p_full`; тест AC-14 сверяет точный набор ключей и отсутствие tg_id/user_id/страниц/комментариев; экран одногруппника: только плитки, график, итоги плана, без «Заданий за период» | ✓ |
| `user_id` одногруппников, упоминания в отчёте, мягкое удаление, 13:00 и 05:00–21:00, порядок «Меньше всех» | `hifz_group_progress` отдаёт `user_id` всем; `mention()` в `renderPlanReport`; `delete_group_plan` выставляет `deleted_at`; `remind_at default '13:00'`, check 05:00–21:00 и `invalid_time` в RPC; prefs по умолчанию `'least'`, на экране выбрано «Меньше всех» | ✓ |
| Нет `toISOString()` для «сегодня», hex, service_role во фронтенде | в добавленных строках `apps/` и `supabase/functions` ничего не найдено | ✓ |
| 390px без горизонтального скролла, темы, ru/ky | scrollWidth = 390 на всех 24 снимках: /students без плана и с ним, шторка «План группы», /plan (устаз и ученик), /progress (устаз и ученик), /progress/:id (себя, одногруппник, устаз), /week с PlanCard, /more. Ошибок и пустых экранов нет; ky-строки на месте | ✓ |
| Исправлен механизм тестов БД (счётчик FAILS) | `ok`, `expectErr`, `expectCode`, `expectDenied` вызывают `fail()` (FAILS++), в конце `if (FAILS) process.exitCode = 1`. Сам сброс exitCode в PGlite не воспроизводил | ✓ (код), причина не проверялась |
| Отклонения: 70 недель вместо 60, доп. функции `hifz_plan_summary`, `hifz_group_plan_json`, `hifz_plan_notify`, `p_new` у `hifz_plan_check`, прошлые недели при создании плана не создаются | 70 — в `hifz_plan_parts` (`n >= 70`, причина в комментарии); три доп. функции внутренние, с revoke; у `hifz_plan_check` 7-й параметр boolean | ✓ |
| Устаревший e2e GP-21 | `e2e/tests/group-progress/ustaz.spec.ts` GP-21 называется «user_id есть только у устаза» — это противоречит новой спеке; править будет qa | ✓ (отчёт верен) |
| Итерация > 1 | первая итерация, `reviews/student-progress.md` нет | не применимо |

Расхождения в работе: нет.
Поправки к отчёту: нет.

Заметки для reviewer (не блокируют):
1) В «Ночи» выбранный сегмент «Апта» у Segmented почти сливается с фоном. Стиль старый, не из этой фичи.
2) ky-тексты отчёта плана и напоминаний помечены ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ.

## qa · попытка 1 — 2026-12-19 — ПОДТВЕРЖДЕНО
Перезапущено: `npx playwright test tests/student-progress tests/group-progress` → 78 passed, 0 failed (1.6 мин) · весь набор `npx playwright test` → 180 passed, 9 failed (5.7 мин) · `tests/hifz` на чистом `main` (отдельный worktree) → 93 passed, 9 failed — те же 9 тестов

| Утверждение агента / пункт списка | Что увидел | ✓ / ✗ |
|---|---|---|
| Коммит f1b7632 — только `e2e/` и `pipeline/student-progress.json` | `git show --stat f1b7632`: 7 файлов в `e2e/tests/{student-progress,group-progress}/` + `pipeline/student-progress.json`; код приложения не тронут | ✓ |
| 56 новых тестов: student 27, ustaz 19, owner 4, outsider 6 | подсчёт `test(` по файлам: 27 / 19 / 4 / 6 | ✓ |
| Обновлены group-progress GP-6, 9, 10, 17, 18, 21 | в диффе изменены `group-progress/{student,ustaz}.spec.ts`; GP-17/18/20 и оба GP-21 переписаны под AC-2 (строки → `/progress/<id>`, `user_id` есть у всех) | ✓ |
| Тесты фичи: 78 passed, 0 failed | 78 passed | ✓ |
| Весь набор: 180 passed, 9 failed; все 9 в `hifz` и так же падают на main | 180 / 9; список совпадает с отчётом (outsider AC-4; student AC-21, AC-23, AC-24, AC-25 ×2, group-page; ustaz AC-10, AC-11). На `main` падают ровно эти 9 — не регрессия фичи | ✓ |
| Покрытие AC | В названиях тестов есть AC-1, 2, 2a, 2b, 2c, 3–29, 31–34, 36–43. Нет AC-30 (точный пример — проверен в `db.test.mjs`), AC-35 (в спеке «перенесён»), AC-44 (содержание, не поведение) — названы в отчёте с причиной | ✓ |
| Тесты по ролям | student: AC-1/2/2a–c/4–15/24/25/29/31/36/39; ustaz: AC-2/3/4/11/16–28/32–34/37/38/40/43; owner: AC-2/3/16/18/19/24/26/36; outsider: AC-17/36/41/42 | ✓ |
| Нет test.only / fixme / skip / waitForTimeout | grep по `student-progress/` и `group-progress/` — пусто | ✓ |
| В каждом тесте есть expect | скрипт по телам тестов: у всех 56 + изменённых group-progress есть `expect`/`expectRpcError` | ✓ |
| Запреты | ученик: create/update/delete/set_plan_week/preview — `forbidden` (AC-39), карточка `/students/:id` закрыта, RPC устаза — `forbidden` (AC-15); посторонний, ученик и владелец другой группы, несуществующий — `forbidden`, аноним — `permission denied` (AC-17, AC-41, AC-42); удалённый из группы — `forbidden` и редирект на онбординг; без входа → `/login`; одногруппник — точный набор ключей ответа без `tasks`, `tg_id`, страниц и комментариев (AC-14) | ✓ |
| Мобильный проект | `playwright.config.ts`: один проект `mobile` = Pixel 7, 390×844; все тесты фичи идут в нём | ✓ |
| Нет адресов прода | grep `topteam-kl7`, `ayvhxjbhfypzixnuwshy` в тестах фичи — пусто | ✓ |
| Три первых падения — ошибки тестов (AC-6/7, AC-14, AC-37) | Сейчас эти тесты зелёные и проверяют то, что требует спека: AC-14 — точный набор ключей, AC-37 — Вс 23:59, «прочитали / не прочитали» с tg_id, один отчёт в неделю. Сами прежние падения не воспроизвести — проверено только текущее состояние | ✓ (по текущему коду) |
| Багов фичи нет | ни одного упавшего теста фичи; 9 упавших `hifz` падают так же на `main` | ✓ |

Расхождения в работе: нет.
Поправки к отчёту: нет.

Заметка (не блокирует): 9 тестов `e2e/tests/hifz` красные и на `main` (зависят от дня недели или части). Это старый долг набора, не этой фичи. Его стоит завести отдельной задачей в хабе.

## developer · этап 1b (шаги 12–16) · попытка 1 — 2026-12-21 — ПОДТВЕРЖДЕНО
Перезапущено: db tests 1428 OK / 0 FAIL · lint чисто · vitest 34 файла, 289 passed · build ok (SHA мусхафа совпадает) · скриншоты 390px через стенд e2e (временный spec, удалён).
| Утверждение агента / пункт списка | Что увидел | ✓ / ✗ |
|---|---|---|
| Коммиты c74e94f…e244cac поверх facc7ac | `git log` — 5 коммитов в этом порядке, откатов нет; в статусе только правки человека reviewer.md/verifier.md | ✓ |
| Миграция 029 только добавлена | `git diff --name-status main...HEAD -- supabase/migrations` — все `A`; номер 029 больше 028 | ✓ |
| security definer + search_path, права | все функции с `set search_path = public`; `hifz_part_reach/status`, `hifz_group_progress(_week)` — revoke у public/anon/authenticated; `group_progress_week` — grant только authenticated; тесты: аноним, ученик, устаз, посторонний → permission denied; есть тесты «security definer с search_path» | ✓ |
| Тесты БД покрывают AC-47/48/51/52/53, нагрузку, миграцию поверх данных | в выводе: AC-48 (отмена → late с датой нового 30-го; Сб 29 → missed), «ровно в начало урока → Вовремя», нагрузка (неделя 19 мс, часть 75 мс, 25 200 прочтений), «миграция 29 применяется поверх данных прода», «readings, week_pages, progress_views целы» | ✓ |
| Файлы 1b | diff facc7ac..HEAD: WeekProgressView, WeekRow, ProgressPage/Row, api/progress, api/reading, group-progress(+test), prefs(+test), ru/ky, 029, db.test.mjs, docs, spec/plan — всё в плане 1b | ✓ |
| Нет секретов, hex, toISOString, console.log, debugger в добавленных строках | grep по диффу apps+migrations — пусто | ✓ |
| 390px без горизонтального скролла | стенд, Pixel 7 390px: у ученика и устаза «Части» и «Недели» открываются, `expectNoHScroll` прошёл; снимки прочитаны (строки A/B с «Идёт · 0/30», переключатели, нижнее меню не перекрывает) | ✓ |
| Отклонения названы | hifz_part_status, «нет страницы» только без учеников, nbsp, колонка 112px — указаны | ✓ |
| 5 e2e group-progress устарели | не проверял (запуск e2e — работа qa); принято как известное | не проверялось, не блокирует |
Не проверено отдельно: тёмная тема и ky на экране (по tests i18n сверка ключей прошла).
Расхождения в работе: нет.
Поправки к отчёту: нет.

## qa (этап 1b) · попытка 1 — 2026-12-21 — ПОДТВЕРЖДЕНО
Перезапущено: playwright весь набор — 203 passed, 0 failed; student-progress + group-progress — 92 passed.
| Утверждение / пункт | Что увидел | Оценка |
|---|---|---|
| Коммит f55d536 — только e2e/tests/* и pipeline; код приложения не менялся; facc7ac не откачен | 10 файлов: все в e2e/tests/* и pipeline/student-progress.json; facc7ac — предок HEAD | ✓ |
| 203 passed / 92 passed | совпало | ✓ |
| AC-45…AC-53 покрыты, 15 новых тестов, GP-9/10/12/14/25 обновлены | тесты `AC-45…AC-53` есть в student/ustaz/owner/outsider; GP-9/12/14 помечены «изменены AC-47/49/51» | ✓ |
| hifz AC-21 / ustaz AC-10 — изменена только проверка чипа темпа | дифф: только условная проверка «по плану» по «Сегодня n/норма» | ✓ |
| AC-54 и равенство AC-50 не покрыты | названы в «не покрыто»; AC-54 есть в hifz-наборе | ✓ |
| Нет only/fixme/skip/waitForTimeout; адресов прода нет | в диффе новых waitForTimeout нет (старые в hifz/student.spec.ts — ожидание задержки приложения); прод-адресов нет | ✓ |
| Запреты: RPC forbidden постороннему/ученику/чужому владельцу/устазу чужой группы | AC-53 в outsider/ustaz/student | ✓ |
| Проект Pixel 7 (mobile) | прогон идёт в проекте [mobile] | ✓ |
| Багов нет | ни одного упавшего | ✓ |
Расхождения в работе: нет.
Поправки к отчёту: нет.
