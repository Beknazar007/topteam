# e2e: Kazyk · Хифз (`feature/hifz`)

Прогон: 2026-12-17 12:28 (Бишкек), `cd e2e && npx playwright test tests/hifz`, проект `mobile` (Pixel 7, 390×844, системный Chrome).
Стенд — локальный: PGlite со всеми миграциями `supabase/migrations/` (1…22) + подмена Supabase через `context.route`, фронтенд — `vite build` + `vite preview`. Прод, боевая БД, Telegram и push не используются (внешняя сеть в тестах обрывается, запрос в прод — провал теста).

**Итог: 94 теста — 93 passed, 1 failed** (баг 1). HTML-отчёт: `e2e/playwright-report/`.

| Файл | Тестов | Прошло | Упало |
|---|---|---|---|
| `tests/hifz/outsider.spec.ts` (посторонний, аноним, сборка) | 16 | 16 | 0 |
| `tests/hifz/owner.spec.ts` | 9 | 9 | 0 |
| `tests/hifz/student.spec.ts` | 41 | 40 | 1 |
| `tests/hifz/ustaz.spec.ts` | 28 | 28 | 0 |

## Покрытие AC

| AC | Роли (файлы) | Примечание |
|---|---|---|
| 1 | outsider | |
| 2 | outsider | + `create_group` → forbidden |
| 3 | owner | + `invalid_name` (1 и 81 символ) |
| 4 | outsider | ссылка `/join/<КОД>`, ввод кода, неверный код. `/start join_<КОД>` в боте — не проверяется (Telegram) |
| 5 | student | RPC `already_in_group` ✓; текст в интерфейсе — **баг 1** |
| 6 | student, ustaz, owner | |
| 7, 8 | ustaz | AC-8: границы частей (`parts.A.to`), цель, число прочтений; пересчёт срока фрагментов не проверялся |
| 9 | ustaz, owner | |
| 10, 11, 12, 13, 14, 15, 16, 16a | ustaz (12 — и owner) | 16a — по `ensure_week` следующей недели (её строка в БД создаётся лениво) |
| 17, 18, 19, 20 | ustaz (20 — и owner) | |
| 21–26 | student | 23: вибрация не проверяема в браузере |
| 28 | student | норма на экране = формула от данных `student_week` |
| 29, 30, 31, 32, 33, 34 | student | 31: только «Серия дней» (1 день); «Недели вовремя» — тесты БД. 34: стрелки, свайп (touch через CDP), переход, память страницы, ошибки на листе |
| 35 | outsider (без входа → /login, SHA-256 в сборке), student (мусхаф офлайн через service worker) | |
| 36 | student, ustaz, owner | + сторис «Как пользоваться»: сами один раз и по кнопке |
| 37 | student | вкладки ky, язык в профиле на сервере. Бот на ky — не проверяется (Telegram) |
| 38 | student | файл генерируется в тесте (даты относительно текущей недели) |
| 40a | ustaz | постановка сообщения в `notifications` (новое / правка / общее к фрагменту / `notify=false`); доставку делает бот — не проверяется |
| 42 | student | |
| 43 | ustaz | |
| 44 | outsider | аноним — `permission denied` (42501) или `not_authenticated` |
| 45 | owner | |
| 46 | outsider | только отсутствие таблиц/функций CrossFit на базе стенда |
| 47 | outsider, student, ustaz, owner | редиректы + строки в сборке |
| 48 | outsider | файлы в репозитории |
| 49–57 | student (55 — и ustaz) | |
| 58, 59, 60 | ustaz (60 — и outsider) | |
| 61 | student, ustaz | |
| 62, 63, 64, 65 | student (62/63 — и ustaz, 63 — и outsider) | вычисленные цвета: `--sheet`/`--sheet-hi`, текст листа, рамка ошибки, подсветка фрагмента, `theme-color`, переключение без перезагрузки, `prefers-color-scheme` |

**Не покрыто e2e:**
- **AC-27** (+1 у части A после урока в четверг) — зависит от дня недели и часа: стенд работает на реальных часах, детерминированно не воспроизводится. Покрыто тестами БД.
- **AC-39, AC-39a, AC-40, AC-41** — напоминания бота по pg_cron: на стенде нет pg_cron и бота. Покрыто тестами БД (`hifz_reminders` с фиксированным `p_now`); бот проверяет release на проде.
- **AC-46** частично: задачи pg_cron и «пустые таблицы после миграций» — только в тестах БД (стенд наполнен сидом, pg_cron в PGlite нет).

## Баги

1. **AC-5: приглашение во вторую группу молча игнорируется.**
   Шаги: войти учеником группы «Стенд Медресе» (`student`) → открыть ссылку-приглашение `/join/OTHR27` (код другой группы).
   Ожидалось: текст «Вы уже состоите в группе «Стенд Медресе»» (AC-5).
   Получилось: сразу экран «Чтение», никакого сообщения; членство не меняется (это верно). Причина — `apps/web/src/features/onboarding/OnboardingPage.tsx`: при `me.data.group` код из ссылки очищается без вызова `join_group` и без текста, а затем `RequireMember`/`Navigate` уводит на главный экран. RPC при этом отвечает правильно (`already_in_group`, detail «Стенд Медресе») — тест `AC-5: вторая группа — already_in_group…` зелёный.
   Тест: `student.spec.ts` › «AC-5: ссылка-приглашение во вторую группу …».

## Стенд (что изменилось в `e2e/`)

- Удалены старые тесты CrossFit (`tests/{smoke,qr-join,ios,team-results}`) и Docker-стенд (`stand/{start,seed,people,env}.mjs`). Удаление этих файлов попало в коммит ревьюера `768e673` (был в индексе в момент его коммита) — по содержанию это и есть нужное удаление.
- Новый стенд: `stand/backend.ts` (PGlite + мини-PostgREST), `stand/seed.ts`, `stand/people.ts`, `stand/env.ts`, `stand/global-setup.ts`; `fixtures/app.ts` (фикстуры `backend`, `seed`, опции `theme`, `guideSeen`, `loginAs`, `switchUser`, `rpc`, `expectRpcError`), `fixtures/colors.ts`. Зависимость `pg` заменена на `@electric-sql/pglite@0.2.17`. Описание — `e2e/README.md`.
