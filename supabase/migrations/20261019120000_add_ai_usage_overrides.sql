-- Kullanıcı bazlı AI günlük limit override'ı (allowlist).
-- Satırlar yalnız admin SQL ile yönetilir; bu migration hiçbir kullanıcı satırı içermez.
-- Efektif limit consume_ai_daily_usage içinde çözülür: override varsa o, yoksa rol limiti.

create schema if not exists app_private;

create table if not exists app_private.ai_usage_overrides (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_limit integer not null check (daily_limit between 1 and 1000),
  reason text not null check (length(trim(reason)) > 0),
  created_at timestamptz not null default now()
);

alter table app_private.ai_usage_overrides enable row level security;

revoke all on table app_private.ai_usage_overrides from public, anon, authenticated;

comment on column public.profiles.ai_daily_limit is
  'Rol varsayılan limiti; efektif limit app_private.ai_usage_overrides ile consume_ai_daily_usage içinde çözülür.';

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
  override_limit integer;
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

  select overrides.daily_limit
  into override_limit
  from app_private.ai_usage_overrides as overrides
  where overrides.user_id = current_user_id;

  daily_limit := coalesce(
    override_limit,
    nullif(daily_limit, 0),
    public.resolve_ai_daily_limit(profile_role)
  );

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

revoke all on function app_private.consume_ai_daily_usage(date) from public;
grant execute on function app_private.consume_ai_daily_usage(date) to authenticated;
