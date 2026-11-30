# План: Парные результаты («В парах»)
Спека: specs/team-results.md · Ветка: feature/team-results · Объём: **L**

## Решение
Блок получает флаг `wods.paired`. Парный результат — это **две строки `results`** (у записавшего и у напарника) с одинаковыми scale/score/capped, связанные колонками `partner_id` (у каждой строки указан другой человек) и `logged_by` (заполнено только в строке напарника и указывает на записавшего; `logged_by is null` значит, что это строка самого записавшего). Две строки — потому что на них уже держится вся игра: `unique (wod_id, user_id)` даёт правило «максимум одна пара на блок» и защищает от гонки (AC-6, AC-10, AC-11), а XP, серия, мониторинг, история профиля и номинации считаются по строкам `results` пользователя без переделки. Игровая часть `log_result` выносится во внутреннюю функцию `apply_result_game(user, result, wod)`, её вызывают для каждого из пары, а откат из `delete_result` — в `revert_result_game(result)`. Лидерборд `wod_leaderboard` выдаёт **одну строку на запись**: только строки записавших, плюс данные напарника и новая колонка `category` (m / f / x = смешанные); `daily_podium` и `athlete_points` раздают места и очки обоим через `partner_result_id`.
Отброшены: (1) отдельная таблица `pair_results` + ссылка из `results`: пришлось бы дублировать XP, серию, профиль и мониторинг для второго типа записи; (2) одна строка результата на пару: ломает `unique (wod_id, user_id)`, серию и историю напарника.

Правило «результат в парном блоке — не рекорд» привязано к **блоку** (`wods.paired`), а не к наличию напарника. Поэтому запись без напарника (AC-13) и результат записавшего, у которого напарник отвязался (AC-16), тоже не дают PR, «Первый замер» и бенчмарк-бейджей. Так проще и честнее: после отвязки PR задним числом не появляется.

## Модель данных и миграции
Одна миграция: `supabase/migrations/20261127000012_team_results.sql` (последняя сейчас — `20261124000011_nominations.sql`). Старые файлы не трогать.

### Таблицы
```sql
alter table public.wods add column if not exists paired boolean not null default false;

alter table public.results
  add column if not exists partner_id uuid constraint results_partner_id_fkey references public.profiles on delete set null,
  add column if not exists logged_by  uuid constraint results_logged_by_fkey  references public.profiles on delete set null;
alter table public.results add constraint results_partner_not_self check (partner_id is distinct from user_id);
alter table public.results add constraint results_logged_by_not_self check (logged_by is distinct from user_id);
create index if not exists results_partner_idx on public.results (partner_id) where partner_id is not null;
```
- Строка записавшего: `logged_by is null`, `partner_id = напарник` (или null, если без напарника либо напарник отвязался).
- Строка напарника: `logged_by = записавший`, `partner_id = записавший`; `rpe` и `note` = null (они личные, у напарника их нет).
- Имена FK заданы явно: в `results` теперь три FK на `profiles`, и во фронтенде embed нужно писать `profiles!results_partner_id_fkey(...)`.
- **Перенос данных прода не нужен:** у всех существующих строк `paired = false`, `partner_id = logged_by = null`, так что лидерборд, очки и PR для них не меняются.
- RLS: новые колонки видны по существующим политикам `wods`/`results` (только члены зала). Новых политик нет, записи — только через RPC.

### Вспомогательная SQL-функция
`format_score(p_type text, p_score numeric, p_capped boolean) returns text` (immutable) повторяет `formatScore` из `lib/format.ts`: `CAP · N повт.`, `m:ss` / `h:mm:ss`, `R р. + N` / `R р.`, `N повт.`, `N кг` / `92.5 кг`, `✓`. Нужна для текста уведомления AC-14.

