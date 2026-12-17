/** Подстановка {name}, {link} … в строку словаря. Отдельный файл: supabase.ts импортирует его без хуков (без циклов). */
export function fmt(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
