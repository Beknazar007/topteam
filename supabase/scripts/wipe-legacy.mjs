// Разовое удаление пользователей и данных TopTeam в проде (решение 10 спеки specs/hifz.md, план — «Снос и выкатка», шаг 6).
// Запускать ТОЛЬКО после отдельного «да» человека и после дампа БД. Миграции данные пользователей не трогают — это делает этот скрипт.
//   node --env-file=supabase/.env.deploy supabase/scripts/wipe-legacy.mjs                              — пробный прогон: только счётчики
//   node --env-file=supabase/.env.deploy supabase/scripts/wipe-legacy.mjs --confirm ayvhxjbhfypzixnuwshy — удалить (одна транзакция)
// app_owners не трогается: владелец платформы остаётся после очистки.
const REF = 'ayvhxjbhfypzixnuwshy'; // ТОЛЬКО проект topteam
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) throw new Error('SUPABASE_ACCESS_TOKEN не задан (node --env-file=supabase/.env.deploy ...)');

// Подтверждение — именно ref проекта, а не просто флаг: защита от случайного запуска с --confirm из истории.
const i = process.argv.indexOf('--confirm');
const confirmArg = i >= 0 ? process.argv[i + 1] : undefined;
if (i >= 0 && confirmArg !== REF) throw new Error(`--confirm должен быть равен ${REF}`);
const confirm = confirmArg === REF;

async function q(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  return JSON.parse(text);
}

const COUNTS = `select
  (select count(*) from public.notifications)::int    as notifications,
  (select count(*) from public.login_requests)::int   as login_requests,
  (select count(*) from public.analytics_events)::int as analytics_events,
  (select count(*) from public.gym_members)::int      as gym_members,
  (select count(*) from public.gyms)::int             as gyms,
  (select count(*) from public.profiles)::int         as profiles,
  (select count(*) from auth.users)::int              as auth_users,
  (select count(*) from public.app_owners)::int       as app_owners_kept`;

console.log(confirm ? 'Сейчас:' : '[пробный прогон] Будет удалено:');
console.table((await q(COUNTS))[0]);
if (!confirm) {
  console.log(`Ничего не изменено. Для удаления: --confirm ${REF} (только после «да» человека и дампа).`);
  process.exit(0);
}

// Порядок — от зависимых к главным; данные хифза (этапы 1–6) уходят каскадом от profiles и gyms.
await q(`begin;
delete from public.notifications;
delete from public.login_requests;
delete from public.analytics_events;
delete from public.gym_members;
delete from public.gyms;
delete from public.profiles;
delete from auth.users;
commit;`);
console.log('Удалено. После:');
console.table((await q(COUNTS))[0]);