### Вью `wod_leaderboard` (`create or replace view`: старые колонки остаются в том же порядке, новые добавляются **в конец**, поэтому гранты сохраняются)
- `where not r.hidden and r.logged_by is null`: строки напарников на доске не показываются, у пары одна запись.
- Новые колонки: `paired` (w.paired), `partner_id`, `partner_name`, `partner_avatar_url`, `partner_sex`, `partner_result_id` (через `left join results pr on pr.wod_id = r.wod_id and pr.user_id = r.partner_id and pr.logged_by = r.user_id`, `left join profiles pp on pp.id = r.partner_id`), `category`:
  ```sql
  case when not w.paired or r.partner_id is null then p.sex
       when p.sex is null or pp.sex is null then null
       when p.sex = pp.sex then p.sex else 'x' end
  ```
- `rank()` считается `partition by r.wod_id, r.scale, category`, а не по `p.sex`. В обычных блоках `category = sex`, поэтому места не меняются.

### Функции, которые пересоздаются (сигнатура меняется, поэтому сначала `drop function` старой версии: иначе появится перегрузка, и вызовы с именованными аргументами из `publish-day.mjs`, `e2e/stand/seed.mjs` и фронтенда станут неоднозначными)
| Функция | Изменение |
|---|---|
| `create_wod(… 13 арг.)` → `+ p_paired boolean default false` | `paired and kind in ('warmup','cooldown')` → `invalid_paired` |
| `update_wod(… 6 арг.)` → `+ p_paired boolean default null` | null = не менять; если значение меняется и в блоке есть результаты → `paired_locked` (AC-2); итог `paired` и вид `warmup/cooldown` → `invalid_paired` |
| `log_result(… 6 арг.)` → `+ p_partner uuid default null` | см. RPC ниже |
| `copy_week` | копирует и `paired` (сигнатура та же, `create or replace`) |
| `check_badges` (последняя версия — из `…0007_social.sql`) | в условиях `fran`, `murph`, `first_hero`, `girls_5`, `rx_upgrade` (обе выборки) добавить `and not w.paired` (для `rx_upgrade` нужен join на `wods`). Бейджи за тренировки и серию не меняются |
| `delete_result` | см. RPC ниже; при восстановлении «лучшего оставшегося PR» добавить `and not w2.paired` |
| `daily_podium` | доска = `(wod_id, scale, category)`; `board_size` = число **записей** (пар) на доске; награда каждому участнику записи: `cross join lateral unnest(array[lb.user_id, pr.user_id])` по `partner_result_id`, пропуская null; `v_ref = 'podium:'||wod||':'||scale||':'||coalesce(category,'-')`; в уведомлении для пары добавить « в паре с <имя>» |
| `athlete_points` | `ranked` считается по `partition by wod_id, scale, category`; затем `ranked_all` = `ranked` ∪ (`partner_result_id`, тот же `beaten`), а `res` присоединяется к `ranked_all`. У напарника засчитываются день, «+5 за результат в блоке» и «+5 за каждую обогнанную пару» (AC-20) |

### Новые внутренние функции (`revoke … from public, anon, authenticated`)
- `apply_result_game(p_user uuid, r results, w wods) returns jsonb`. Тело — игровая часть текущего `log_result` (из `…0010_week_plan.sql`) **для одного пользователя**: `roll_week`, `for update` по `user_stats`, `same_day` / `counted` / дневной лимит, XP (workout / scale / block / benchmark), серия, `xp_events` с `ref_id = r.id`, обновление `user_stats`, пост `streak`, `check_badges`, уровень, пост `level`. **PR-блок выполняется только при `not w.paired`.** Возвращает `{items, total, is_pr, baseline, old_score, xp, level_before, level_after, streak, streak_up, week_workouts, week_goal, badges}`.
- `revert_result_game(r results, w wods)`: XP-откат и откат счётчиков из текущего `delete_result` (xp_events по `ref_id`, workouts, week_workouts, pr_count, level) **без** удаления строки и без восстановления PR.

