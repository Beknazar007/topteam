# План: Компактный «Прогресс группы» и дочитывание прошлых недель
Спека: specs/progress-catchup.md · Ветка: feature/progress-catchup · Задача: https://github.com/Beknazar007/projects-hub/issues/22

## Решение

Расчёт статусов (`hifz_part_reach` / `hifz_part_status`, 029) не трогаем: он уже считает все неотменённые прочтения части по `read_at`. Поэтому дочитывание сводится к тому, чтобы `sync_reps` разрешил запись в прошлую неделю.

**Запись в прошлую неделю.** Проверка «неделя = неделя нажатия» заменяется правилом по `week_start`:
- будущая неделя → `invalid_week`;
- текущая → как сейчас;
- прошлая (`v_week < cur`) → запись только в **уже существующую** строку `week_pages`: `not imported`, `page_a` не null. `ensure_week` для прошлой недели не вызывается. Перед циклом один раз выполняется `ensure_week(g, uid, cur)` — бэкфилл прошлых строк от последней своей, как в `student_progress` и `hifz_progress_roster`. Так вступивший позже не получает строку недели до вступления (AC-12, риск спеки «Строки прошлых недель»), а `gym_members.joined_at` не нужен.
- `on_time` по-прежнему задаёт сервер (`v_at <= hifz_part_end`), поэтому дочитанное всегда `false`.
- Отмена в прошлой неделе снимает последнее неотменённое прочтение части, только если у него `on_time = false`. Иначе — `forbidden_past_week`.

**Данные прошлой недели для «Чтения».** Два новых RPC, только для себя, без параметра пользователя:
- `student_reading_weeks()` — список недель ученика для ‹ › и проверки `?week=`;
- `student_week_at(p_week)` — та же форма, что `student_week`, плюс статус и дата «дошёл» каждой части.

**Отчёт 23:59.** В payload `daily` добавляется поле `caught_up`: `[{user_id, name, pages[]}]`. Считает его внутренняя `hifz_chat_caught_up`. Выборка начинается с прочтений **дня отчёта** по группе (новый частичный индекс `(gym_id, read_at) where kind = 'page'`), и только для найденных частей вычисляется n-е прочтение. Все прошлые недели группы не перебираются (риск «Нагрузка»). Текст блока и порядок свёртки — в `chat-report-texts.ts`.

**Отброшенные варианты:**
- Параметр `p_week` у `student_week`. Перегрузка с default-параметрами даёт в PostgREST «function is not unique», а менять сигнатуру действующего RPC — риск для старого кеша клиентов.
- Отдельная таблица «долгов». Её запретило решение 3, и она дублирует `readings`.
- Проверка по `joined_at`. У участников времён CrossFit `joined_at` старый, и пришлось бы создавать строки за годы назад.
- ~~Перенос «Дочитал» из дней без отчёта (Вс, Чт) в следующий отчёт. Его исключает пример «Санжар» в AC-22.~~ Уточнено 2026-12-21 (главная сессия, AC-22 в спеке переписан): перенос **нужен**. Developer реализовал `hifz_chat_caught_up(g, p_prev, t_cut)` — разница снимков «прошлый отчёт → этот отчёт», кандидаты по `created_at` (индекс `readings_gym_created_idx (gym_id, created_at)` вместо `(gym_id, read_at)`).

## Модель данных и миграции

Одна миграция: `supabase/migrations/20261221000030_progress_catchup.sql` (последняя — `20261220000029_group_progress_weeks.sql`). Новых таблиц и колонок нет, данные прода не меняются, RLS `readings` и `week_pages` не меняется.

