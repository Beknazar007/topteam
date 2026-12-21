-- Строка «⏱ Долг» на «Чтении» (решение человека 2026-12-22: «очень сложно добавлять на предыдущие недели»):
-- ученик больше не листает недели стрелками, а видит первую недочитанную страницу прямо над листом и открывает её
-- одним нажатием. Для этого student_reading_weeks отдаёт у каждой прошлой недели число прочтений частей
-- (count_a, count_b) — тем же расчётом, что статус части (hifz_user_part_reach, миграция 030).
-- Таблицы, права и данные прода не меняются; остальное тело функции — как в 030.
--
-- Ручной откат: повторно выполнить определение student_reading_weeks из 20261221000030_progress_catchup.sql.
create or replace function public.student_reading_weeks() returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  g uuid; cur date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select gym_id into g from gym_members where user_id = auth.uid() and role = 'student';
  if g is null then raise exception 'forbidden'; end if;
  cur := hifz_week_at(g, now());
  perform ensure_week(g, auth.uid(), cur);  -- бэкфилл, как в sync_reps: список совпадает с тем, что примет запись
  return jsonb_build_object('current', cur, 'weeks', coalesce((
    select jsonb_agg(jsonb_build_object('week_start', wp.week_start, 'page_a', wp.page_a, 'page_b', wp.page_b, 'reps', wp.reps,
                                        'count_a', coalesce(ra.n, 0), 'count_b', coalesce(rb.n, 0))
                     order by wp.week_start desc)
    from week_pages wp
    left join lateral hifz_user_part_reach(g, auth.uid(), wp.week_start, wp.week_start, now()) ra on ra.part = 'A'
    left join lateral hifz_user_part_reach(g, auth.uid(), wp.week_start, wp.week_start, now()) rb on rb.part = 'B'
    where wp.gym_id = g and wp.user_id = auth.uid() and wp.week_start < cur and not wp.imported and wp.page_a is not null), '[]'::jsonb));
end $$;
revoke execute on function public.student_reading_weeks() from public, anon;
grant execute on function public.student_reading_weeks() to authenticated;