### Откат вручную (если понадобится)
1. Восстановить прежние функции: заново выполнить тела `create_wod`, `update_wod`, `log_result`, `delete_result`, `copy_week` из `20261119000010_week_plan.sql`, `check_badges` из `20261113000007_social.sql`, `daily_podium` из `…0008`, `athlete_points` из `…0011` (перед этим `drop function` новых сигнатур `create_wod/update_wod/log_result`, `unlink_pair_result`, `pair_candidates`, `apply_result_game`, `revert_result_game`, `format_score`).
2. `create or replace view wod_leaderboard` с прежним текстом нельзя: колонки уже не удалить. Поэтому `drop view` + `create view` из `…0001_schema.sql` + `grant select on wod_leaderboard to authenticated`.
3. `alter table results drop column partner_id, drop column logged_by; alter table wods drop column paired;` — строки напарников останутся у них личными результатами без связи, данные не теряются.

## RPC и доступ
Все RPC: `security definer`, `set search_path = public`, `revoke execute … from public, anon`, `grant execute … to authenticated`; для `returns table` — `#variable_conflict use_column`. Внутренние функции — `revoke … from public, anon, authenticated`.

| Функция | Кто может | Вход | Выход | Ошибки |
|---|---|---|---|---|
| `create_wod(…, p_paired)` | `has_gym_role(gym, coach/owner)`; атлет и посторонний — нет (AC-3) | + `p_paired boolean default false` | `wods` | `forbidden`, `invalid_paired` + прежние |
| `update_wod(…, p_paired)` | coach/owner зала блока | + `p_paired boolean default null` | `wods` | `wod_not_found`, `forbidden`, `paired_locked` (AC-2), `invalid_paired`, прежние |
| `log_result(p_wod, p_scale, p_score, p_capped, p_rpe, p_note, p_partner)` | член зала блока (иначе `wod_not_found`, AC-22) | + `p_partner uuid default null` | jsonb празднования + `paired`, `partner_id`, `partner_name` | прежние + `invalid_partner` (AC-12, AC-13), `already_logged` (AC-10), `partner_already_logged` (AC-11) |
| `unlink_pair_result(p_result uuid)` | только сам напарник: `r.user_id = auth.uid() and r.logged_by is not null` | id **своей** строки напарника | void | `not_found` (нет строки), `forbidden` (записавший, другой атлет зала — AC-23, посторонний и атлет другого зала — AC-22) |
| `delete_result(p_result)` | записавший (своя строка с `logged_by is null`) или coach/owner зала | id строки записавшего **или** напарника (тренер может передать любую — удаляется вся пара) | void | `not_found`, `forbidden` (напарник удаляет свою строку — AC-15; чужой атлет — AC-23; посторонний — AC-22) |
| `pair_candidates(p_wod uuid)` | член зала блока | wod id | `table(user_id, display_name, avatar_url, sex, logged boolean)` — все члены зала, кроме вызывающего, отсортированы так: сначала свободные, затем по имени | `wod_not_found` (посторонний, нет блока) |
| `format_score` | внутренняя (только SQL) | | text | — |

