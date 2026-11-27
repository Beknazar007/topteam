# Независимая проверка: team-results

## developer · попытка 1 — 2026-11-27 — ПОДТВЕРЖДЕНО
Перезапущено на текущем HEAD 1c527d6: db tests (`cd supabase/tests && npm test`): 12 миграций + 222 OK, 0 FAIL, exit 0 · lint: 0 ошибок и 0 предупреждений · vitest: 7 файлов, 32 passed · build ok (есть только прежнее предупреждение о чанке > 500 kB) · `vite preview` + playwright-core (Chrome) с подменой ответов Supabase на 390×844: 10 экранов.
Для сравнения тесты БД из `main` прогнаны на снимке `main` (git archive, во временной папке): 11 миграций + 111 OK.

| Утверждение агента / пункт списка | Что увидел | Итог |
|---|---|---|
| Ветка feature/team-results, git status чистый | ветка feature/team-results, `git status` пустой | ✓ |
| 11 коммитов main..HEAD (9ca304e … 1c527d6) | 11 коммитов, первый 9ca304e (спека, план, состояние), последний 1c527d6 | ✓ |
| Шаг 1: колонки, ограничения, индекс, `format_score`, вью | миграция, строки 9–78: `wods.paired`, `results.partner_id/logged_by` с явными именами FK, check «не сам себе», индекс, `format_score`, `create or replace view wod_leaderboard` (новые колонки в конце) | ✓ |
| Шаг 2: `apply_result_game` / `revert_result_game`, рефакторинг log/delete | строки 80–227, обе внутренние, `revoke … from public, anon, authenticated` | ✓ |
| Шаг 3: create_wod / update_wod / copy_week с `paired` | `drop function` старых сигнатур, новые с `p_paired`, revoke/grant под новые сигнатуры; тесты AC-1/2/3, `invalid_paired`, copy_week | ✓ |
| Шаг 4: парная запись, `pair_candidates`, уведомление, `check_badges` | log_result + `p_partner`, `pair_candidates` (`#variable_conflict use_column`), `check_badges` пересоздан; тесты AC-5…AC-14, AC-18/19, AC-21 | ✓ |
| Шаг 5: `unlink_pair_result`, парная ветка `delete_result` | есть, тесты AC-15/16/17/23 | ✓ |
| Шаг 6: `daily_podium`, `athlete_points` | пересозданы, тест AC-20 (награждены 7, без дублей) | ✓ |
| Шаг 7: lib/pair.ts + test, wod.ts/social.ts/stats.ts/supabase.ts | есть; embed `profiles!results_partner_id_fkey` совпадает с именем FK в миграции | ✓ |
| Шаг 8: экраны NewWod/Week/Today/ResultSheet/Celebration/Leaderboard/Feed/Profile/Stats | все 9 файлов в диффе | ✓ |
| Шаг 9: самопроверка | заявлена; п. 9 плана говорит «без коммита», а developer.md велит коммитить по шагам. Developer закоммитил и не пушил: это по developer.md | ✓ |
| Лишние файлы, секреты, отладка | 20 файлов, все из плана или артефакты конвейера; нет `.env*`, `sbp_`, `service_role`, токена бота; `console.log` только в помощнике тестов БД `expectCode` (это вывод FAIL, а не отладка) | ✓ |
| Единственная новая миграция, старые не изменены | `git diff --name-status main...HEAD -- supabase/migrations`: только `A 20261127000012_team_results.sql`; номер больше последней прежней (…000011) | ✓ |
| Тесты БД: 12 миграций + 222 проверки, 0 FAIL | 234 строки OK = 12 миграций + 222 проверки; 0 FAIL | ✓ |
| 111 прежних проверок не менялись | в диффе `db.test.mjs` 0 удалённых строк; на `main` 111 проверок; на ветке 111 новых (222 − 111) | ✓ |
| lint 0 / vitest 7 файлов 32 passed (pair.test.ts +7) / build ok | совпадает | ✓ |
| Нет перегрузок RPC | тест в pg_proc: по 1 функции для create_wod, update_wod, log_result, delete_result, unlink_pair_result, pair_candidates | ✓ |
| Позиционный log_result из seed.mjs | тест `select log_result($1,$2,$3)` проходит; seed.mjs:111 вызывает именно так | ✓ |
| Именованный create_wod из publish-day.mjs | Тест называется «…publish-day.mjs», но передаёт набор аргументов из seed.mjs (`p_benchmark_id`, без `p_coach_note`). Вызов из publish-day.mjs (`p_coach_note`, `p_kind`, без `p_benchmark_id`) тоже однозначен: функция одна, все пропущенные параметры имеют default, `p_paired default false`. Работает | ✓ (поправка к отчёту 1) |
| security definer + search_path, RLS | у всех новых и пересозданных функций `security definer set search_path = public`; новых таблиц нет; прямой insert парной строки атлетом отбит RLS (тест) | ✓ |
| Права ролей по точному коду ошибки | `expectCode` сравнивает `e.message === code`. Проверены: атлет (forbidden на create/update paired), посторонний и атлет другого зала (wod_not_found / forbidden / invalid_partner / 0 строк), записавший (не отвязывает → forbidden), напарник (не удаляет → forbidden), тренер (не отвязывает за напарника → forbidden; удаляет пару → ok), чужой атлет зала (forbidden) | ✓ |
| Все 23 AC покрыты | AC-1…AC-3 и AC-5…AC-23 есть в тестах БД. AC-4 (поле «Напарник», по умолчанию «Без напарника») — только интерфейс: по плану его покрывает qa в e2e. Я проверил его на скриншоте шторки | ✓ (поправка к отчёту 2) |
| Нет новых `toISOString()`, hex, service_role во фронтенде | в добавленных строках нет ни одного | ✓ |
| 390px без горизонтального скролла, 10 экранов | scrollWidth = clientWidth = 390 на всех 10: Сегодня (парный блок, «🤝 В парах», «в паре с …», «Отвязаться»), шторка результата (поле «Напарник» над вводом, «Без напарника»), выбор напарника (поиск, «уже записан»), празднование («Результат пары записан», «в паре с …»), Рейтинг → Блоки (пары двумя аватарами, фильтр «Смешанные», «Отвязаться» у напарника), Лента, План недели, Новый блок (переключатель «В парах»), Профиль, Статистика. Ошибок страницы нет. Скриншоты открыты и просмотрены | ✓ |
| Итерация > 1 (замечания reviewer) | итерация 0, замечаний ещё нет | — |