1. **Индекс** `readings_gym_read_idx on readings (gym_id, read_at) where kind = 'page'` — для «кто сегодня читал прошлые части» в отчёте 23:59. `create index if not exists`; таблица маленькая, блокировка записи на секунды.
2. **`hifz_user_part_reach(g uuid, u uuid, w_from date, w_to date, p_now timestamptz)`**, внутренняя. То же, что `hifz_part_reach`, но по одному ученику: `n`, `reps`, `reached_at` по (неделя, часть). Строки `week_pages` с `imported = true` не берутся. Нужна для `student_week_at`, `student_stats`, `hifz_student_progress`. `revoke … from public, anon, authenticated`.
3. **`sync_reps(p_ops jsonb)`** — полное тело из `20261217000017_hifz_goals.sql` (ветка `goal` без изменений). Меняется ветка `page`:
   - До цикла: `perform ensure_week(g, auth.uid(), cur)` — бэкфилл.
   - `add`:
     - `dup`, затем `invalid_time` — как сейчас;
     - `extract(dow from v_week) <> 0` или `v_week > hifz_week_at(g, v_at + interval '5 minutes')` или `v_week > cur` → `invalid_week`;
     - `v_week = cur` → прежняя проверка `ensure_week(...).page_a is null → no_page`;
     - `v_week < cur` → `select … from week_pages where gym_id = g and user_id = auth.uid() and week_start = v_week and not imported and page_a is not null`; строки нет → `no_page` (без `ensure_week`, AC-12);
     - затем `too_fast` и `insert` — как сейчас (`on_time = v_at <= hifz_part_end(...)`).
   - `undo`:
     - `v_week = cur` → как сейчас;
     - `v_week > cur` → `invalid_week`;
     - `v_week < cur` → цель — последнее неотменённое прочтение части (`order by read_at desc, created_at desc`). Если его нет или у него `on_time = true` → `forbidden_past_week` (AC-11). Цикл из 5 попыток против параллельной отмены сохраняется, `on_time` проверяется на каждой попытке.
   - Комментарий «почему» над ветками. Ответ `counts` — прежней формы: клиент его не читает.
4. **`student_reading_weeks()`** → `{ "current": cur, "weeks": [{week_start, page_a, page_b, reps}] }`. Прошлые недели ученика (`week_start < cur`, `not imported`, `page_a not null`), по убыванию, без ограничения давности. Перед выборкой — `ensure_week(g, uid, cur)`.
5. **`student_week_at(p_week date)`** → форма `StudentWeek`:
   - `week_start`, `assigned: true`, `page_a`, `page_b`, `personal`, `reps` (из строки той недели), `lesson_sun`, `lesson_thu`;
   - `parts.{A,B}`: `from`, `to`, `count`, `on_time`, `before_today` = `count`, `today` = 0, а также `status` (`hifz_part_status(to, reached_at, now())`) и `reached_on` (дата по Бишкеку или null);
   - `days` (8 дней той недели, как в `student_week`), `verdicts`, `server_now`, `past: true`.
   - Ошибки: `bad_week` (не воскресенье), `invalid_week` (`p_week >= cur`), `no_page` (нет строки, импортирована, `page_a` null).
6. **`student_stats(p_user)`** — тело из 017. В элементы `past_weeks` добавляются `imported`, `a_status`, `b_status`, `a_reached_on`, `b_reached_on` (через `hifz_user_part_reach` за диапазон 8 показанных недель). Остальные ключи и `weeks_on_time` не меняются (AC-18: «вовремя» — только `on_time`).
7. **`hifz_student_progress(...)`** — тело из 027. В `tasks.parts[]` добавляются `status` (`on_time | late | missed`) и `reached_on`; `on_time` и плитка `parts_on_time` остаются (AC-18).
8. **`hifz_chat_caught_up(g uuid, w date, p_day date, t_cut timestamptz)`**, внутренняя → `table (user_id uuid, name text, pages int[])`:
   - кандидаты — `select distinct user_id, week_start, part from readings where gym_id = g and kind = 'page' and week_start < w and read_at >= начало p_day по Бишкеку and read_at <= t_cut and created_at <= t_cut and (undone_at is null or undone_at > t_cut)`;
   - по кандидатам — окно `row_number()` по всем прочтениям части с тем же снимком на t_cut; `reached_at` = прочтение с номером `wp.reps`; часть входит, если `bishkek_date(reached_at) = p_day`;
   - `week_pages` — `not imported`;
   - страница = `page_a` / `page_b` той недели, `pages` — `array_agg(page order by week_start, part)`.