### `log_result`: порядок действий (одна транзакция)
1. Прежние проверки (`not_authenticated`, `wod_not_found`, `wod_closed`, `not_loggable`, `invalid_scale`, `invalid_score`, `invalid_rpe`).
2. Напарник: `p_partner is not null and not w.paired` → `invalid_partner` (AC-13); `p_partner = uid`, или нет профиля, или `not exists gym_members(w.gym_id, p_partner)` → `invalid_partner` (AC-12, AC-22).
3. Вставка строк **в порядке возрастания user_id** (A, затем B), каждая — в своём `begin … exception when unique_violation`: строка вызывающего → `already_logged`, строка напарника → `partner_already_logged`. Порядок по user_id нужен, чтобы два встречных запроса (А записывает Б, Б записывает А) не попали во взаимную блокировку: второй дождётся первого и получит понятную ошибку. При ошибке транзакция откатывается целиком: ничего не сохраняется ни у кого (AC-11).
4. `apply_result_game` для обоих — тоже в порядке user_id (блокировки `user_stats` в одном порядке). Ответ празднования берётся из вызова для записавшего (AC-8).
5. Пост ленты `result` — **один**, от записавшего, `result_id` = его строка; в payload добавить `paired`, `partner_id`, `partner_name`; `is_pr = false` (AC-21).
6. Уведомление напарнику, если `profiles.notify` (AC-14): kind `pair_logged`, ref `pair:<result_id записавшего>`, текст точно по спеке: `'🤝 ' || имя || ' записал ваш общий результат в «' || w.title || '»: ' || format_score(...) || ' (' || scale || '). Не тренировались вместе — нажмите «Отвязаться» в приложении'`.
7. `place` берётся из `wod_leaderboard` по строке записавшего.

### `unlink_pair_result`: действия (AC-16)
Заблокировать строку (`for update`) и проверить права → `revert_result_game` для напарника → удалить строку напарника → у записавшего `partner_id = null` → в посте ленты (`feed_items.result_id` = строка записавшего) убрать `partner_id`/`partner_name` из payload (`payload - 'partner_id' - 'partner_name'`) → уведомление записавшему, если `notify`: kind `pair_unlinked`, текст `<Имя> отвязался от общего результата в «<блок>»`. XP, серия и посты `streak`/`level`/`badge` записавшего не трогаются.

### `delete_result`: действия
- Строка напарника (`logged_by is not null`): если вызывает сам напарник → `forbidden`; если coach/owner → перейти к строке записавшего (`wod_id`, `user_id = logged_by`), дальше как ниже.
- Строка записавшего с `partner_id`: блокировки `user_stats` обоих в порядке user_id → `revert_result_game` для обоих → удалить строку напарника, затем строку записавшего (пост ленты удалится каскадом) → уведомление напарнику, если `notify`: kind `pair_deleted`, `<Имя удалившего> удалил ваш общий результат в «<блок>»` (имя — того, кто вызвал: записавший или тренер) (AC-17).
- Обычная строка — как сейчас (через `revert_result_game` + восстановление PR при `not w.paired`).