Замечания, которые не блокируют (передать reviewer):
- Лента: при очень длинном имени записавшего вся шапка «Имя 1 + Имя 2» обрезается многоточием, и имени напарника не видно. На доске пара показана в две строки. Стоит сделать в ленте так же.
- Рейтинг: у результата с CAP в узкой строке имя сокращается до 3–4 букв («Айж…»).
- `useWodResults` считает «Уже записали» по строкам `results`, поэтому пара даёт +2. Это логично, если считать людей, но в спеке это явно не оговорено.

Расхождения в работе: нет
Поправки к отчёту:
1) Было: «именованный create_wod из publish-day.mjs работает (тестом)». На деле тест с этим названием передаёт аргументы из seed.mjs. Вызов publish-day.mjs (с `p_coach_note`) однозначен и работает, потому что функция одна и у всех параметров есть default. Тестом он не воспроизведён буквально.
2) Было: «все 23 AC покрыты тестами». На деле AC-4 тестами БД не покрыт, это только интерфейс: по плану его покрывает qa (e2e). Сейчас он подтверждён скриншотом шторки на 390px.

## qa · попытка 1 — 2026-11-27 — ПОДТВЕРЖДЕНО
Перезапущено на HEAD 026e1e8 (локальный стенд 127.0.0.1:54321/54322, vite dev :5186): `npx playwright test tests/team-results` — 26 passed, 4 failed (2.2 мин) · весь набор `npx playwright test` — 39 тестов в 9 файлах: 35 passed, 4 failed (те же 4) · два теста доски перезапущены отдельно, скриншоты падений открыты и просмотрены · состояние базы стенда проверено SQL-запросом после прогона.