9. **`hifz_chat_reports(p_now)`** — тело из 024. В ветке `daily`: `v_caught := hifz_chat_caught_up(...)`, только для `user_id` из ростера этого отчёта (AC-22: удалённые, устаз и владелец не входят). Payload `daily` получает `'caught_up', [{user_id, name, pages}]`, по умолчанию `[]`. Условие `skipped / no_students` по `v_total` не меняется: блок сам отчёт не создаёт. Урочная ветка — без изменений (AC-21).

Все функции: `security definer`, `set search_path = public`, `#variable_conflict use_column`, где есть OUT-колонки. Публичные — `revoke … from public, anon; grant … to authenticated`, внутренние — `revoke … from public, anon, authenticated`.

**Ручной откат** (в шапке миграции):
- повторно выполнить определения `sync_reps` и `student_stats` из 017, `hifz_student_progress` из 027, `hifz_chat_reports` из 024;
- `drop function if exists student_week_at(date), student_reading_weeks(), hifz_chat_caught_up(uuid, date, date, timestamptz), hifz_user_part_reach(uuid, uuid, date, date, timestamptz);`
- `drop index if exists readings_gym_read_idx;`

Прочтения, записанные в прошлые недели, остаются корректными строками `readings`; удалять их при откате не нужно.

## RPC и доступ

| Функция / таблица | Кто может | Вход | Выход | Ошибки |
|---|---|---|---|---|
| `sync_reps` (изм.) | только участник с ролью `student`, за себя (`auth.uid()`). Устаз, владелец, посторонний, удалённый, ученик другой группы → `forbidden`; аноним — нет гранта | `p_ops[]`: `{id, op, kind:'page', week, part, at}` | `{results[{id,status}], counts}` | пакет: `not_authenticated`, `forbidden`, `invalid_ops`, `too_many_ops`; операция: `invalid_week` (будущее), `no_page` (нет своей неимпортированной строки), `forbidden_past_week` (отмена вовремя-прочтения), `too_fast`, `invalid_time`, `dup`, `empty` |
| `student_reading_weeks` (нов.) | только ученик для себя. Устаз, владелец, посторонний → `forbidden`; аноним — нет гранта | — | `{current, weeks[{week_start,page_a,page_b,reps}]}` | `not_authenticated`, `forbidden` |
| `student_week_at` (нов.) | только ученик для себя (параметра пользователя нет — чужую неделю не запросить). Устаз, владелец, посторонний, удалённый → `forbidden`; аноним — нет гранта | `p_week date` | форма `StudentWeek` + `parts.X.status/reached_on`, `past` | `not_authenticated`, `forbidden`, `bad_week`, `invalid_week`, `no_page` |
| `student_stats` (изм.) | как было: `can_read_student` (сам ученик, staff своей группы); одногруппник, посторонний → `forbidden` | `p_user` | + поля статусов в `past_weeks` | как было |
| `student_progress` → `hifz_student_progress` (изм.) | как было; `tasks` (со статусами) — только сам ученик и staff, одногруппнику `tasks` не отдаётся (student-progress AC-14) | как было | + `tasks.parts[].status/reached_on` | как было |
| `hifz_user_part_reach`, `hifz_chat_caught_up` (нов., внутр.) | никто из `authenticated` / `anon` (revoke) | — | — | отказ прав |
| `hifz_chat_reports` (изм.) | только pg_cron / service (revoke от всех ролей API) | `p_now` | число новых строк | — |
| `readings`, `week_pages` | RLS без изменений: select — `can_read_student`; insert, update и delete напрямую запрещены всем | — | — | отказ прав |

## Изменения по файлам