## Изменения по файлам
| Файл | Что сделать |
|---|---|
| `supabase/migrations/20261127000012_team_results.sql` | всё из разделов выше: колонки, индекс, check-ограничения, `format_score`, вью, `apply_result_game`, `revert_result_game`, drop/create `create_wod`, `update_wod`, `log_result`; replace `copy_week`, `check_badges`, `delete_result`, `daily_podium`, `athlete_points`; новые `unlink_pair_result`, `pair_candidates`; revoke/grant |
| `supabase/tests/db.test.mjs` | новый раздел «Парные результаты» в конце файла (список — в «Тестах»); существующие проверки должны остаться зелёными |
| `supabase/functions/*` | без изменений: `notify-send` отправляет любые `notifications` |
| `supabase/scripts/publish-day.mjs`, `e2e/stand/seed.mjs` | без изменений (именованные/позиционные вызовы работают с новыми default-параметрами); проверить, что `node supabase/scripts/publish-day.mjs … --rollback` **не запускается** (это боевая база) — достаточно тестов БД |
| `apps/web/src/lib/pair.ts` (новый) | чистая логика: `type Category = 'm'\|'f'\|'x'`; `pairLabel(row)` → «Нурлан + Эрмек» / «Нурлан (без напарника)» / «Нурлан»; `filterBoard(rows, scale, sex: 'all'\|Category)` по `category`; `filterCandidates(list, query)` (без учёта регистра, ё=е); `pairErrorText(code, partnerName)` для `partner_already_logged`; `usePairCandidates(wodId)` (rpc `pair_candidates`, ключ `['pair-candidates', wodId]`) |
| `apps/web/src/lib/pair.test.ts` (новый) | vitest к функциям выше |
| `apps/web/src/lib/wod.ts` | `Wod.paired: boolean`; `Result` + `partner_id`, `logged_by`, `partner?: {display_name}`; `useWodResults` → `select('*, partner:profiles!results_partner_id_fkey(display_name)')`; `LogResponse` + `paired`, `partner_id`, `partner_name` |
| `apps/web/src/lib/social.ts` | `BoardRow` + `paired`, `partner_id`, `partner_name`, `partner_avatar_url`, `partner_result_id`, `category`; `HistoryRow` и запрос `useAthlete` → `partner_id, partner:profiles!results_partner_id_fkey(display_name)` |
| `apps/web/src/lib/stats.ts` | `LogEntry` + `partner`; тот же embed в `useMyLog` |
| `apps/web/src/lib/supabase.ts` | `errorText`: `invalid_partner` → «Этого напарника выбрать нельзя», `partner_already_logged` → «Напарник уже записан в этом блоке — выберите другого напарника» (точный текст с именем даёт `pairErrorText` в шторке), `paired_locked` → «В блоке уже есть результаты — режим «В парах» менять нельзя», `invalid_paired` → «Разминку и заминку нельзя сделать парной», `not_found` → «Не найдено» |
| `apps/web/src/features/wod/NewWodPage.tsx` | `Draft.paired`; переключатель «🤝 В парах» (крупная строка-чекбокс, подпись) только при `!noScoreKind(kind)`; при смене вида на разминку/заминку — сбрасывать в false; `draftArgs` → `p_paired` (AC-1) |
| `apps/web/src/features/week/WeekPage.tsx` | `EditBlock`: тот же переключатель, отправлять `p_paired`; ошибку `paired_locked` показывать текстом (AC-2); метка «🤝 В парах» в строке блока дня (AC-1) |
| `apps/web/src/features/today/TodayPage.tsx` | `WodCard`: метка «🤝 В парах» в шапке; при своём результате — подпись «в паре с <имя>»; если `mine.logged_by` (я напарник) — кнопка «Отвязаться» с `confirm('Убрать этот результат у себя?')` → rpc `unlink_pair_result({p_result: mine.id})` и без удаления (AC-15); в «Дальше на неделе» — метка у блока; PR-строку «Твой PR» в парном блоке не показывать |
| `apps/web/src/features/wod/ResultSheet.tsx` | при `wod.paired`: поле «Напарник» **над** вводом результата, по умолчанию «Без напарника» (AC-4); по нажатию шторка переключается на выбор: поиск + список `usePairCandidates`, строки `min-h-[48px]`, `logged` → неактивна с подписью «уже записан» (AC-5, AC-6), первым пунктом «Без напарника»; в `log_result` передавать `p_partner`; при `partner_already_logged` показывать `pairErrorText` и перезапрашивать кандидатов (AC-11); после сохранения дополнительно инвалидировать `pair-candidates`, `athlete`, `mylog` |
| `apps/web/src/features/wod/Celebration.tsx` | при `r.paired`: заголовок «🤝 Результат пары записан», подпись «в паре с <имя>» или «без напарника», без PR и без «было…»; в карточку «Поделиться» `sub` = «в паре с <имя>» (AC-7, AC-9) |
| `apps/web/src/features/leaderboard/LeaderboardPage.tsx` | при `wod.paired`: фильтр «Все / Мужчины / Женщины / Смешанные» (`category`), в обычных блоках — прежние три пункта (AC-19); фильтрация через `filterBoard`; в строке — две аватарки и `pairLabel` (AC-18, AC-13); «⋯» видят записавший и coach/owner: `confirm('Удалить общий результат? У обоих снимется XP.')` → `delete_result(result_id)` (AC-17); напарник (`partner_id === myId`) видит кнопку «Отвязаться» → `unlink_pair_result(partner_result_id)` (AC-15); метку «🏆 Личный рекорд» в парных блоках не показывать |
| `apps/web/src/features/feed/FeedPage.tsx` | у результата с `p.partner_name` имя в шапке — «<Имя 1> + <Имя 2>», в строке над результатом — «<блок> · <уровень>», PR не показывается (AC-21) |
| `apps/web/src/features/profile/ProfileView.tsx`, `StatsPage.tsx` | в истории результатов — подпись «в паре с <имя>» (AC-9 — в рекордах парного результата и так нет) |
| `e2e/stand/*` | qa: в фикстуры добавить `paired`, `partner_id`, `logged_by` (по умолчанию false/null) |

