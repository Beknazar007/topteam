import { createClient } from '@supabase/supabase-js';
import { fmt } from './i18n/fmt';
import { ru, type Dict } from './i18n/ru';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && anonKey);

if (!isSupabaseConfigured) {
  console.warn('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY не заданы — см. apps/web/.env.example');
}

export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** Вызов публичной Edge Function. Возвращает статус и JSON (без исключений на 4xx). */
export async function callFunction<T>(name: string, body: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey ?? '' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

/** Понятный текст ошибки RPC для пользователя на языке интерфейса (t = useT()). */
export function errorText(e: unknown, t: Dict = ru): string {
  const err = e as { message?: string; details?: string; detail?: string } | null;
  const msg = err?.message ?? String(e);
  // already_in_group: название текущей группы приходит в detail (AC-5)
  if (msg.includes('already_in_group')) {
    const name = err?.details ?? err?.detail;
    return name ? fmt(t.err.already_in_group, { name }) : t.err.already_in_group_plain;
  }
  const codes = [
    'invalid_invite_code',
    'invalid_name',
    'not_authenticated',
    'forbidden',
    'cannot_change_own_role',
    'invalid_role',
    'not_a_member',
    'not_a_student',
    'invalid_time',
    'invalid_week',
    'no_page',
    'forbidden_past_week',
    'invalid_op',
    'invalid_reps',
    'invalid_page',
    'verdict_closed',
    'invalid_part',
    'comment_too_long',
    'bad_week',
    'invalid_word',
    'note_too_long',
    'invalid_goal',
    'invalid_surah',
    'invalid_ayah',
    'invalid_range',
    'invalid_due',
    'too_many_goals',
    'goal_closed',
    'invalid_verdict',
    'invalid_morning',
    'not_linked',
    'file_too_large',
    'invalid_file',
  ] as const;
  // Длинные коды раньше коротких: forbidden_past_week содержит forbidden
  for (const k of [...codes].sort((a, b) => b.length - a.length)) if (msg.includes(k)) return t.err[k];
  return t.err.generic;
}
