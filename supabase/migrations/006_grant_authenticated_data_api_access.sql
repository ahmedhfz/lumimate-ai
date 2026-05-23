-- Exposes authenticated app tables to Supabase Data API.
-- RLS policies still decide which rows each user can access.

grant select on public.ranks to authenticated;
grant select on public.streaks to authenticated;
grant select on public.xp_events to authenticated;
grant select on public.ai_messages to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.user_settings to authenticated;

grant select, insert, update, delete on public.goals to authenticated;
grant select, insert, update, delete on public.task_labels to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, update, delete on public.task_label_links to authenticated;
grant select, insert, update, delete on public.habits to authenticated;
grant select, insert, update, delete on public.habit_logs to authenticated;
grant select, insert, update, delete on public.daily_checkins to authenticated;
grant select, insert, update, delete on public.daily_plans to authenticated;
grant select, insert, update, delete on public.daily_plan_blocks to authenticated;
grant select, insert, update, delete on public.ai_threads to authenticated;
