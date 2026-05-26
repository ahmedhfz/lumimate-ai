-- Cover composite foreign keys reported by Supabase Performance Advisor.
-- These indexes reduce FK check and join cost without changing application behavior.

create index if not exists daily_plan_blocks_plan_user_idx
on public.daily_plan_blocks (daily_plan_id, user_id);

create index if not exists daily_plan_blocks_related_task_user_idx
on public.daily_plan_blocks (related_task_id, user_id);

create index if not exists habit_logs_habit_user_idx
on public.habit_logs (habit_id, user_id);

create index if not exists streaks_habit_user_idx
on public.streaks (habit_id, user_id);

create index if not exists task_label_links_label_user_idx
on public.task_label_links (label_id, user_id);

create index if not exists task_label_links_task_user_idx
on public.task_label_links (task_id, user_id);

create index if not exists tasks_goal_user_idx
on public.tasks (goal_id, user_id);
