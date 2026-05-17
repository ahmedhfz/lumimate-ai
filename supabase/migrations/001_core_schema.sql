-- Core MVP schema for Gorev Takip / NoraMate AI.
-- Frontend integration is intentionally handled in a later checkpoint.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.ranks (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  level integer not null unique check (level > 0),
  min_xp integer not null unique check (min_xp >= 0),
  icon_url text,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  timezone text not null default 'Europe/Istanbul',
  locale text not null default 'tr',
  onboarding_completed boolean not null default false,
  current_rank_id uuid references public.ranks(id) on delete set null,
  total_xp integer not null default 0 check (total_xp >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  theme text not null default 'light' check (theme in ('light', 'dark', 'system')),
  daily_reminder_time time,
  week_starts_on integer not null default 1 check (week_starts_on between 0 and 6),
  notification_enabled boolean not null default true,
  ai_tone text not null default 'supportive',
  privacy_mode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text,
  category text,
  status text not null default 'active' check (status in ('active', 'completed', 'paused', 'cancelled', 'archived')),
  target_date date,
  progress_value numeric(12, 2) not null default 0,
  target_value numeric(12, 2),
  unit text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.task_labels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  color text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  goal_id uuid,
  title text not null,
  description text,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done', 'skipped', 'archived')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  energy_level text check (energy_level in ('low', 'medium', 'high')),
  focus_level text check (focus_level in ('low', 'medium', 'high')),
  due_date date,
  start_time timestamptz,
  end_time timestamptz,
  completed_at timestamptz,
  xp_reward integer not null default 10 check (xp_reward >= 0),
  source text not null default 'manual' check (source in ('manual', 'ai', 'calendar', 'recurring', 'import')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (goal_id, user_id) references public.goals(id, user_id) on delete set null (goal_id),
  check (end_time is null or start_time is null or end_time >= start_time)
);

create table if not exists public.task_label_links (
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null,
  label_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (task_id, label_id),
  foreign key (task_id, user_id) references public.tasks(id, user_id) on delete cascade,
  foreign key (label_id, user_id) references public.task_labels(id, user_id) on delete cascade
);

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text,
  frequency_type text not null default 'daily' check (frequency_type in ('daily', 'weekly', 'custom')),
  target_count integer not null default 1 check (target_count > 0),
  target_unit text not null default 'count',
  days_of_week integer[] not null default '{}',
  xp_reward integer not null default 10 check (xp_reward >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  log_date date not null,
  value numeric(12, 2) not null default 1,
  status text not null default 'done' check (status in ('done', 'partial', 'missed')),
  note text,
  created_at timestamptz not null default now(),
  unique (habit_id, log_date),
  foreign key (habit_id, user_id) references public.habits(id, user_id) on delete cascade
);

create table if not exists public.daily_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  checkin_date date not null,
  checkin_type text not null default 'morning' check (checkin_type in ('morning', 'evening', 'ad_hoc')),
  mood text,
  energy_score integer check (energy_score between 1 and 10),
  stress_score integer check (stress_score between 1 and 10),
  focus_score integer check (focus_score between 1 and 10),
  free_text text,
  created_at timestamptz not null default now(),
  unique (user_id, checkin_date, checkin_type)
);

create table if not exists public.daily_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_date date not null,
  summary text,
  load_score integer check (load_score between 0 and 100),
  ai_generated boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'active', 'completed', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plan_date),
  unique (id, user_id)
);

create table if not exists public.daily_plan_blocks (
  id uuid primary key default gen_random_uuid(),
  daily_plan_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text,
  start_time timestamptz,
  end_time timestamptz,
  block_type text not null default 'task' check (block_type in ('focus', 'break', 'routine', 'task', 'personal', 'calendar')),
  related_task_id uuid,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (daily_plan_id, user_id) references public.daily_plans(id, user_id) on delete cascade,
  foreign key (related_task_id, user_id) references public.tasks(id, user_id) on delete set null (related_task_id),
  check (end_time is null or start_time is null or end_time >= start_time)
);

create table if not exists public.streaks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  streak_type text not null check (streak_type in ('task', 'habit', 'daily_login', 'overall')),
  habit_id uuid,
  current_count integer not null default 0 check (current_count >= 0),
  best_count integer not null default 0 check (best_count >= 0),
  last_active_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (habit_id, user_id) references public.habits(id, user_id) on delete cascade,
  check (
    (streak_type = 'habit' and habit_id is not null)
    or (streak_type <> 'habit' and habit_id is null)
  )
);

