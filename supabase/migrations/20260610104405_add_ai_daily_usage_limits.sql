-- Public beta AI cost guard.
-- AI usage is enforced server-side through RPCs; frontend role data is never trusted.

alter table public.profiles
add column if not exists role text not null default 'user';

alter table public.profiles
add column if not exists ai_daily_limit integer not null default 5;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
    add constraint profiles_role_check check (role in ('user', 'tester', 'admin'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_ai_daily_limit_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
    add constraint profiles_ai_daily_limit_check check (ai_daily_limit > 0);
  end if;
end;
$$;

create or replace function public.resolve_ai_daily_limit(p_role text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case p_role
    when 'admin' then 100
    when 'tester' then 20
    else 5
  end;
$$;

create or replace function public.set_profile_ai_daily_limit()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.ai_daily_limit := public.resolve_ai_daily_limit(new.role);
  return new;
end;
$$;

revoke all on function public.resolve_ai_daily_limit(text) from public;
revoke all on function public.set_profile_ai_daily_limit() from public;

drop trigger if exists set_profiles_ai_daily_limit on public.profiles;
create trigger set_profiles_ai_daily_limit
before insert or update of role, ai_daily_limit on public.profiles
for each row
execute function public.set_profile_ai_daily_limit();

update public.profiles
set ai_daily_limit = public.resolve_ai_daily_limit(role)
where ai_daily_limit is distinct from public.resolve_ai_daily_limit(role);

create table if not exists public.ai_usage_daily (
  user_id uuid not null references public.profiles(id) on delete cascade,
  usage_date date not null,
  request_count integer not null default 0 check (request_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

create index if not exists ai_usage_daily_usage_date_idx
on public.ai_usage_daily (usage_date desc);

alter table public.ai_usage_daily enable row level security;

revoke all on public.ai_usage_daily from anon;
revoke all on public.ai_usage_daily from authenticated;
grant select on public.ai_usage_daily to authenticated;

drop policy if exists "ai_usage_daily_select_own" on public.ai_usage_daily;
create policy "ai_usage_daily_select_own"
on public.ai_usage_daily
for select
to authenticated
using ((select auth.uid()) = user_id);

create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated;

create or replace function app_private.consume_ai_daily_usage(
  p_usage_date date default (now() at time zone 'Europe/Istanbul')::date
)
returns jsonb
language plpgsql
security definer
set search_path = public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  profile_role text;
  daily_limit integer;
  updated_count integer;
  current_count integer;
begin
  if current_user_id is null then
    raise exception 'consume_ai_daily_usage requires an authenticated user';
  end if;

  select profiles.role, profiles.ai_daily_limit
  into profile_role, daily_limit
  from public.profiles
  where profiles.id = current_user_id;

  if profile_role is null then
    raise exception 'Profile not found';
  end if;

  daily_limit := coalesce(nullif(daily_limit, 0), public.resolve_ai_daily_limit(profile_role));

  insert into public.ai_usage_daily (user_id, usage_date, request_count)
  values (current_user_id, p_usage_date, 0)
  on conflict (user_id, usage_date) do nothing;

  update public.ai_usage_daily
  set
    request_count = request_count + 1,
    updated_at = now()
  where user_id = current_user_id
    and usage_date = p_usage_date
    and request_count < daily_limit
  returning request_count into updated_count;

  if updated_count is null then
    select request_count
    into current_count
    from public.ai_usage_daily
    where user_id = current_user_id
      and usage_date = p_usage_date;

    return jsonb_build_object(
      'allowed', false,
      'role', profile_role,
      'limit', daily_limit,
      'requestCount', coalesce(current_count, 0)
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'role', profile_role,
    'limit', daily_limit,
    'requestCount', updated_count
  );
end;
$$;

create or replace function app_private.refund_ai_daily_usage(
  p_usage_date date default (now() at time zone 'Europe/Istanbul')::date
)
returns void
language plpgsql
security definer
set search_path = public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'refund_ai_daily_usage requires an authenticated user';
  end if;

  update public.ai_usage_daily
  set
    request_count = greatest(request_count - 1, 0),
    updated_at = now()
  where user_id = current_user_id
    and usage_date = p_usage_date
    and request_count > 0;
end;
$$;

revoke all on function app_private.consume_ai_daily_usage(date) from public;
revoke all on function app_private.refund_ai_daily_usage(date) from public;
grant execute on function app_private.consume_ai_daily_usage(date) to authenticated;
grant execute on function app_private.refund_ai_daily_usage(date) to authenticated;

create or replace function public.consume_ai_daily_usage()
returns jsonb
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.consume_ai_daily_usage();
$$;

create or replace function public.refund_ai_daily_usage()
returns void
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.refund_ai_daily_usage();
$$;

revoke all on function public.consume_ai_daily_usage() from public;
revoke all on function public.refund_ai_daily_usage() from public;
grant execute on function public.consume_ai_daily_usage() to authenticated;
grant execute on function public.refund_ai_daily_usage() to authenticated;
