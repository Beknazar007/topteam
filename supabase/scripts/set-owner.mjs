// Назначить владельца платформы (может создать группу, AC-3) по Telegram id — план specs/hifz.plan.md, «Снос и выкатка», шаг 7.
// Запускать только после «да» человека. Работает и до первого входа владельца: связь — по profiles.tg_id.
//   node --env-file=supabase/.env.deploy supabase/scripts/set-owner.mjs <tg_id>            — пробный прогон
//   node --env-file=supabase/.env.deploy supabase/scripts/set-owner.mjs <tg_id> --confirm  — записать в app_owners
const REF = 'ayvhxjbhfypzixnuwshy'; // ТОЛЬКО проект topteam
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) throw new Error('SUPABASE_ACCESS_TOKEN не задан (node --env-file=supabase/.env.deploy ...)');

const tgId = process.argv[2];
// Только цифры: значение подставляется в SQL, иначе это была бы инъекция.
// И не больше bigint (app_owners.tg_id): 20 цифр прошли бы регулярку, но запрос упал бы уже на сервере.
const BIGINT_MAX = 9223372036854775807n;
if (!/^\d{1,19}$/.test(tgId ?? '') || BigInt(tgId) < 1n || BigInt(tgId) > BIGINT_MAX) {
  throw new Error('Укажи Telegram id положительным числом до 9223372036854775807: set-owner.mjs <tg_id> [--confirm]');
}
const confirm = process.argv.includes('--confirm');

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

const [state] = await q(`select
  exists (select 1 from public.app_owners where tg_id = ${tgId}) as already_owner,
  (select display_name from public.profiles where tg_id = ${tgId}) as profile_name`);
console.log(`tg_id ${tgId}: ${state.already_owner ? 'уже владелец' : 'ещё не владелец'}; профиль — ${state.profile_name ?? 'нет (появится после первого входа)'}`);
if (!confirm) {
  console.log('[пробный прогон] Ничего не изменено. Для записи: --confirm');
  process.exit(0);
}
await q(`insert into public.app_owners (tg_id, note) values (${tgId}, 'set-owner.mjs') on conflict do nothing`);
console.log('Готово: владелец записан в app_owners.');