create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null,
  reason text not null,
  related_entity_type text,
  related_entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.ai_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text,
  thread_date date,
  context_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system', 'tool')),
  content text not null,
  model text,
  token_count integer check (token_count is null or token_count >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (thread_id, user_id) references public.ai_threads(id, user_id) on delete cascade
);

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists set_user_settings_updated_at on public.user_settings;
create trigger set_user_settings_updated_at
before update on public.user_settings
for each row execute function public.set_updated_at();

drop trigger if exists set_goals_updated_at on public.goals;
create trigger set_goals_updated_at
before update on public.goals
for each row execute function public.set_updated_at();

drop trigger if exists set_task_labels_updated_at on public.task_labels;
create trigger set_task_labels_updated_at
before update on public.task_labels
for each row execute function public.set_updated_at();

drop trigger if exists set_tasks_updated_at on public.tasks;
create trigger set_tasks_updated_at
before update on public.tasks
for each row execute function public.set_updated_at();

drop trigger if exists set_habits_updated_at on public.habits;
create trigger set_habits_updated_at
before update on public.habits
for each row execute function public.set_updated_at();

drop trigger if exists set_daily_plans_updated_at on public.daily_plans;
create trigger set_daily_plans_updated_at
before update on public.daily_plans
for each row execute function public.set_updated_at();

drop trigger if exists set_streaks_updated_at on public.streaks;
create trigger set_streaks_updated_at
before update on public.streaks
for each row execute function public.set_updated_at();

drop trigger if exists set_ai_threads_updated_at on public.ai_threads;
create trigger set_ai_threads_updated_at
before update on public.ai_threads
for each row execute function public.set_updated_at();

create index if not exists profiles_current_rank_id_idx on public.profiles (current_rank_id);
create index if not exists user_settings_user_id_idx on public.user_settings (user_id);

create index if not exists goals_user_status_idx on public.goals (user_id, status);
create index if not exists goals_user_target_date_idx on public.goals (user_id, target_date);

create unique index if not exists task_labels_user_lower_name_idx
  on public.task_labels (user_id, lower(name));
create index if not exists task_labels_user_id_idx on public.task_labels (user_id);
create index if not exists task_label_links_user_id_idx on public.task_label_links (user_id);
create index if not exists task_label_links_label_id_idx on public.task_label_links (label_id);

create index if not exists tasks_user_status_due_date_idx on public.tasks (user_id, status, due_date);
create index if not exists tasks_user_completed_at_idx on public.tasks (user_id, completed_at);
create index if not exists tasks_user_goal_id_idx on public.tasks (user_id, goal_id);
create index if not exists tasks_open_due_date_idx
  on public.tasks (user_id, due_date)
  where status in ('todo', 'in_progress');

create index if not exists habits_user_active_idx on public.habits (user_id, is_active);
create index if not exists habit_logs_user_log_date_idx on public.habit_logs (user_id, log_date);
create index if not exists habit_logs_habit_id_idx on public.habit_logs (habit_id);

create index if not exists daily_checkins_user_date_idx on public.daily_checkins (user_id, checkin_date);
create index if not exists daily_plans_user_date_idx on public.daily_plans (user_id, plan_date);
create index if not exists daily_plan_blocks_user_time_idx on public.daily_plan_blocks (user_id, start_time, end_time);
create index if not exists daily_plan_blocks_plan_id_idx on public.daily_plan_blocks (daily_plan_id);
create index if not exists daily_plan_blocks_related_task_idx on public.daily_plan_blocks (related_task_id);

create index if not exists streaks_user_type_idx on public.streaks (user_id, streak_type);
create unique index if not exists streaks_user_non_habit_type_unique_idx
  on public.streaks (user_id, streak_type)
  where habit_id is null;
create unique index if not exists streaks_user_habit_unique_idx
  on public.streaks (user_id, habit_id)
  where habit_id is not null;

create index if not exists xp_events_user_created_at_idx on public.xp_events (user_id, created_at desc);
create index if not exists xp_events_related_entity_idx on public.xp_events (related_entity_type, related_entity_id);

create index if not exists ai_threads_user_date_idx on public.ai_threads (user_id, thread_date);
create index if not exists ai_messages_thread_created_at_idx on public.ai_messages (thread_id, created_at);
create index if not exists ai_messages_user_created_at_idx on public.ai_messages (user_id, created_at desc);
create index if not exists ai_messages_metadata_gin_idx on public.ai_messages using gin (metadata);