| Утверждение агента / пункт списка | Что увидел | Итог |
|---|---|---|
| 30 тестов: coach 3, athlete 20, partner 4, outsider 3 + pair-stand.ts | ровно так: 3 + 20 + 4 + 3 = 30; помощник `pair-stand.ts` есть | ✓ |
| Сид: вчерашний блок «AMRAP 10 в парах», 3 пары + 1 без напарника; сегодняшняя программа не изменилась | `seed.mjs`: `create_wod(... p_date => day(-1), p_kind => 'accessory', p_paired => true)`, пары nurlan+ermek, aizhan+sezim, coach+athlete, owner без напарника. Сегодняшние блоки не тронуты. В базе стенда 7 строк результатов этого блока (3×2 + 1) | ✓ |
| Каждый AC-n: есть `test("AC-n: …")` или он назван в «не покрыто» | AC-1, 2, 17 (coach); AC-3…13, 17…21, 23 (athlete); AC-14, 15, 16 (partner); AC-22 (outsider). «Атлет другого зала» (AC-22) назван в комментарии outsider.spec.ts: зал на стенде один, случай покрыт тестами БД. Дневной лимит из AC-8 тоже назван: он покрыт тестами БД, а e2e поднимает лимит на время теста | ✓ |
| Каждый тест с `expect`; нет `only`/`fixme`/безусловного `skip`; `waitForTimeout` | у всех 30 есть `expect`; `only`, `fixme`, `skip` и `waitForTimeout` нет (`waitForLoadState('networkidle')` только в outsider, перед проверкой отсутствия) | ✓ |
| Запреты | атлет: `/wod/new` → редирект на «/», переключателя нет, `create_wod`/`update_wod` → forbidden (AC-3). Посторонний: нет блока и пары на «/», «/week», «/leaderboard», «/feed»; `log_result`/`pair_candidates` → wod_not_found; `unlink_pair_result`/`delete_result` → forbidden, данные не изменились. Атлет не из пары → forbidden (AC-23). Напарник: нет кнопки удаления (AC-15) | ✓ |
| Мобильный проект Pixel 7 | проект `mobile` = `devices['Pixel 7']`; тесты 390px дополнительно задают viewport 390×844 | ✓ |
| qa не менял код приложения | в коммите 026e1e8 только `e2e/**` и `pipeline/team-results.json` | ✓ |
| tests/team-results: 26 passed, 4 failed | 26 passed, 4 failed — совпадает | ✓ |
| Весь набор: 39 тестов, 35 passed, 4 failed; smoke, qr-join, ios зелёные | 39 тестов, 35 passed, 4 failed — те же 4 из team-results; остальные зелёные | ✓ |
| Баг 1: лента обрезает имя напарника (athlete.spec.ts:374, FeedPage.tsx:126) | падает: «шапка поста пары: текст обрезан (видно 276px из 300px)». FeedPage.tsx:125: `Link … className="block truncate font-bold"` с `{pairName ?? name}` в одну строку | ✓ |
| Баг 2: колонка результата забирает ширину у имени, в т.ч. в обычных блоках (athlete.spec.ts:341 и :362, LeaderboardPage.tsx:187) | :341 — «обрезаны многоточием»; на скриншоте «Нурлан Бегуно…», «Айгерим Коуче…», «Айжан Прыгун…», «Азамат Тренеров (без …». :362 (блок `paired: false`) — «имя на доске: текст обрезан (видно 61px из 119px)», на скриншоте «Бакы… CAP · 123 повт.». LeaderboardPage.tsx:187 — `shrink-0 text-right` у колонки результата | ✓ |
| Баг 3: «Отвязаться» на доске 32px < 48px (partner.spec.ts:66, LeaderboardPage.tsx:190) | падает: Received 32, Expected ≥ 48; в коде `min-h-[32px]` | ✓ |
| Нет адресов прода | `topteam-kl7.pages.dev` и `ayvhxjbhfypzixnuwshy` в `tests/team-results/` не найдены; стенд — 127.0.0.1 | ✓ |
| После прогона стенд чистый | после двух полных прогонов: блоков `E2E%` нет; `xp.workout_daily_limit` = 2 (как в миграции), `result.max_age_days` = 3 (как в сиде) | ✓ |
| Самопроверка проход 1 — все ✓ | расхождений в работе не нашёл | ✓ |

Замечание к тестам, не блокирует: в outsider.spec.ts:35 название «…RPC → invalid_partner», но тест проверяет только, что постороннего нет в `pair_candidates`. Вызов `log_result` с посторонним напарником → `invalid_partner` проверен в athlete.spec.ts:160 (AC-12). Требование покрыто, название теста неточное.

Расхождения в работе: нет (4 упавших теста — настоящие баги, воспроизводятся по описанию, в отчёте qa они названы красными)
Поправки к отчёту: 1) было: тест outsider.spec.ts:35 «постороннего нельзя выбрать напарником … RPC → invalid_partner» → на деле RPC в нём не вызывается, только список `pair_candidates`. Сам вызов с посторонним напарником → `invalid_partner` проверен в athlete.spec.ts:160 (AC-12).
