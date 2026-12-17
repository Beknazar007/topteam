# Стенд и e2e-тесты Kazyk · Хифз

Стенд целиком **локальный** и не требует Docker:

- **Бэкенд** — настоящая схема: все миграции `supabase/migrations/` на PGlite (Postgres в WebAssembly) прямо в процессе теста (`stand/backend.ts`). Поверх — маленькая подмена Supabase: PostgREST (`/rest/v1/rpc/*`, `select` таблиц с RLS, `PATCH`, `POST`) и `auth/v1`. Запрос выполняется от имени пользователя из JWT (`role authenticated`, `request.jwt.claim.sub`), поэтому `forbidden` в тестах — ответ настоящих RPC и RLS.
- **Фронтенд** — `vite build` в `e2e/.web-dist` + `vite preview` на :5187 (как в проде, с service worker). Адрес API — `http://127.0.0.1:54321`, но там никого нет: запросы перехватывает Playwright (`context.route`) и отдаёт бэкенду стенда.
- **Вход** — фейковая сессия Supabase в `localStorage` (`sb-127-auth-token`), Telegram не нужен.
- **Предохранитель** (`fixtures/app.ts`): любая внешняя сеть обрывается; запрос в прод (`*.supabase.co`, `topteam-kl7.pages.dev`, `api.telegram.org`) — провал теста. Боевая БД, бот и push не используются никогда.

## Команды

```bash
cd e2e && npm ci                          # первый раз
npx playwright test                       # все тесты (сам соберёт фронтенд и базу стенда)
npx playwright test tests/hifz            # тесты фичи
npx playwright test tests/hifz/student.spec.ts -g "AC-25"
npx playwright show-report                # отчёт: e2e/playwright-report/
```

Браузер — системный Google Chrome (`channel: 'chrome'`), скачивать браузеры Playwright не нужно. Все тесты — в мобильном проекте `Pixel 7` с шириной экрана 390px.

Перед прогоном `stand/global-setup.ts` применяет миграции, наполняет базу (`stand/seed.ts`) и кладёт снимок в `e2e/.stand/`. Каждый тест получает **свою копию** базы из снимка — тесты не влияют друг на друга, порядок не важен.

## Данные стенда (`stand/people.ts`, `stand/seed.ts`)

Группа **«Стенд Медресе»** (код `STND26`), уроки Вс 18:00 / Чт 21:00, цель 30, страница группы 64/65. Сид идёт через RPC от имени людей, как в приложении.

| Ключ (`loginAs`) | Имя | Роль и данные |
|---|---|---|
| `owner` | Азамат Владелецов | владелец платформы и группы |
| `ustaz` | Айгерим Устазова | устаз группы |
| `student` | Бакыт Окуучуев | ученик: стр. 64/65, 3 прочтения в текущей части; ошибки на стр. 64 — замечание устаза «Тажвид: мадд» и своя «Моя заметка»; фрагменты Аль-Мульк 1–10 (от устаза) и Ан-Наба 1–5 (свой, 10 повторений) |
| `nopage` | Нурлан Жаңыев | второй ученик: страница группы 64/65, без прочтений |
| `newowner` | Эрмек Ээсиев | владелец платформы без группы (онбординг «Создать группу») |
| `newbie` | Тимур Новичков | только вошёл, не в группе |
| `outsider` | Гость Сбоку | посторонний |
| `owner2`, `student2` | Сезим Башкаева, Айжан Чужая | группа «Другая группа» (`OTHR27`) без страницы группы — «чужая группа» и «страница не назначена» |

Идентификаторы сида (группы, текущая неделя и часть, фрагменты, ошибки) — фикстура `seed`. Не хватает данных — дополни `stand/seed.ts`, не создавай вторых людей.

## Помощники (`fixtures/app.ts`, `fixtures/colors.ts`)

- `test`, `expect` — импортировать отсюда: в них бэкенд стенда (`backend`), идентификаторы сида (`seed`) и предохранитель.
- `loginAs(page, role, path)` — вход; `switchUser(page, role, path)` — сменить пользователя в той же вкладке.
- `rpc(backend, role, fn, args)` / `expectRpcError(…, 'forbidden')` — вызов RPC от имени роли (`null` — аноним).
- `backend.sql(…)` — проверка данных суперпользователем; `backend.offline = true` — «нет сети» для API (вместе с `context.setOffline`); `backend.calls` — журнал RPC.
- Опции: `test.use({ theme: 'night' | 'paper' | 'system' | null, guideSeen: false })` — тема на устройстве и показ сторис при первом входе (по умолчанию сторис отмечены просмотренными, `kz.prefs.guideAuto`).
- `expectNoHScroll(page)` — нет горизонтального скролла; `colorsOf`, `cssColor`, `contrast`, `whiteOrLight` — вычисленные цвета для AC-62…65.

Шаблон теста роли — `templates/role.spec.ts`. Имена тестов — `AC-n: …` из спеки.