| Файл | Что сделать |
|---|---|
| `supabase/migrations/20261221000030_progress_catchup.sql` | Пункты 1–9 раздела «Модель данных». Шапка: ссылка на спеку и план, «данные прода не меняются», ручной откат |
| `supabase/tests/db.test.mjs` | Новый блок «progress-catchup» (см. «Тесты»). Существующие проверки `forbidden_past_week` / `invalid_week` для текущей недели остаются зелёными или осознанно правятся под AC-11/AC-12 с комментарием |
| `supabase/functions/_shared/chat-report-texts.ts` | `DailyPayload.caught_up?: {user_id?, name, pages: number[]}[]`; шаблоны `caughtPraise`, `caughtHead`, `caughtCollapsed(n)` — ky, ru в комментарии, пометка `⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ`. В `segments` (только `daily`): после списка — `{line:''}`, затем `{items, lines:false}`. **Первый элемент** — `praise + '\n' + head + ' ' + первая запись`, чтобы похвала не оторвалась от начала списка при `pack` (AC-24). Запись `Имя (63, 65-бет)`: `escapeHtml`, без `mention`, страницы без повторов в порядке недели, имена — `collator`. `Mode` += `collapseCaught`; порядок режимов: ничего → дочитавшие → +дошедшие → +короткие имена. Пусто или нет поля — блока нет. Шапку модуля (комментарий о формате) дополнить |
| `supabase/functions/notify-send/*` | Без изменений: payload уходит в `renderChatReport` как есть. Проверить, что тип не ломает сборку Deno |
| `apps/web/src/lib/chat-report-texts.test.ts` | Кейсы AC-24 (см. «Тесты») |
| `apps/web/src/lib/offline-queue.ts` | Метод `pruneAcked(olderThanMs)` — убирает доставленные операции с `ackedAt` старше порога (страховка от вечного хвоста операций прошлых недель, которые больше не открывали). Остальное без изменений: в `QueueOp` уже есть `week` и `part` |
| `apps/web/src/lib/offline-queue.test.ts` | `pruneAcked`; `pendingCount` считает операции всех недель |
| `apps/web/src/lib/api/reading.ts` | Типы: `PartStats.status?/reached_on?`, `StudentWeek.past?`, `PastWeek` += `imported, a_status, b_status, a_reached_on, b_reached_on`. Новые хуки: `useReadingWeeks()` — `student_reading_weeks`, кеш `kz.weeks.<uid>`; `useStudentWeekAt(week)` — `student_week_at`, кеш `kz.weekat.<uid>.<week>`, хранить не больше 8 недель (старые ключи вычищать); `usePastWeek(week)` = данные + `applyPending` + `prune(fetchedAt, o => o.kind==='page' && o.week===week)`. `useMyWeek`: `prune` только по `o.week === w.week_start`, плюс `pruneAcked(24 ч)`. `useQueueRunner.onFlushed` — добавить ключи `student_week_at`, `student_reading_weeks`. `onReject`: для `no_page` у операции прошлой недели — тост `t.reading.noPastPage`, для `forbidden_past_week` — новый текст |
| `apps/web/src/lib/catchup.ts` (нов.) | Чистые функции: `stepWeek(weeks, cur, sel, dir)` → соседняя неделя ученика или null; `resolveWeekParam(search, weeks, cur)` → `{week, part, invalid}` (AC-8, ссылка и тост); `lateCount(part, ops, week)` = `count − on_time + pending(add) − pending(undo)` → можно ли «Отмена» (AC-11); `remainText(count, reps)` → `{k}` или «готово» (AC-9); `firstMissedPart(cells)` (AC-6, AC-17) |
| `apps/web/src/lib/catchup.test.ts` (нов.) | vitest на функции выше |
| `apps/web/src/features/reading/ReadingPage.tsx` | Выбранная неделя — в `useSearchParams` (`week`, `part`), смена — `replace: true`; без параметра — текущая (AC-9: не хранится в prefs). Невалидный `?week` → тост `noPastPage`, параметр снимается. В раскрытой панели частей над карточками — строка «‹ Эта неделя / dd.mm – dd.mm ›», 44px (AC-8). Режим прошлой недели (`w.past`): плашка «Прошлая неделя · …» + «Прочтения засчитаются как «Позже»» + кнопка «К этой неделе», 44px, над листом (AC-9); без темпа и `paceChip`; док справа — «Осталось k» / «✓ Готово»; «Отмена» `disabled` по `lateCount` (AC-11); +1 — `enqueueRep(uid,'add',w.week_start,part)` (неделя уже в операции, AC-10, AC-14). Без сети и без кеша недели — «Нет сети — эта неделя не загружена» + «Повторить» (AC-14). `PartCard`: в прошлой неделе вместо `weekdayTime` — статус (`statusLabel` / `statusTone` из `group-progress.ts`) |
| `apps/web/src/features/reading/ReadingPage.test.tsx` | Режим прошлой недели: плашка, «Осталось», неактивная «Отмена» без поздних прочтений |
| `apps/web/src/features/reading/WeekView.tsx` | «Прошлые недели»: вместо чипа `on_time` — статусы частей «A ✓ Вовремя · B ⏱ Позже · Пт 18.12» / «A ✗ Не дошёл · 23/30». У `!readOnly` и `!imported`, у части `missed` — кнопка «Дочитать A», 44px → `nav('/?week=…&part=A')` (AC-17). Отметки сдачи (`verdictRow`) — как есть |
| `apps/web/src/features/students/StudentCard.tsx` | Без изменений кода: `readOnly` уже скрывает кнопки. Проверить вид статусов |
| `apps/web/src/features/progress/ProgressPage.tsx` | Шапка AC-1: `h1` 22px без подзаголовка; один ряд 44px — `Segmented` (flex-1) и новая `OrderButton` справа; порядок `Segmented` убрать из обоих видов. Кнопка видна, когда виден список: состояние «есть список» поднимается из видов или вычисляется в странице по `q.data` / `qw.data`. Строка итога 13px (AC-4). Убрать `mb-3` и лишние отступы |
| `apps/web/src/features/progress/OrderButton.tsx` (нов.) | Подписанная кнопка 44px: «↑ Меньше всех» / «↓ Больше всех», переключает `prefs.progressOrder`, `aria-label` по AC-2 |
| `apps/web/src/features/progress/WeekProgressView.tsx` | Подпись недели «‹ 13.12 – 20.12 ›» без слова «Неделя»; короткая строка итога; без `Segmented` порядка. Кнопка «Дочитать неделю dd.mm – dd.mm», 48px (AC-6): `!staff`, `w.next != null` (прошлая неделя), у строки `me` есть часть `missed` → `nav('/?week=…&part=<firstMissedPart>')`. Нужен проп `staff` |
| `apps/web/src/features/progress/WeekRow.tsx` | Одна строка 48–56px: имя (`truncate`) + «Вы» слева; справа две ячейки фиксированной ширины (`w-[…]` одинаковая во всех строках). В ячейке: буква, значок, `n/цель`, у «Позже» — вторая мелкая строка «Пт 18.12»; `aria-label` ячейки — «Часть A: Позже, Пт 18.12, 30 из 30» (AC-5). Строка — кнопка на `/progress/<id>` |
| `apps/web/src/lib/group-progress.ts` | `weekCellText(cell, reps)` → `{icon, value, date?}`; `weekCellAria(part, cell, reps, dict)`; `weekRangeLabel(week)` («dd.mm – dd.mm»); короткая форма итога, если нужна новая строка |
| `apps/web/src/lib/group-progress.test.ts` | vitest на эти функции |
| `apps/web/src/features/progress/ProgressTasks.tsx` | Чип части — три статуса по `p.status` («✓ вовремя», «⏱ позже · dd.mm», «✗ не дошёл») (AC-18); старые данные без `status` — по `on_time` |
| `apps/web/src/lib/api/student-progress.ts` | Тип `tasks.parts[].status?`, `reached_on?` |
| `apps/web/src/lib/i18n/ru.ts`, `ky.ts` | Строки из таблицы спеки: `reading.thisWeek`, `pastWeek`, `pastHint`, `toThisWeek`, `left`, `doneShort`, `noPastPage`, `undoPastOnlyLate`, `weekNotLoaded`; `progress.catchUpWeek`, `orderAriaLeast/Most`, `cellAria`, `statusLineShort`; `week.catchUpPart`; `sprog.lateOn`, `sprog.missed`; `errors.forbidden_past_week` — новый текст AC-11. ky — по таблице спеки, в стиле `T.ky` |
| `apps/web/src/lib/supabase.ts` | Список кодов: `invalid_week`, `no_page`, `bad_week`, `forbidden_past_week` уже есть — ничего не добавлять, проверить |
| `e2e/` (qa) | см. «Тесты → e2e» |
| `docs/04-architecture.md` | Раздел 0: дочитывание прошлых недель (`sync_reps`, `student_week_at`, `student_reading_weeks`), поле `caught_up` отчёта 23:59 |

