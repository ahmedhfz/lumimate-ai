-- Keeps task writes, labels, XP, rank and streak progress consistent.
-- Client calls these RPCs instead of composing multi-step writes in the browser.

create unique index if not exists xp_events_task_completed_unique_idx
  on public.xp_events (user_id, related_entity_type, related_entity_id, reason)
  where related_entity_type = 'task' and reason = 'task_completed' and related_entity_id is not null;

create or replace function public.recalculate_user_progress(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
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
begin
  if target_user_id is null then
    raise exception 'target_user_id is required';
  end if;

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
    if previous_date is not null and completed_day = previous_date + 1 then
      running_streak := running_streak + 1;
    else
      running_streak := 1;
    end if;

    best_streak := greatest(best_streak, running_streak);
    previous_date := completed_day;
  end loop;

  insert into public.streaks (user_id, streak_type)
  select target_user_id, 'task'
  where not exists (
    select 1 from public.streaks where user_id = target_user_id and streak_type = 'task' and habit_id is null
  );

  insert into public.streaks (user_id, streak_type)
  select target_user_id, 'overall'
  where not exists (
    select 1 from public.streaks where user_id = target_user_id and streak_type = 'overall' and habit_id is null
  );

  update public.streaks
  set
    current_count = current_streak,
    best_count = greatest(best_count, best_streak),
    last_active_date = case when current_streak > 0 then local_today else last_active_date end
  where user_id = target_user_id
    and streak_type in ('task', 'overall')
    and habit_id is null;
end;
$$;

create or replace function public.create_task_with_label(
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
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  new_task_id uuid;
  task_label_id uuid;
  clean_category text := coalesce(nullif(trim(p_category), ''), 'İş');
  clean_color text := coalesce(nullif(trim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(trim(p_priority), ''), 'medium');
begin
  if current_user_id is null then
    raise exception 'create_task_with_label requires an authenticated user';
  end if;

  if nullif(trim(p_title), '') is null then
    raise exception 'Task title is required';
  end if;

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

create or replace function public.update_task_with_label(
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
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  task_label_id uuid;
  clean_category text := coalesce(nullif(trim(p_category), ''), 'İş');
  clean_color text := coalesce(nullif(trim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(trim(p_priority), ''), 'medium');
begin
  if current_user_id is null then
    raise exception 'update_task_with_label requires an authenticated user';
  end if;

  if nullif(trim(p_title), '') is null then
    raise exception 'Task title is required';
  end if;

  if not exists (select 1 from public.tasks where id = p_task_id and user_id = current_user_id) then
    raise exception 'Task not found';
  end if;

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

create or replace function public.set_task_completion(
  p_task_id uuid,
  p_completed boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  target_task public.tasks%rowtype;
begin
  if current_user_id is null then
    raise exception 'set_task_completion requires an authenticated user';
  end if;

  select *
  into target_task
  from public.tasks
  where id = p_task_id
    and user_id = current_user_id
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

create or replace function public.delete_task_with_progress(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  target_task public.tasks%rowtype;
begin
  if current_user_id is null then
    raise exception 'delete_task_with_progress requires an authenticated user';
  end if;

  select *
  into target_task
  from public.tasks
  where id = p_task_id
    and user_id = current_user_id
  for update;

  if not found then
    raise exception 'Task not found';
  end if;

  delete from public.xp_events
  where user_id = current_user_id
    and related_entity_type = 'task'
    and related_entity_id = p_task_id
    and reason = 'task_completed';

  delete from public.tasks
  where id = p_task_id
    and user_id = current_user_id;

  perform public.recalculate_user_progress(current_user_id);
end;
$$;

revoke all on function public.recalculate_user_progress(uuid) from public;
revoke all on function public.create_task_with_label(text, text, text, text, text, date, time, time) from public;
revoke all on function public.update_task_with_label(uuid, text, text, text, text, text, date, time, time) from public;
revoke all on function public.set_task_completion(uuid, boolean) from public;
revoke all on function public.delete_task_with_progress(uuid) from public;

grant execute on function public.create_task_with_label(text, text, text, text, text, date, time, time) to authenticated;
grant execute on function public.update_task_with_label(uuid, text, text, text, text, text, date, time, time) to authenticated;
grant execute on function public.set_task_completion(uuid, boolean) to authenticated;
grant execute on function public.delete_task_with_progress(uuid) to authenticated;
