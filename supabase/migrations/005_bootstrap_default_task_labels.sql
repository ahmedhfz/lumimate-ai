-- Adds real task labels for new users without creating demo tasks.

create or replace function public.bootstrap_user()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  rank_one_id uuid;
  bootstrapped_profile public.profiles;
begin
  if current_user_id is null then
    raise exception 'bootstrap_user requires an authenticated user';
  end if;

  select id
  into rank_one_id
  from public.ranks
  where level = 1;

  if rank_one_id is null then
    raise exception 'rank level 1 is missing. Run 003_seed_ranks.sql first.';
  end if;

  insert into public.profiles (
    id,
    display_name,
    avatar_url,
    current_rank_id
  )
  values (
    current_user_id,
    nullif(coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', auth.jwt() -> 'user_metadata' ->> 'name'), ''),
    nullif(coalesce(auth.jwt() -> 'user_metadata' ->> 'avatar_url', auth.jwt() -> 'user_metadata' ->> 'picture'), ''),
    rank_one_id
  )
  on conflict (id) do update
  set
    current_rank_id = coalesce(public.profiles.current_rank_id, excluded.current_rank_id),
    display_name = coalesce(public.profiles.display_name, excluded.display_name),
    avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url)
  returning *
  into bootstrapped_profile;

  insert into public.user_settings (user_id)
  values (current_user_id)
  on conflict (user_id) do nothing;

  insert into public.streaks (user_id, streak_type)
  values
    (current_user_id, 'task'),
    (current_user_id, 'daily_login'),
    (current_user_id, 'overall')
  on conflict do nothing;

  insert into public.task_labels (user_id, name, color)
  values
    (current_user_id, 'İş', 'blue'),
    (current_user_id, 'Kişisel', 'purple'),
    (current_user_id, 'Sağlık', 'green'),
    (current_user_id, 'Öğrenme', 'purple'),
    (current_user_id, 'Ev', 'pink'),
    (current_user_id, 'Sosyal', 'orange')
  on conflict (user_id, lower(name)) do nothing;

  return bootstrapped_profile;
end;
$$;

revoke all on function public.bootstrap_user() from public;
grant execute on function public.bootstrap_user() to authenticated;