Маршруты (`App`), `SideNav` и `BottomNav` не меняются: `/?week=&part=` — тот же маршрут `/`.

## Тесты

### db.test.mjs (блок «progress-catchup»)
Время: `sync_reps` работает от `now()`, поэтому прошлые недели — `cur − 7`, `cur − 14`, а прочтения «до урока» вставляются напрямую с `on_time = true` и `read_at < hifz_part_end`. Отчёт 23:59 — фиксированные даты в отдельной БД, как в существующих тестах chat-report: недели 06.12, 13.12, 20.12.2026, `p_now` = 2026-12-21 23:59+06, `week_pages` вставляются напрямую.

**Права (AC-15):**
- `sync_reps` add/undo в прошлую неделю: ученик — ок; устаз, владелец, посторонний, ученик другой группы, удалённый → `forbidden`; аноним → отказ гранта.
- `student_week_at` и `student_reading_weeks`: ученик — ок (только своё); устаз, владелец, посторонний, удалённый → `forbidden`; аноним → отказ гранта.
- `hifz_user_part_reach`, `hifz_chat_caught_up`: ученик, устаз, аноним → отказ прав.
- Новые функции — `prosecdef = true`, `search_path=public`.
- Прямой `insert` в `readings` / `week_pages` по-прежнему запрещён.

