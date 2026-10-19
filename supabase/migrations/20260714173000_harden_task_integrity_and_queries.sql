-- Serializes task progress mutations, preserves undo state and exposes bounded read RPCs.

do $$
begin
  if exists (
    select 1
    from public.task_label_links links
    left join public.tasks tasks
      on tasks.id = links.task_id
      and tasks.user_id = links.user_id
    left join public.task_labels labels
      on labels.id = links.label_id
      and labels.user_id = links.user_id
    where tasks.id is null or labels.id is null
  ) then
    raise exception 'task label preflight failed: orphan link detected';
  end if;
end;
$$;

create or replace function app_private.merge_legacy_task_labels()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
begin
  -- Aynı kullanıcıda iki etiket varsa linkleri canonical etikette birleştiriyoruz.
  -- Canonical eşleşme unique index ile aynı lower(name) kuralını kullanır; "İŞ" gibi
  -- varyantlar da canonical sayılır, böylece son rename adımı unique index'e çarpmaz.
  insert into public.task_label_links (user_id, task_id, label_id, created_at)
  select
    legacy_link.user_id,
    legacy_link.task_id,
    canonical_label.id,
    legacy_link.created_at
  from public.task_labels legacy_label
  join public.task_labels canonical_label
    on canonical_label.user_id = legacy_label.user_id
    and lower(canonical_label.name) = lower('İş')
  join public.task_label_links legacy_link
    on legacy_link.user_id = legacy_label.user_id
    and legacy_link.label_id = legacy_label.id
  where legacy_label.name = 'Is'
  on conflict (task_id, label_id) do nothing;

  delete from public.task_label_links legacy_link
  using public.task_labels legacy_label, public.task_labels canonical_label
  where legacy_label.name = 'Is'
    and legacy_label.id = legacy_link.label_id
    and legacy_label.user_id = legacy_link.user_id
    and canonical_label.user_id = legacy_label.user_id
    and lower(canonical_label.name) = lower('İş');

  delete from public.task_labels legacy_label
  using public.task_labels canonical_label
  where legacy_label.name = 'Is'
    and canonical_label.user_id = legacy_label.user_id
    and lower(canonical_label.name) = lower('İş');

  update public.task_labels
  set name = 'İş'
  where name = 'Is';
end;
$$;

revoke all on function app_private.merge_legacy_task_labels() from public, anon, authenticated;

select app_private.merge_legacy_task_labels();

create index if not exists tasks_user_due_id_active_idx
  on public.tasks (user_id, due_date, id)
  where status <> 'archived';

create table if not exists app_private.task_delete_snapshots (
  task_id uuid primary key,
  user_id uuid not null,
  previous_status text not null check (previous_status in ('todo', 'in_progress', 'done', 'skipped')),
  previous_completed_at timestamptz,
  deleted_at timestamptz not null default now(),
  foreign key (task_id, user_id)
    references public.tasks(id, user_id)
    on delete cascade
);

create index if not exists task_delete_snapshots_user_deleted_idx
  on app_private.task_delete_snapshots (user_id, deleted_at desc);

revoke all on table app_private.task_delete_snapshots from public, anon, authenticated;