Маршрутов и пунктов SideNav не добавляется.

## Тесты
### db.test.mjs — раздел «Парные результаты» (своя площадка, чтобы не мешать прежним проверкам)
Подготовка: зал `Pair Box`, владелец `po` (ж), тренер `pc` (м), атлеты `p1…p4` (м), `p5`, `p6`, `p7` (ж); посторонний — `U.out`; атлет другого зала — `N.b` (из Nom Box). Блоки на сегодня: `pw` (for time, paired), `pf` (Fran из бенчмарка, paired), `pn` (обычный for time).

1. **AC-1/AC-3:** тренер создаёт `paired` → `paired = true`; `update_wod` без результатов переключает туда и обратно; атлет `create_wod(p_paired => true)` → `forbidden`; атлет `update_wod(…, p_paired)` → `forbidden`; `paired` у разминки → `invalid_paired`.
2. **AC-2:** после первого результата в `pw` тренер переключает `paired` → `paired_locked`; правка названия блока с результатами без смены `paired` проходит.
3. **AC-7:** `p1` записывает `pw` с `p2` → у обоих есть строки с одинаковыми scale/score/capped; у `p2` `logged_by = p1` и `partner_id = p1`, у `p1` `partner_id = p2` и `logged_by is null`; ответ: `paired = true`, `partner_name = 'p2'`.
4. **AC-8:** у каждого `xp_events` workout+scale со своим `ref_id`, `workouts` +1, `week_workouts` +1; у `p2` проверить дневной лимит: заранее у `p2` 2 тренировки за сегодня → у него XP за тренировку нет, у `p1` есть.
5. **AC-9:** `pf` (Fran, paired) `p3` + `p4` → `personal_records` у обоих без `b:<fran>:*`, `is_pr = false`, нет `baseline`/`pr` в xp_events, нет бейджа `fran` (бейдж `first_result` выдаётся).
6. **AC-10:** `p1` повторно в `pw` → `already_logged`; `p2` сам в `pw` → `already_logged`.
7. **AC-11:** `p5` выбирает `p1` → `partner_already_logged`; число результатов и xp_events у `p5` не изменилось (ничего не сохранено).
8. **AC-12/AC-22:** напарник = себе, `U.out`, `N.b`, случайный uuid → `invalid_partner`; `U.out` вызывает `log_result` на `pw` → `wod_not_found`.
9. **AC-13:** `pn` (обычный) + `p_partner` → `invalid_partner`; `p5` записывает `pw` без напарника → одна строка, на доске `partner_id is null`, `category = 'f'`, `is_pr = false`.
10. **AC-14:** уведомление `pair_logged` у `p2` с точным текстом (проверить `format_score`: 754 → `12:34`); при `p4.notify = false` уведомление для `p4` не создаётся.
11. **AC-18/AC-19:** `wod_leaderboard` по `pw`: одна строка на пару (`p2` отдельной строкой нет); `p3`+`p4` (м+м, хуже) → место 2 в `m`, `p1`+`p2` → место 1 в `m`; `pc`+`po` (м+ж) → `category = 'x'`; `p6`+`p7` (ж+ж) → `category = 'f'`, отдельно от `p5` (без напарника, тоже `f`).
12. **AC-20:** `daily_podium()` → podium-XP получают и `p1`, и `p2` (место 1), `p3` и `p4` (место 2); доска `x` с одной парой не награждается; повторный запуск ничего не дублирует. `athlete_points` за сегодня: у `p2` `blocks = 1`, `beaten = 1`, `days = 1` — как у `p1`.
13. **AC-21:** по `pw` у пары `p1+p2` ровно один пост `result` (`user_id = p1`, `payload.partner_name = 'p2'`, `is_pr = false`), у `p2` поста результата нет.
14. **AC-15/AC-23/AC-22 (запреты):** `p2` → `delete_result(своя строка)` → `forbidden`; `p3` → `delete_result(строка p1)` → `forbidden`; `p3` → `unlink_pair_result(строка p2)` → `forbidden`; `p1` → `unlink_pair_result(строка p2)` → `forbidden`; `U.out` и `N.b` → `unlink_pair_result` / `delete_result` → `forbidden`; несуществующий id → `not_found`.
15. **AC-16:** `p2` отвязывается → его строки нет, XP `p2` вернулся к значению до записи (без учёта бейджей), `workouts`/`week_workouts` −1; у `p1` строка осталась, `partner_id is null`, XP не изменился; на доске `p1` один, `category = 'm'`; у `p1` уведомление `pair_unlinked`; из payload поста убран `partner_name`; `p2` может записать `pw` заново.
16. **AC-17:** `p3` удаляет пару `p3+p4` → обеих строк нет, XP и серия откатились у обоих, у `p4` уведомление `pair_deleted` (если `notify`), `p4` может записаться заново; тренер `delete_result(строка напарника)` у другой пары → удалены обе строки.
17. **RLS (AC-22):** `U.out`: 0 строк в `wods`, `results`, `wod_leaderboard` зала; `pair_candidates(pw)` → `wod_not_found`. Член зала: `pair_candidates(pw)` без себя, у `p1` `logged = true`, у свободного — `false` (AC-5, AC-6).
18. `copy_week` переносит `paired`; `check_badges`: Fran в парном блоке не даёт `fran`, после личного Fran — даёт (регрессия); `delete_result` личного Fran не восстанавливает PR из парного результата.
19. Прямой `insert into results (…, partner_id)` атлетом → ошибка (как и сейчас).