**AC-10:** +1 в `cur − 7` A: `on_time = false`, `read_at` = `at`, `week_start` = `cur − 7`; на 30-м прочтении `hifz_user_part_reach` даёт `reached_at`, а `student_week_at` — `status = 'late'`, `reached_on` = сегодня. 31-е прочтение статус не меняет. `too_fast` и `invalid_time` в прошлой неделе работают.

**AC-11:**
- 30 вовремя + 2 поздних → две отмены `ok`, третья — `forbidden_past_week`;
- 22 вовремя + 8 поздних → `late`; одна отмена → 29, `missed`;
- отмена в текущей неделе — как раньше.

**AC-12** — каждый случай:
- прошлая неделя со строкой → ок;
- `cur − 140` со строкой (давность) → ок;
- будущая `cur + 7` → `invalid_week`;
- не воскресенье → `invalid_week`;
- прошлая неделя без строки → `no_page`, строка **не создана** (`count(week_pages)` до и после);
- ученик, вступивший в текущую неделю, пишет в `cur − 7` → `no_page`, строки нет, `group_progress_week(cur − 7)` его не показывает;
- импортированная неделя → `no_page`.

**AC-13:** своя страница 50 при групповой 64 → `student_week_at.page_a = 50`; запись идёт в его часть; в `hifz_plan_state.r` страница 64 не засчитана.

**AC-16:** `group_progress_week(cur − 7)` — дочитанная часть `late`, `reached_on` = день нажатия. `group_progress(cur − 7, 'A')`: в днях части дочитывания нет, в `lesson.read` / `status` — есть.

**AC-17 / AC-18:**
- `student_stats.past_weeks[].a_status/b_status/a_reached_on/imported`;
- `student_progress.tasks.parts[].status/reached_on`; `parts_on_time` не вырос от дочитывания;
- одногруппнику `tasks` не отдаётся.

**AC-19:** дочитал стр. 67 с 25 до 30 → `r` в `hifz_plan_state` +1; `s` не изменился.

**AC-20:** после дочитывания `a_passed` и `b_passed` не изменились; `set_part_verdict` для `cur − 14` → `verdict_closed`.

**AC-21:** дочитывание прошлой части в день отчёта не меняет `done` / `missed`, `read` / `target` и `tg_id` списка CR-8. Урочный payload — без `caught_up`.

**AC-22** — payload `daily.caught_up`:
- Айбек → `pages [64]`;
- Бакыт → `[63, 65]`, в порядке недель;
- Эмир (дочитал в Вс 20.12) — нет;
- Нурлан (30-е прочтение, затем отмена до 23:59) — нет;
- Санжар (`created_at` 00:05 22.12) — нет ни 21.12, ни 22.12;
- дочитанная в четверг часть A текущей недели — нет;
- удалённый из группы и устаз — нет;
- никто не дочитал → `caught_up = []`;
- группа без учеников отчёта → `skipped`, блок отчёт не создаёт.

