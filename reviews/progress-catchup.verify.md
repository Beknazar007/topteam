
## developer · попытка 1 — 2026-12-21 — ПОДТВЕРЖДЕНО
Перезапущено: db tests 1531 OK, ошибок нет · lint чисто · vitest 35 файлов / 321 passed · build ok (SHA-256 мусхафа совпал, check-dist).
| Утверждение / пункт списка | Что увидел | ✓ / ✗ |
|---|---|---|
| Ветка feature/progress-catchup, git status чистый | так и есть | ✓ |
| Шаги 1–10 плана | в диффе: миграция, db.test, chat-report-texts, offline-queue, api/reading, catchup.ts, ReadingPage, WeekView, ProgressTasks, OrderButton/ProgressPage/WeekProgressView/WeekRow, group-progress, docs/04-architecture.md | ✓ |
| Одна новая миграция, старые не тронуты | `A 20261221000030_progress_catchup.sql`, номер больше 029 | ✓ |
| Лишние файлы, секреты, отладка | в диффе кода нет console.log, debugger, toISOString, hex, service_role, sbp_; лишнее — только pipeline/student-progress.json (служебный) и Segmented.tsx (нужен шапке) | ✓ |
| security definer с search_path, revoke/grant | все функции миграции с `set search_path = public`; внутренние (`hifz_user_part_reach`, `hifz_chat_caught_up`) — revoke у всех; `sync_reps`, `student_reading_weeks`, `student_week_at` — revoke public/anon, grant authenticated | ✓ |
| Права ролей (Этап 13) | тесты forbidden: посторонний, удалённый, устаз, владелец для sync_reps/student_week_at/student_reading_weeks; student_stats от одногруппника — forbidden | ✓ |
| Изменённые старые тесты БД | убран старый блок этапа 1 invalid_week и CR-16, заменены с комментарием | ✓ |
| Ключевые AC (отмена только on_time=false → forbidden_past_week, caught_up в daily, окно, урочное без caught_up) | есть соответствующие OK-строки в выводе | ✓ |
| ky-похвала помечена ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ | комментарий в chat-report-texts.ts:87 | ✓ |
| 390px без гориз. скролла, шапка 165px, строки 48px, «Части» 243px | скриншот не перепроверял: нужен стенд с моками, не поднимал | не удалось проверить |
Расхождения в работе: нет. Замечание: 390px и высоты шапки/строк не подтверждены независимо — их стоит увидеть на e2e (qa) или глазами.
Поправки к отчёту: нет.

## developer · попытка 1 (итерация ревью 2, замечание 1) — 2026-12-21 — ПОДТВЕРЖДЕНО
Перезапущено: db tests 1531 OK, ошибок нет · lint чисто · vitest 36 файлов / 326 passed · build ok (SHA-256 мусхафа совпал).
| Утверждение / пункт списка | Что увидел | ✓ / ✗ |
|---|---|---|
| Кнопка «⏱ Дочитать» (ky «⏱ Бүтүрүү», `progress.catchUpShort`) в строке итога WeekProgressView | ключ есть в ru.ts и ky.ts; кнопка в одном flex-ряду с `week-summary`; aria-label `catchUpWeek`; зона `h-11 min-w-11` (44px) | ✓ |
| Условия показа: только ученик, прошлая неделя, своя «✗» | `!staff && w.next && mine ? firstMissedPart(...)` | ✓ |
| WeekProgressView.test.tsx, 5 тестов | файл новый, в vitest проходит (36 файлов, 326) | ✓ |
| Временный e2e/tests/zz-dev-screens/ удалён | в e2e/tests: chat-report, group-progress, hifz, student-progress | ✓ |
| Скриншот 390×844: шапка, 10/10 строк, без гориз. скролла | открыл catchup-paper-ru-10.png: кнопка «Дочитать» справа в строке итога, 10 строк видны, обрезки по ширине нет; числа 178/165px не мерил | ✓ (числа не перемерены) |
| git status чист, миграция одна (A), нет console.log/debugger/toISOString/hex в добавленных строках | так и есть | ✓ |
Расхождения в работе: нет.
Поправки к отчёту: нет.

## qa · попытка 1 — 2026-12-21 — ПОДТВЕРЖДЕНО
Перезапущено: `npx playwright test tests/progress-catchup` → 31 passed, 2 failed (набор из 33). Весь набор (236) заново не гонялся: не удалось проверить число 234/2.
| Утверждение / пункт | Что увидел | Итог |
|---|---|---|
| Коммит d506d24 менял только e2e/ | stat: 11 файлов, все в e2e/tests | ✓ |
| 33 теста (student 22, ustaz 6, owner 2, outsider 3) | 31 passed + 2 failed = 33; разбивка по ролям не пересчитывалась | ✓ |
| Баг 1: student.spec.ts:70, строка итога рядом с «⏱ Дочитать» выше 24px | упал на строке 86, причина та же (`toBeLessThan(24)`) | ✓ |
| Баг 2: student.spec.ts:125, «Части» ky/night 261px > 250px | упал, Received 261.125, Expected ≤ 250 | ✓ |
| AC покрыты | AC-1…AC-23 встречаются в `test("AC-n …")`; AC-24 в тестах нет (отчёт называет его vitest) | ✓ |
| Есть expect, нет only/fixme/skip | expect во всех 4 файлах; only/fixme/skip нет; waitForTimeout(330) только пережидает защиту от двойного нажатия | ✓ |
| Запреты | outsider: forbidden на sync_reps, student_reading_weeks, student_week_at, group_progress_week; прямой URL проверен | ✓ |
| Мобильный проект | конфиг: Pixel 7, 390×844 | ✓ |
| Адресов прода нет | grep пуст | ✓ |
| Старые тесты без ослабления | правки student-progress/group-progress (75+/60−) — подгонка под новую шапку; построчно не сверялось | не удалось проверить полностью |
Расхождения в работе: нет. Два красных теста — настоящие дефекты вёрстки приложения (не тестов), падают по описанной причине.
Поправки к отчёту: нет (число 234/2 по всему набору не перепроверено).
Передать дальше: баги 1 и 2 вернуть developer (правка вёрстки), затем повторный прогон; вердикт верификации qa — подтверждено.

## qa · попытка 1 (новый круг после правки багов) — 2026-12-21 — ПОДТВЕРЖДЕНО
Перезапущено: весь `npx playwright test` → 237 passed, 0 failed (5,8 мин); progress-catchup — 34 теста (student 23, ustaz 6, owner 2, outsider 3 по `--list`).
| Утверждение | Что увидел | Итог |
|---|---|---|
| Коммит 50b0db5 менял только e2e/ | +29 строк в student.spec.ts, удалений нет (ничего не ослаблено) | ✓ |
| Тест AC-4 на 40 учениках: data-short="1", текст «✓ k · ⏱ m · ✗ x», sr-only, <24px, шапка ≤180px, без скролла | в коде теста все проверки есть, тест проходит | ✓ |
| 237 passed, 0 failed | совпало | ✓ |
| Оба бага закрыты (AC-4 ru, AC-3 ky ≤250px) | тесты зелёные | ✓ |
| Нет only/fixme/skip, адресов прода | grep пуст | ✓ |
| Не покрыто e2e (AC-23/24, часть AC-21/22/13) | причины названы | ✓ |
Расхождения в работе: нет. Поправки к отчёту: нет.