### vitest
- `lib/pair.test.ts`: `pairLabel` (пара / без напарника / обычный), `filterBoard` (m, f, x, all; категория null видна только во «Все»), `filterCandidates` (регистр, ё/е, пустой запрос), `pairErrorText`.
- `lib/rank.test.ts`: регрессия не нужна (логика не меняется).

### e2e (для qa)
- coach: AC-1 (переключатель и метка на «Сегодня»/«Неделе»), AC-2 (текст ошибки).
- athlete: AC-4, AC-5 (390px без горизонтального скролла, строка ≥ 48px), AC-6, AC-7, AC-11 (текст с именем), AC-13 (обычный блок без поля), AC-15 (у напарника «Отвязаться», нет «⋯»), AC-18, AC-19, AC-21.
- Права и игровые расчёты (AC-3, AC-8–AC-10, AC-12, AC-14, AC-16, AC-17, AC-20, AC-22, AC-23) проверяют тесты БД; в e2e их достаточно увидеть в интерфейсе.

## Покрытие критериев
AC-1 create/update_wod, NewWod/Week/Today · AC-2 `paired_locked` · AC-3 `forbidden` · AC-4–AC-6 ResultSheet + `pair_candidates` · AC-7 две строки · AC-8 `apply_result_game` ×2 · AC-9 PR только при `not paired`, `check_badges` · AC-10/AC-11 unique + порядок вставки · AC-12/AC-13 `invalid_partner` · AC-14 `pair_logged` · AC-15 UI + `forbidden` в `delete_result` · AC-16 `unlink_pair_result` · AC-17 `delete_result` + `pair_deleted` · AC-18/AC-19 вью `category` + LeaderboardPage · AC-20 `daily_podium`/`athlete_points` · AC-21 один пост · AC-22/AC-23 проверки RPC и RLS.