**AC-14** (сервер): пакет из операций двух недель (13.12 A ×3, 20.12 B ×2) → все `ok`, прочтения в своих неделях.

### vitest
- `chat-report-texts.test.ts` (AC-23, AC-24):
  - нет дочитавших — в тексте нет похвалы и пустой строки после списка;
  - один дочитавший — «Айбек (64-бет)»;
  - несколько, с несколькими страницами;
  - повтор страницы пишется один раз;
  - имена без `tg://`, `escapeHtml` работает, порядок по алфавиту;
  - похвала в том же сообщении, что и начало списка;
  - 40 учеников с длинными именами: сначала сворачиваются дочитавшие («… N шакирт», похвала остаётся), затем дошедшие («✅ Дагы N…»), упоминания не теряются, не больше 3 сообщений по 4096.
- `reading` (`applyPending` / `usePastWeek` логика, AC-14): очередь 13.12 A ×3 и 20.12 B ×2 → экран 13.12 A +3, экран 20.12 B +2; `pendingCount` = 5; `prune` по неделе не трогает операции другой недели.
- `offline-queue.test.ts`: `pruneAcked`.
- `catchup.test.ts`:
  - `stepWeek` — пропуск недель без строки, крайние неактивны;
  - `resolveWeekParam` — валидная, чужая, текущая, мусор;
  - `lateCount` с очередью;
  - `firstMissedPart`.
- `group-progress.test.ts`: `weekCellText` / `weekCellAria` для 4 статусов, `weekRangeLabel`.
- i18n-тест ключей ru / ky проходит.

### e2e (qa; стенд `vite preview` + `page.route`, 390×844, «Бумага» и «Ночь», ru и ky)
- **ученик**:
  - AC-1…AC-3: высота шапки «Недель» ≤ 180px, «Частей» ≤ 250px, ≥ 7 строк при 10 учениках; нет горизонтального скролла;
  - AC-2: кнопка порядка меняет первую строку и подпись, переживает перезагрузку;
  - AC-4: строка итога;
  - AC-5: значки, дата, `aria-label`, высота строки 48–56 (`boundingBox`);
  - AC-6: «Дочитать неделю» → `/?week=…&part=…`;
  - AC-8, AC-9: ‹ ›, плашка, «Осталось k», после `goto('/')` — текущая неделя;
  - AC-8: `?week` не своей недели → тост;
  - AC-10: +1 → 23/30 сразу, тело `sync_reps` с `week` прошлой недели;
  - AC-11: «Отмена» неактивна без поздних прочтений, ответ `forbidden_past_week` → тост;
  - AC-14: ответ сервера позже нажатия — счётчик не падает; офлайн без кеша → «Нет сети — эта неделя не загружена»;
  - AC-17: «Дочитать A» в «Прошлых неделях»;
  - AC-18: три чипа в «Заданиях».
- **устаз / владелец**: нет «Дочитать неделю» и «Дочитать A», статусы в карточке ученика (AC-6, AC-17); компактная шапка.
- **посторонний / без группы**: `/` и `/?week=…` → онбординг.
- Отчёт в Telegram e2e не проверяется — он покрыт vitest и db.test.

## Риски
- **Безопасность.**
  - Новые RPC — `security definer` без параметра пользователя: всё по `auth.uid()` и роли `student`.
  - `hifz_chat_caught_up` и `hifz_user_part_reach` закрыты от API.
  - В отчёт уходят номера страниц: это решение 4, одногруппники в приложении их по-прежнему не видят — в `group_progress_week` страниц нет.
- **Данные прода.** Миграция только функции и индекс. Поведение `sync_reps` для текущей недели не меняется. Офлайн-нажатия прошлой недели, раньше отклонённые `invalid_week` (пришли после смены недели), теперь принимаются, если строка недели есть. Это ожидаемо.
- **Производительность.**
  - `student_reading_weeks` — один индексный проход по PK `week_pages`.
  - `student_week_at` — прочтения одной недели одного ученика (`readings_week_idx`).
  - Отчёт 23:59 — прочтения одного дня группы по новому индексу, окно только по найденным частям; раз в день на группу.
  - `student_stats` получает ещё одну оконную выборку по 8 неделям одного ученика.
  - На каждый рендер ничего не добавляется: «Чтение» прошлой недели грузится только при выборе недели.
