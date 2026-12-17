// Данные стенда: группы, роли, страницы, прочтения, ошибки и фрагменты — через RPC от имени людей, как в приложении.
// Суперпользователем — только то, чего приложение не умеет: auth.users/profiles (вход через бота), app_owners
// (скрипт set-owner.mjs) и постоянные коды групп.
import { randomUUID } from 'node:crypto';
import { Backend } from './backend';
import { GROUP, GROUP2, PEOPLE, type Role } from './people';

export type SeedInfo = {
  g1: string;
  g2: string;
  week: string; // текущая неделя группы 1 на момент сида (воскресенье)
  part: 'A' | 'B'; // текущая часть на момент сида
  goalUstaz: string; // фрагмент от устаза: Аль-Мульк 1–10
  goalOwn: string; // свой фрагмент ученика: Ан-Наба 1–5, 10 повторений
  markUstaz: string; // замечание устаза на стр. 64
  markOwn: string; // своя отметка ученика на стр. 64
};

// Слова листа 64 (Аль Имран 3:109) — ключи из apps/web/public/mushaf/mushaf-data.js
export const WORDS = {
  ustaz: { key: '3:109:10', word: 'تُرۡجَعُ', note: 'Тажвид: мадд' },
  own: { key: '3:109:11', word: 'ٱلۡأُمُورُ', note: 'Моя заметка' },
  free: { key: '3:109:4', word: 'ٱلسَّمَٰوَٰتِ' }, // не отмечено — для новых отметок в тестах
};
export const PAGE_A = 64;
export const READS_SEEDED = 3;

export async function seed(b: Backend): Promise<SeedInfo> {
  for (const p of Object.values(PEOPLE)) {
    await b.sql(`insert into auth.users (id) values ($1)`, [p.id]);
    await b.sql(`insert into profiles (id, tg_id, display_name, lang) values ($1, $2, $3, $4)`, [p.id, p.tg, p.name, p.lang]);
    if ('appOwner' in p && p.appOwner) await b.sql(`insert into app_owners (tg_id, note) values ($1, 'стенд e2e')`, [p.tg]);
  }
  const as = (r: Role) => ({ uid: PEOPLE[r].id });
  const rpc = (r: Role, fn: string, args: Record<string, unknown> = {}) => b.rpc(as(r), fn, args) as Promise<Record<string, any>>;

  // Группа 1: владелец, устаз, два ученика
  const g1 = (await rpc('owner', 'create_group', { p_name: GROUP.name })).id as string;
  await b.sql(`update gyms set invite_code = $2 where id = $1`, [g1, GROUP.code]);
  for (const r of ['ustaz', 'student', 'nopage'] as const) await rpc(r, 'join_group', { p_code: GROUP.code });
  await rpc('owner', 'set_member_role', { p_gym: g1, p_user: PEOPLE.ustaz.id, p_role: 'ustaz' });
  // Страница группы (group-page): одна на всех учеников группы 1 — у student и nopage сразу 64/65
  await rpc('ustaz', 'set_group_page', { p_gym: g1, p_page: PAGE_A });

  // Группа 2 (чужая для устаза группы 1)
  const g2 = (await rpc('owner2', 'create_group', { p_name: GROUP2.name })).id as string;
  await b.sql(`update gyms set invite_code = $2 where id = $1`, [g2, GROUP2.code]);
  // У группы 2 страницы нет: student2 — ученик без назначенной страницы (AC-11, AC-22)
  await rpc('student2', 'join_group', { p_code: GROUP2.code });

  // Прочтения ученика в текущей части (минуту назад — нажатия из прошлого сервер принимает до 14 дней)
  const [{ week, part }] = await b.sql<{ week: string; part: 'A' | 'B' }>(
    `select to_char(hifz_week_at($1, now()), 'YYYY-MM-DD') week, hifz_current_part($1, now()) part`,
    [g1],
  );
  const at = Date.now() - 60_000;
  const ops = Array.from({ length: READS_SEEDED }, (_, i) => ({ id: randomUUID(), op: 'add', kind: 'page', week, part, at: at + i * 1000 }));
  const synced = await rpc('student', 'sync_reps', { p_ops: ops });
  if (!JSON.stringify(synced).includes('"ok"')) throw new Error('сид: sync_reps ' + JSON.stringify(synced));

  // Ошибки на стр. 64: замечание устаза и своя отметка ученика
  const markUstaz = (await rpc('ustaz', 'mark_word', { p_user: PEOPLE.student.id, p_word_key: WORDS.ustaz.key, p_page: PAGE_A, p_word: WORDS.ustaz.word, p_note: WORDS.ustaz.note })).id;
  const markOwn = (await rpc('student', 'mark_word', { p_user: null, p_word_key: WORDS.own.key, p_page: PAGE_A, p_word: WORDS.own.word, p_note: WORDS.own.note })).id;

  // Фрагменты: от устаза (Аль-Мульк 1–10) и свой (Ан-Наба 1–5, 10 повторений)
  const [{ due }] = await b.sql<{ due: string }>(`select to_char(bishkek_today() + 3, 'YYYY-MM-DD') due`);
  const goalUstaz = (await rpc('ustaz', 'save_goal', { p_id: null, p_user: PEOPLE.student.id, p_surah: 67, p_from: 1, p_to: 10, p_due: due, p_reps: null })).id;
  const goalOwn = (await rpc('student', 'save_goal', { p_id: null, p_user: null, p_surah: 78, p_from: 1, p_to: 5, p_due: due, p_reps: 10 })).id;

  b.calls = [];
  return { g1, g2, week, part, goalUstaz, goalOwn, markUstaz, markOwn };
}
