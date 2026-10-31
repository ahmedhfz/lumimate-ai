-- Rekor seri ileri tarihli tamamlanmış görevleri saymaz.
-- set_task_completion ileri tarihli görevin tamamlanmasını engellemez; bugün ve yarın tamamlanınca canlı
-- seri 1 iken rekor 2 görünüyordu. Saklanan best_count/last_active_date bugünle sınırlanır. Analitikte
-- rekor da güncel seri gibi istek gününe (p_today) kadar canlı hesaplanır; böylece ileri tarihli gün
-- geldiğinde rekor, yeni bir mutation beklemeden doğru görünür.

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
      and due_date <= local_today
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
  live_best_streak integer := 0;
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

  -- Rekor de aynı nedenle canlı: p_today'e kadar ardışık tamamlanmış günlerin en uzun dizisi.
  -- Ardışık günlerde (gün - sıra no) sabit kalır; her grup bir seridir.
  select coalesce(max(run_length), 0)::integer
  into live_best_streak
  from (
    select count(*) as run_length
    from (
      select
        done_days.done_day,
        done_days.done_day - (row_number() over (order by done_days.done_day))::integer as run_key
      from (
        select distinct task.due_date as done_day
        from public.tasks task
        where task.user_id = current_user_id
          and task.status = 'done'
          and task.due_date <= p_today
      ) done_days
    ) keyed_days
    group by keyed_days.run_key
  ) runs;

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
    greatest(live_best_streak, live_current_streak),
    week_payload.value,
    recent_payload.value
  from public.profiles profile
  cross join week_payload
  cross join recent_payload
  where profile.id = current_user_id;
end;
$$;

revoke all on function public.get_task_dashboard_analytics(date) from public, anon;
grant execute on function public.get_task_dashboard_analytics(date) to authenticated;

-- Mevcut kullanıcıların saklanan rekor ve son aktif gün değerleri yeni kuralla bir kez hesaplanır.
select public.recalculate_user_progress(profiles.id)
from public.profiles
order by profiles.id;