- **Очередь на нескольких неделях.**
  - Ошибка в `prune` даёт прыгающий счётчик: поэтому `prune` идёт по неделе, а не по `kind`.
  - Хвост доставленных операций недель, которые больше не открывали, убирает `pruneAcked(24 ч)`. Остаточный риск: экран недели, закешированный больше суток назад и открытый без сети, может показать число без последних доставленных нажатий. Это редкий случай, число исправится при первой загрузке.
- **Отчёт не каждый день.** В Вс и Чт отчёта 23:59 нет (CR, решение 2 chat-report). Дочитанное в эти дни в блок не попадёт ни в какой день (то же правило, что пример «Санжар»). Это следует из AC-22, но человеку стоит знать.
- **cron.** Расписание `hifz-chat-reports` не меняется. `create or replace hifz_chat_reports` атомарна, задание продолжит работать.
- **Тексты.** ky-похвала и заголовок блока — `⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ` перед выкаткой: отметить в коде и в отчёте developer.

## Порядок работы
1. `git pull` main в ветку (PR #12 уже в main). Проверить, что `cd supabase/tests && npm test` и `cd apps/web && npm run lint && npm test && npm run build` зелёные до изменений.
2. Миграция, часть «чтение»: индекс, `hifz_user_part_reach`, `sync_reps`, `student_reading_weeks`, `student_week_at`. Тесты БД AC-10…AC-15 и права → `npm test` в `supabase/tests` зелёный.
3. Миграция, часть «где видно»: `student_stats`, `hifz_student_progress`. Тесты AC-16…AC-20 → зелёные.
4. Миграция, часть «отчёт»: `hifz_chat_caught_up`, `hifz_chat_reports` (`caught_up`). Тесты AC-21, AC-22 → зелёные.
5. `chat-report-texts.ts` и vitest AC-23/AC-24 → `npm test` в `apps/web` зелёный.
6. `offline-queue.ts` (`pruneAcked`), `api/reading.ts` (хуки, prune по неделе), `lib/catchup.ts` + vitest → lint и test зелёные.
7. `ReadingPage.tsx`: переключатель недели, режим прошлой недели, ссылки `?week&part`, «Отмена», офлайн; i18n ru/ky → lint, test, build.
8. `WeekView.tsx` (статусы, «Дочитать A/B»), `ProgressTasks.tsx` + тип → lint, test, build.
9. «Прогресс группы»: `OrderButton`, шапка `ProgressPage`, `WeekProgressView` («Дочитать неделю»), `WeekRow` одной строкой, функции `group-progress.ts` + vitest → lint, test, build. Ручная проверка на 390px в обеих темах через `vite preview`.
10. `docs/04-architecture.md`, раздел 0. Финальный прогон: тесты БД, lint, vitest, build. Пройти чек-лист developer из `.claude/agents/verifier.md`. Коммит — только по указанию человека.

## Покрытие критериев
AC-1…AC-5 — ProgressPage / OrderButton / WeekRow / group-progress.ts, e2e. AC-6 — WeekProgressView, e2e. AC-7 — не меняются `ProgressRow`, RPC прогресса, e2e-регрессия. AC-8, AC-9 — ReadingPage, catchup.ts, `student_reading_weeks`, `student_week_at`. AC-10 — `sync_reps`, db, e2e. AC-11 — `sync_reps`, `lateCount`, db, e2e. AC-12 — `sync_reps`, db. AC-13 — db. AC-14 — reading.ts, offline-queue, vitest, e2e. AC-15 — таблица прав, db. AC-16 — db, e2e. AC-17 — `student_stats`, WeekView, db, e2e. AC-18 — `hifz_student_progress`, ProgressTasks, db, e2e. AC-19 — db. AC-20 — db. AC-21 — db. AC-22 — `hifz_chat_caught_up`, `hifz_chat_reports`, db. AC-23, AC-24 — chat-report-texts.ts, vitest.
