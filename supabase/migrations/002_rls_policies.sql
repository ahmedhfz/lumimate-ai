-- Row Level Security policies for the MVP schema.

alter table public.ranks enable row level security;
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.goals enable row level security;
alter table public.task_labels enable row level security;
alter table public.tasks enable row level security;
alter table public.task_label_links enable row level security;
alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;
alter table public.daily_checkins enable row level security;
alter table public.daily_plans enable row level security;
alter table public.daily_plan_blocks enable row level security;
alter table public.streaks enable row level security;
alter table public.xp_events enable row level security;
alter table public.ai_threads enable row level security;
alter table public.ai_messages enable row level security;

drop policy if exists "ranks_select_authenticated" on public.ranks;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;
drop policy if exists "user_settings_select_own" on public.user_settings;
drop policy if exists "user_settings_insert_own" on public.user_settings;
drop policy if exists "user_settings_update_own" on public.user_settings;
drop policy if exists "user_settings_delete_own" on public.user_settings;
drop policy if exists "goals_select_own" on public.goals;
drop policy if exists "goals_insert_own" on public.goals;
drop policy if exists "goals_update_own" on public.goals;
drop policy if exists "goals_delete_own" on public.goals;
drop policy if exists "task_labels_select_own" on public.task_labels;
drop policy if exists "task_labels_insert_own" on public.task_labels;
drop policy if exists "task_labels_update_own" on public.task_labels;
drop policy if exists "task_labels_delete_own" on public.task_labels;
drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_insert_own" on public.tasks;
drop policy if exists "tasks_update_own" on public.tasks;
drop policy if exists "tasks_delete_own" on public.tasks;
drop policy if exists "task_label_links_select_own" on public.task_label_links;
drop policy if exists "task_label_links_insert_own" on public.task_label_links;
drop policy if exists "task_label_links_update_own" on public.task_label_links;
drop policy if exists "task_label_links_delete_own" on public.task_label_links;
drop policy if exists "habits_select_own" on public.habits;
drop policy if exists "habits_insert_own" on public.habits;
drop policy if exists "habits_update_own" on public.habits;
drop policy if exists "habits_delete_own" on public.habits;
drop policy if exists "habit_logs_select_own" on public.habit_logs;
drop policy if exists "habit_logs_insert_own" on public.habit_logs;
drop policy if exists "habit_logs_update_own" on public.habit_logs;
drop policy if exists "habit_logs_delete_own" on public.habit_logs;
drop policy if exists "daily_checkins_select_own" on public.daily_checkins;
drop policy if exists "daily_checkins_insert_own" on public.daily_checkins;
drop policy if exists "daily_checkins_update_own" on public.daily_checkins;
drop policy if exists "daily_checkins_delete_own" on public.daily_checkins;
drop policy if exists "daily_plans_select_own" on public.daily_plans;
drop policy if exists "daily_plans_insert_own" on public.daily_plans;
drop policy if exists "daily_plans_update_own" on public.daily_plans;
drop policy if exists "daily_plans_delete_own" on public.daily_plans;
drop policy if exists "daily_plan_blocks_select_own" on public.daily_plan_blocks;
drop policy if exists "daily_plan_blocks_insert_own" on public.daily_plan_blocks;
drop policy if exists "daily_plan_blocks_update_own" on public.daily_plan_blocks;
drop policy if exists "daily_plan_blocks_delete_own" on public.daily_plan_blocks;
drop policy if exists "streaks_select_own" on public.streaks;
drop policy if exists "streaks_insert_own" on public.streaks;
drop policy if exists "streaks_update_own" on public.streaks;
drop policy if exists "streaks_delete_own" on public.streaks;
drop policy if exists "xp_events_select_own" on public.xp_events;
drop policy if exists "ai_threads_select_own" on public.ai_threads;
drop policy if exists "ai_threads_insert_own" on public.ai_threads;
drop policy if exists "ai_threads_update_own" on public.ai_threads;
drop policy if exists "ai_threads_delete_own" on public.ai_threads;
drop policy if exists "ai_messages_select_own" on public.ai_messages;

create policy "ranks_select_authenticated"
on public.ranks
for select
to authenticated
using (true);

create policy "profiles_select_own"
on public.profiles
for select
to authenticated
using ((select auth.uid()) = id);

create policy "profiles_insert_own"
on public.profiles
for insert
to authenticated
with check ((select auth.uid()) = id);

create policy "profiles_update_own"
on public.profiles
for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "user_settings_select_own"
on public.user_settings
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "user_settings_insert_own"
on public.user_settings
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "user_settings_update_own"
on public.user_settings
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "goals_select_own"
on public.goals
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "goals_insert_own"
on public.goals
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "goals_update_own"
on public.goals
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "goals_delete_own"
on public.goals
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "task_labels_select_own"
on public.task_labels
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "task_labels_insert_own"
on public.task_labels
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "task_labels_update_own"
on public.task_labels
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "task_labels_delete_own"
on public.task_labels
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "tasks_select_own"
on public.tasks
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "tasks_insert_own"
on public.tasks
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "tasks_update_own"
on public.tasks
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "tasks_delete_own"
on public.tasks
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "task_label_links_select_own"
on public.task_label_links
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "task_label_links_insert_own"
on public.task_label_links
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "task_label_links_update_own"
on public.task_label_links
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "task_label_links_delete_own"
on public.task_label_links
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "habits_select_own"
on public.habits
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "habits_insert_own"
on public.habits
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "habits_update_own"
on public.habits
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "habits_delete_own"
on public.habits
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "habit_logs_select_own"
on public.habit_logs
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "habit_logs_insert_own"
on public.habit_logs
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "habit_logs_update_own"
on public.habit_logs
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "habit_logs_delete_own"
on public.habit_logs
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "daily_checkins_select_own"
on public.daily_checkins
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "daily_checkins_insert_own"
on public.daily_checkins
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "daily_checkins_update_own"
on public.daily_checkins
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "daily_checkins_delete_own"
on public.daily_checkins
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "daily_plans_select_own"
on public.daily_plans
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "daily_plans_insert_own"
on public.daily_plans
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "daily_plans_update_own"
on public.daily_plans
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "daily_plans_delete_own"
on public.daily_plans
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "daily_plan_blocks_select_own"
on public.daily_plan_blocks
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "daily_plan_blocks_insert_own"
on public.daily_plan_blocks
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "daily_plan_blocks_update_own"
on public.daily_plan_blocks
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "daily_plan_blocks_delete_own"
on public.daily_plan_blocks
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "streaks_select_own"
on public.streaks
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Streaks are updated by trusted RPC/server-side flows, not directly by the client.

create policy "xp_events_select_own"
on public.xp_events
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "ai_threads_select_own"
on public.ai_threads
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "ai_threads_insert_own"
on public.ai_threads
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "ai_threads_update_own"
on public.ai_threads
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "ai_threads_delete_own"
on public.ai_threads
for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "ai_messages_select_own"
on public.ai_messages
for select
to authenticated
using ((select auth.uid()) = user_id);
