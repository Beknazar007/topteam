// Ошибки на словах (этап 3): чистые помощники для «Ошибок», бейджа и листа мусхафа. Как marks в reference/hifz/app.js.
import type { WordMarks } from '../components/mushaf/MushafSheet';

/** Строка word_marks (RLS: ученик видит свои, staff — учеников своей группы). */
export interface Mark {
  id: string;
  user_id: string;
  word_key: string; // «сура:аят:слово»
  page: number;
  word: string;
  note: string;
  author: 'student' | 'ustaz';
  goal_id: string | null;
  fixed: boolean;
  updated_at: string;
}

/** «67:5:2» → [67, 5, 2]. */
export const keyParts = (k: string) => k.split(':').map(Number) as [number, number, number];

/** Число открытых ошибок — бейдж вкладки и «Ошибки (n)» (AC-12, AC-33). */
export const openCount = (marks: readonly Mark[] | undefined) => (marks ?? []).filter((m) => !m.fixed).length;

/** Сортировка «Ошибок»: по странице, затем по ключу слова численно (как в reference: 2:9:3 раньше 2:10:1). */
export function sortMarks(marks: readonly Mark[]): Mark[] {
  return [...marks].sort((a, b) => a.page - b.page || a.word_key.localeCompare(b.word_key, undefined, { numeric: true }));
}

/** Вкладка «К уроку» (открытые) или «Исправлено». */
export const filterMarks = (marks: readonly Mark[], tab: 'open' | 'fixed') => marks.filter((m) => (tab === 'open' ? !m.fixed : m.fixed));

/** Отметки для листа мусхафа: красное слово / зелёное «исправлено». */
export function marksMap(marks: readonly Mark[] | undefined): WordMarks {
  const r: WordMarks = {};
  for (const m of marks ?? []) r[m.word_key] = { ok: m.fixed };
  return r;
}

/**
 * Что можно в шторке слова (AC-17, AC-18, AC-32):
 * staff — всё; ученик — свои отметки править и удалять, на замечании устаза — только «Исправлено» / «Вернуть».
 * Права всё равно проверяет БД (mark_word / delete_mark → forbidden), здесь — только какие кнопки показать.
 */
export function markRights(mark: Pick<Mark, 'author'> | undefined, staff: boolean) {
  const own = !mark || staff || mark.author === 'student';
  return { edit: own, del: Boolean(mark) && own, fix: Boolean(mark) };
}

/**
 * Есть ли несохранённая правка заметки: только у существующей отметки, только если поле трогали (draft ≠ null)
 * и текст отличается от сервера. Не тронутое поле не сохраняется при закрытии — иначе пустое поле, открытое до загрузки
 * отметок, стирало бы заметку (ревью этапа 3, №1).
 */
export function wordSheetChanged(mark: Pick<Mark, 'note'> | undefined, canEdit: boolean, draft: string | null): boolean {
  return Boolean(mark) && canEdit && draft !== null && draft.trim() !== mark!.note;
}