create or replace function app_private.lock_user_progress(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if target_user_id is null then
    raise exception 'target_user_id is required';
  end if;

  -- Bütün progress mutation'ları kullanıcı UUID'sinden türetilen aynı transaction lock'unu alır.
  perform pg_advisory_xact_lock(hashtextextended(target_user_id::text, 0));
end;
$$;

revoke all on function app_private.lock_user_progress(uuid) from public, anon, authenticated;

create or replace function public.recalculate_user_progress(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  new_total_xp integer;
  new_rank_id uuid;
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  cursor_date date;
  current_streak integer := 0;
  best_streak integer := 0;
  running_streak integer := 0;
  previous_date date;
  completed_day date;
  latest_completed_day date;
begin
  perform app_private.lock_user_progress(target_user_id);

  select coalesce(sum(amount), 0)::integer
  into new_total_xp
  from public.xp_events
  where user_id = target_user_id;

  select id
  into new_rank_id
  from public.ranks
  where min_xp <= new_total_xp
  order by min_xp desc
  limit 1;

  update public.profiles
  set
    total_xp = new_total_xp,
    current_rank_id = coalesce(new_rank_id, current_rank_id)
  where id = target_user_id;

  cursor_date := local_today;
  while exists (
    select 1
    from public.tasks
    where user_id = target_user_id
      and status = 'done'
      and due_date = cursor_date
  ) loop
    current_streak := current_streak + 1;
    cursor_date := cursor_date - 1;
  end loop;

  for completed_day in
    select distinct due_date
    from public.tasks
    where user_id = target_user_id
      and status = 'done'
      and due_date is not null
    order by due_date
  loop
    latest_completed_day := completed_day;

    if previous_date is not null and completed_day = previous_date + 1 then
      running_streak := running_streak + 1;
    else
      running_streak := 1;
    end if;

    best_streak := greatest(best_streak, running_streak);
    previous_date := completed_day;
  end loop;

  insert into public.streaks (user_id, streak_type)
  values
    (target_user_id, 'task'),
    (target_user_id, 'overall')
  on conflict do nothing;

  update public.streaks
  set
    current_count = current_streak,
    best_count = best_streak,
    last_active_date = latest_completed_day
  where user_id = target_user_id
    and streak_type in ('task', 'overall')
    and habit_id is null;
end;
$$;

revoke all on function public.recalculate_user_progress(uuid) from public, anon, authenticated;

create or replace function app_private.create_task_with_label(
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_due_date date,
  p_start_time time,
  p_end_time time
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  new_task_id uuid;
  task_label_id uuid;
  raw_category text := coalesce(nullif(trim(p_category), ''), 'İş');
  clean_category text;
  clean_color text := coalesce(nullif(trim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(trim(p_priority), ''), 'medium');
begin
  if current_user_id is null then
    raise exception 'create_task_with_label requires an authenticated user';
  end if;

  if nullif(trim(p_title), '') is null then
    raise exception 'Task title is required';
  end if;

  clean_category := case when raw_category = 'Is' then 'İş' else raw_category end;

  insert into public.task_labels (user_id, name, color)
  values (current_user_id, clean_category, clean_color)
  on conflict (user_id, lower(name)) do update
  set color = coalesce(excluded.color, public.task_labels.color)
  returning id into task_label_id;

  insert into public.tasks (
    user_id,
    title,
    description,
    status,
    priority,
    due_date,
    start_time,
    end_time,
    completed_at,
    xp_reward,
    source
  )
  values (
    current_user_id,
    trim(p_title),
    nullif(trim(coalesce(p_description, '')), ''),
    'todo',
    clean_priority,
    p_due_date,
    case when p_due_date is not null and p_start_time is not null then (p_due_date + p_start_time) at time zone 'Europe/Istanbul' end,
    case when p_due_date is not null and p_end_time is not null then (p_due_date + p_end_time) at time zone 'Europe/Istanbul' end,
    null,
    case clean_priority when 'urgent' then 30 when 'high' then 20 else 10 end,
    'manual'
  )
  returning id into new_task_id;

  insert into public.task_label_links (user_id, task_id, label_id)
  values (current_user_id, new_task_id, task_label_id);

  return new_task_id;
end;
$$;

create or replace function app_private.update_task_with_label(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_due_date date,
  p_start_time time,
  p_end_time time
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_task public.tasks%rowtype;
  task_label_id uuid;
  raw_category text := coalesce(nullif(trim(p_category), ''), 'İş');
  clean_category text;
  clean_color text := coalesce(nullif(trim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(trim(p_priority), ''), 'medium');
begin
  if current_user_id is null then
    raise exception 'update_task_with_label requires an authenticated user';
  end if;

  if nullif(trim(p_title), '') is null then
    raise exception 'Task title is required';
  end if;

  perform app_private.lock_user_progress(current_user_id);

  select *
  into target_task
  from public.tasks
  where id = p_task_id
    and user_id = current_user_id
    and status <> 'archived'
  for update;

  if not found then
    raise exception 'Task not found';
  end if;

  clean_category := case when raw_category = 'Is' then 'İş' else raw_category end;

  insert into public.task_labels (user_id, name, color)
  values (current_user_id, clean_category, clean_color)
  on conflict (user_id, lower(name)) do update
  set color = coalesce(excluded.color, public.task_labels.color)
  returning id into task_label_id;

  update public.tasks
  set
    title = trim(p_title),
    description = nullif(trim(coalesce(p_description, '')), ''),
    priority = clean_priority,
    due_date = p_due_date,
    start_time = case when p_due_date is not null and p_start_time is not null then (p_due_date + p_start_time) at time zone 'Europe/Istanbul' end,
    end_time = case when p_due_date is not null and p_end_time is not null then (p_due_date + p_end_time) at time zone 'Europe/Istanbul' end,
    xp_reward = case clean_priority when 'urgent' then 30 when 'high' then 20 else 10 end
  where id = p_task_id
    and user_id = current_user_id;

  delete from public.task_label_links
  where task_id = p_task_id
    and user_id = current_user_id;

  insert into public.task_label_links (user_id, task_id, label_id)
  values (current_user_id, p_task_id, task_label_id);

  insert into public.xp_events (
    user_id,
    amount,
    reason,
    related_entity_type,
    related_entity_id,
    metadata
  )
  select
    current_user_id,
    tasks.xp_reward,
    'task_completed',
    'task',
    p_task_id,
    jsonb_build_object('title', tasks.title)
  from public.tasks
  where tasks.id = p_task_id
    and tasks.user_id = current_user_id
    and tasks.status = 'done'
  on conflict (user_id, related_entity_type, related_entity_id, reason)
  where related_entity_type = 'task' and reason = 'task_completed' and related_entity_id is not null
  do update
  set amount = excluded.amount,
      metadata = excluded.metadata;

  perform public.recalculate_user_progress(current_user_id);
end;
$$;

create or replace function app_private.set_task_completion(
  p_task_id uuid,
  p_completed boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_task public.tasks%rowtype;
begin
  if current_user_id is null then
    raise exception 'set_task_completion requires an authenticated user';
  end if;

  perform app_private.lock_user_progress(current_user_id);

  select *
  into target_task
  from public.tasks
  where id = p_task_id
    and user_id = current_user_id
    and status <> 'archived'
  for update;

  if not found then
    raise exception 'Task not found';
  end if;

  update public.tasks
  set
    status = case when p_completed then 'done' else 'todo' end,
    completed_at = case when p_completed then coalesce(completed_at, now()) else null end
  where id = p_task_id
    and user_id = current_user_id;

  if p_completed then
    insert into public.xp_events (
      user_id,
      amount,
      reason,
      related_entity_type,
      related_entity_id,
      metadata
    )
    values (
      current_user_id,
      target_task.xp_reward,
      'task_completed',
      'task',
      p_task_id,
      jsonb_build_object('title', target_task.title)
    )
    on conflict (user_id, related_entity_type, related_entity_id, reason)
    where related_entity_type = 'task' and reason = 'task_completed' and related_entity_id is not null
    do update
    set amount = excluded.amount,
        metadata = excluded.metadata;
  else
    delete from public.xp_events
    where user_id = current_user_id
      and related_entity_type = 'task'
      and related_entity_id = p_task_id
      and reason = 'task_completed';
  end if;

  perform public.recalculate_user_progress(current_user_id);
end;
$$;

create or replace function app_private.archive_task_with_progress(p_task_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_task public.tasks%rowtype;
begin
  if current_user_id is null then
    raise exception 'archive_task_with_progress requires an authenticated user';
  end if;

  perform app_private.lock_user_progress(current_user_id);

  select *
  into target_task
  from public.tasks
  where id = p_task_id
    and user_id = current_user_id
    and status <> 'archived'
  for update;

  if not found then
    raise exception 'Task not found';
  end if;

  insert into app_private.task_delete_snapshots (
    task_id,
    user_id,
    previous_status,
    previous_completed_at,
    deleted_at
  )
  values (
    target_task.id,
    current_user_id,
    target_task.status,
    target_task.completed_at,
    now()
  )
  on conflict (task_id) do update
  set
    previous_status = excluded.previous_status,
    previous_completed_at = excluded.previous_completed_at,
    deleted_at = excluded.deleted_at;

  update public.tasks
  set status = 'archived', completed_at = null
  where id = p_task_id
    and user_id = current_user_id;

  delete from public.xp_events
  where user_id = current_user_id
    and related_entity_type = 'task'
    and related_entity_id = p_task_id
    and reason = 'task_completed';

  perform public.recalculate_user_progress(current_user_id);

  return p_task_id;
end;
$$;

create or replace function app_private.delete_task_with_progress(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
begin
  perform app_private.archive_task_with_progress(p_task_id);
end;
$$;

create or replace function app_private.restore_task_with_progress(p_task_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_task public.tasks%rowtype;
  snapshot app_private.task_delete_snapshots%rowtype;
begin
  if current_user_id is null then
    raise exception 'restore_task_with_progress requires an authenticated user';
  end if;

  perform app_private.lock_user_progress(current_user_id);

  select *
  into target_task
  from public.tasks
  where id = p_task_id
    and user_id = current_user_id
    and status = 'archived'
  for update;

  if not found then
    raise exception 'Archived task not found';
  end if;

  select *
  into snapshot
  from app_private.task_delete_snapshots
  where task_id = p_task_id
    and user_id = current_user_id
  for update;

  if not found then
    raise exception 'Task restore snapshot not found';
  end if;

  update public.tasks
  set
    status = snapshot.previous_status,
    completed_at = snapshot.previous_completed_at
  where id = p_task_id
    and user_id = current_user_id;

  if snapshot.previous_status = 'done' then
    insert into public.xp_events (
      user_id,
      amount,
      reason,
      related_entity_type,
      related_entity_id,
      metadata
    )
    values (
      current_user_id,
      target_task.xp_reward,
      'task_completed',
      'task',
      p_task_id,
      jsonb_build_object('title', target_task.title)
    )
    on conflict (user_id, related_entity_type, related_entity_id, reason)
    where related_entity_type = 'task' and reason = 'task_completed' and related_entity_id is not null
    do update
    set amount = excluded.amount,
        metadata = excluded.metadata;
  end if;

  delete from app_private.task_delete_snapshots
  where task_id = p_task_id
    and user_id = current_user_id;

  perform public.recalculate_user_progress(current_user_id);

  return p_task_id;
end;
$$;

revoke all on function app_private.create_task_with_label(text, text, text, text, text, date, time, time) from public;
revoke all on function app_private.update_task_with_label(uuid, text, text, text, text, text, date, time, time) from public;
revoke all on function app_private.set_task_completion(uuid, boolean) from public;
revoke all on function app_private.delete_task_with_progress(uuid) from public;
revoke all on function app_private.archive_task_with_progress(uuid) from public;
revoke all on function app_private.restore_task_with_progress(uuid) from public;

grant execute on function app_private.create_task_with_label(text, text, text, text, text, date, time, time) to authenticated;
grant execute on function app_private.update_task_with_label(uuid, text, text, text, text, text, date, time, time) to authenticated;
grant execute on function app_private.set_task_completion(uuid, boolean) to authenticated;
grant execute on function app_private.delete_task_with_progress(uuid) to authenticated;
grant execute on function app_private.archive_task_with_progress(uuid) to authenticated;
grant execute on function app_private.restore_task_with_progress(uuid) to authenticated;

create or replace function public.archive_task_with_progress(p_task_id uuid)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.archive_task_with_progress(p_task_id);
$$;

create or replace function public.restore_task_with_progress(p_task_id uuid)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.restore_task_with_progress(p_task_id);
$$;

revoke all on function public.archive_task_with_progress(uuid) from public, anon;
revoke all on function public.restore_task_with_progress(uuid) from public, anon;
grant execute on function public.archive_task_with_progress(uuid) to authenticated;
grant execute on function public.restore_task_with_progress(uuid) to authenticated;

create or replace function public.list_tasks_in_date_range(
  p_from date,
  p_to date,
  p_cursor_due_date date default null,
  p_cursor_id uuid default null,
  p_limit integer default 250
)
returns table (
  id uuid,
  title text,
  description text,
  status text,
  priority text,
  due_date date,
  start_time timestamptz,
  end_time timestamptz,
  completed_at timestamptz,
  created_at timestamptz,
  xp_reward integer,
  category text,
  color text
)
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'list_tasks_in_date_range requires an authenticated user';
  end if;

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Task date range must be between 1 and 63 days';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'Task page limit must be between 1 and 500';
  end if;

  if (p_cursor_due_date is null) <> (p_cursor_id is null) then
    raise exception 'Task cursor fields must be provided together';
  end if;

  return query
  select
    task.id,
    task.title,
    task.description,
    task.status,
    task.priority,
    task.due_date,
    task.start_time,
    task.end_time,
    task.completed_at,
    task.created_at,
    task.xp_reward,
    coalesce(task_label.name, 'İş') as category,
    task_label.color
  from public.tasks task
  left join lateral (
    select label.name, label.color
    from public.task_label_links link
    join public.task_labels label
      on label.id = link.label_id
      and label.user_id = link.user_id
    where link.task_id = task.id
      and link.user_id = task.user_id
    order by link.created_at, link.label_id
    limit 1
  ) task_label on true
  where task.user_id = current_user_id
    and task.status <> 'archived'
    and task.due_date between p_from and p_to
    and (
      p_cursor_due_date is null
      or (task.due_date, task.id) > (p_cursor_due_date, p_cursor_id)
    )
  order by task.due_date, task.id
  limit p_limit;
end;
$$;

revoke all on function public.list_tasks_in_date_range(date, date, date, uuid, integer) from public, anon;
grant execute on function public.list_tasks_in_date_range(date, date, date, uuid, integer) to authenticated;

create or replace function public.get_task_dashboard_analytics(p_today date)
returns table (
  total_xp integer,
  current_streak integer,
  best_streak integer,
  week_days jsonb,
  recent_days jsonb
)
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
  current_week_start date;
  live_current_streak integer := 0;
  streak_cursor date;
begin
  if current_user_id is null then
    raise exception 'get_task_dashboard_analytics requires an authenticated user';
  end if;

  if p_today is null then
    raise exception 'Analytics date is required';
  end if;

  current_week_start := p_today - (extract(isodow from p_today)::integer - 1);

  -- streaks.current_count yalnız mutation anında hesaplanır; mutation olmayan günlerde
  -- bayatlamaması için güncel seri p_today'den geriye canlı sayılır.
  streak_cursor := p_today;
  while exists (
    select 1
    from public.tasks task
    where task.user_id = current_user_id
      and task.status = 'done'
      and task.due_date = streak_cursor
  ) loop
    live_current_streak := live_current_streak + 1;
    streak_cursor := streak_cursor - 1;
  end loop;

  return query
  with week_dates as (
    select generate_series(current_week_start - 7, current_week_start + 6, interval '1 day')::date as day
  ),
  recent_dates as (
    select generate_series(p_today - 9, p_today, interval '1 day')::date as day
  ),
  bounded_tasks as (
    select task.due_date, task.status, task.xp_reward
    from public.tasks task
    where task.user_id = current_user_id
      and task.status <> 'archived'
      and task.due_date between current_week_start - 7 and current_week_start + 6
  ),
  recent_completed as (
    select task.due_date, count(*)::integer as completed_count
    from public.tasks task
    where task.user_id = current_user_id
      and task.status = 'done'
      and task.due_date between p_today - 9 and p_today
    group by task.due_date
  ),
  week_counts as (
    select
      week_dates.day,
      count(bounded_tasks.due_date)::integer as total_count,
      count(bounded_tasks.due_date) filter (where bounded_tasks.status = 'done')::integer as completed_count,
      coalesce(sum(bounded_tasks.xp_reward) filter (where bounded_tasks.status = 'done'), 0)::integer as xp
    from week_dates
    left join bounded_tasks on bounded_tasks.due_date = week_dates.day
    group by week_dates.day
  ),
  week_payload as (
    select jsonb_agg(
      jsonb_build_object(
        'date', week_counts.day,
        'total_count', week_counts.total_count,
        'completed_count', week_counts.completed_count,
        'xp', week_counts.xp
      )
      order by week_counts.day
    ) as value
    from week_counts
  ),
  recent_payload as (
    select jsonb_agg(
      jsonb_build_object(
        'date', recent_dates.day,
        'completed_count', coalesce(recent_completed.completed_count, 0)
      )
      order by recent_dates.day
    ) as value
    from recent_dates
    left join recent_completed on recent_completed.due_date = recent_dates.day
  )
  select
    profile.total_xp,
    live_current_streak,
    greatest(coalesce(task_streak.best_count, 0), live_current_streak),
    week_payload.value,
    recent_payload.value
  from public.profiles profile
  cross join week_payload
  cross join recent_payload
  left join public.streaks task_streak
    on task_streak.user_id = profile.id
    and task_streak.streak_type = 'task'
    and task_streak.habit_id is null
  where profile.id = current_user_id;
end;
$$;

revoke all on function public.get_task_dashboard_analytics(date) from public, anon;
grant execute on function public.get_task_dashboard_analytics(date) to authenticated;