## Риски
- **Самое рискованное — рефакторинг `log_result`/`delete_result`.** Он затрагивает игру у всех пользователей. Существующие проверки этапов 2–4 и номинаций в `db.test.mjs` должны пройти без изменений; developer переносит код один в один, без «улучшений».
- **Вью `wod_leaderboard`:** только `create or replace` и только добавление колонок в конец, иначе пропадут гранты и сломается PostgREST-кэш. После деплоя схема PostgREST перечитывается автоматически (DDL-триггер Supabase).
- **Перегрузки функций:** обязательно `drop function` старых сигнатур `create_wod`/`update_wod`/`log_result` (с точным списком типов) перед `create`, иначе named-вызовы станут неоднозначными («function is not unique»). После этого обновить revoke/grant под новые сигнатуры.
- **Гонки и взаимоблокировки:** вставка строк и блокировки `user_stats` — строго в порядке user_id. В PGlite это не проверить (одно соединение), поэтому developer описывает это в комментарии к коду.
- **Безопасность:** `security definer` у `pair_candidates` раскрывает имена членов зала только члену этого зала; `unlink_pair_result` проверяет `user_id = auth.uid()`, а не роль. Скрытие кнопок во фронтенде — не защита: права покрываются тестами БД (п. 14, 17).
- **Производительность:** во вью два `left join` по уникальному индексу `(wod_id, user_id)` и PK `profiles` — дёшево; `athlete_points` получает один `union all`. Новых запросов на каждый рендер нет, кроме `pair_candidates` при открытии шторки парного блока.
- **Данные прода:** миграция только добавляет колонки с безопасными значениями по умолчанию; для существующих блоков и результатов поведение доски, очков и PR то же (`category = sex`). Боевую базу при разработке не трогать; `publish-day.mjs` не запускать.
- **Cron:** расписания не меняются; `daily_podium` и `award_due` в 23:59/00:10 сразу работают по новым правилам — проверено тестами п. 12.
- **Лента после отвязки:** 🔥 и комментарии к посту пары остаются у записавшего, и `fires_received` не делится. Это осознанное упрощение: пост принадлежит записавшему.

## Порядок работы
1. Миграция: колонки, ограничения, индекс, `format_score`, вью `wod_leaderboard` → `cd supabase/tests && npm test`: все существующие проверки зелёные.
2. `apply_result_game` + `revert_result_game`; `log_result` и `delete_result` переписаны через них **без** парной логики → существующие тесты зелёные (рефакторинг без изменения поведения).
3. `create_wod`/`update_wod`/`copy_week` с `paired` (drop старых сигнатур, revoke/grant) + тесты п. 1, 2, 18 (copy_week) → зелёные.
4. Парная запись в `log_result`, `pair_candidates`, уведомление; `check_badges` → тесты п. 3–11, 13, 17, 18 → зелёные.
5. `unlink_pair_result`, парная ветка `delete_result`, уведомления → тесты п. 14–16, 19 → зелёные.
6. `daily_podium`, `athlete_points` → тест п. 12 и прежние проверки номинаций/пьедестала → зелёные.
7. Фронтенд: `lib/pair.ts` + `pair.test.ts`, типы и запросы в `wod.ts`/`social.ts`/`stats.ts`, `errorText` → `npm run lint && npm test && npm run build`.
8. Экраны: NewWod/Week/Today (метка, переключатель, «Отвязаться») → ResultSheet (напарник, выбор) → Celebration → Leaderboard → Feed → Profile/Stats → lint/test/build; ручная проверка через `vite preview` + подменённые ответы Supabase на 390px.
9. Самопроверка по `.claude/agents/verifier.md` (режим developer); без коммита и пуша без указания человека.
