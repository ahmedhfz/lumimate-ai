-- Adds versioned onboarding preferences and the canonical complete_onboarding RPC.
-- User-owned tables stay RLS protected; onboarding writes go through the RPC.

create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated;

create table if not exists public.user_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  ai_tone text not null check (ai_tone in ('friend', 'life_coach', 'calm_supporter', 'direct_assistant')),
  support_style text not null check (support_style in ('shrink_scope', 'pick_priority', 'starter_step', 'simplify_plan')),
  planning_style text not null check (planning_style in ('next_step', 'top_three', 'time_blocks', 'flexible_list')),
  motivation_driver text not null check (motivation_driver in ('clarity', 'small_progress', 'gentle_reminder', 'accountability')),
  proactivity_level text not null check (proactivity_level in ('on_demand', 'balanced', 'active')),
  main_struggle text not null check (main_struggle in ('unclear_priority', 'starting', 'too_many_tasks', 'low_energy')),
  onboarding_schema_version integer not null check (onboarding_schema_version = 1),
  onboarding_completed_at timestamptz not null default now(),
  source_platform text not null check (source_platform in ('web', 'mobile')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.onboarding_responses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  draft_id uuid not null,
  schema_version integer not null check (schema_version = 1),
  answers jsonb not null,
  preview jsonb not null,
  source_platform text not null check (source_platform in ('web', 'mobile')),
  draft_created_at timestamptz,
  draft_expires_at timestamptz,
  completed_at timestamptz not null default now(),
  unique (user_id, draft_id),
  check (jsonb_typeof(answers) = 'object'),
  check (jsonb_typeof(preview) = 'object'),
  check (octet_length(answers::text) <= 2048),
  check (octet_length(preview::text) <= 2048)
);

create table if not exists public.product_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null check (char_length(btrim(event_type)) between 1 and 80),
  source_platform text not null check (source_platform in ('web', 'mobile')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(metadata) = 'object'),
  check (octet_length(metadata::text) <= 2048),
  check (
    not (
      metadata ?| array[
        'answer',
        'answers',
        'preview',
        'raw',
        'raw_answer',
        'raw_answers',
        'raw_message',
        'raw_prompt',
        'prompt',
        'prompt_text',
        'email',
        'user_email',
        'phone',
        'phone_number',
        'full_name',
        'fullname'
      ]
    )
  )
);

drop trigger if exists set_user_preferences_updated_at on public.user_preferences;
create trigger set_user_preferences_updated_at
before update on public.user_preferences
for each row execute function public.set_updated_at();

create index if not exists onboarding_responses_user_completed_idx
  on public.onboarding_responses (user_id, completed_at desc);

create index if not exists product_events_user_created_idx
  on public.product_events (user_id, created_at desc);

create index if not exists product_events_type_created_idx
  on public.product_events (event_type, created_at desc);

alter table public.user_preferences enable row level security;
alter table public.onboarding_responses enable row level security;
alter table public.product_events enable row level security;

revoke all on public.user_preferences from anon;
revoke all on public.user_preferences from authenticated;
revoke all on public.onboarding_responses from anon;
revoke all on public.onboarding_responses from authenticated;
revoke all on public.product_events from anon;
revoke all on public.product_events from authenticated;

grant select on public.user_preferences to authenticated;
grant select on public.onboarding_responses to authenticated;
grant select on public.product_events to authenticated;

drop policy if exists "user_preferences_select_own" on public.user_preferences;
drop policy if exists "onboarding_responses_select_own" on public.onboarding_responses;
drop policy if exists "product_events_select_own" on public.product_events;

create policy "user_preferences_select_own"
on public.user_preferences
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "onboarding_responses_select_own"
on public.onboarding_responses
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "product_events_select_own"
on public.product_events
for select
to authenticated
using ((select auth.uid()) = user_id);

create or replace function app_private.is_valid_onboarding_answers(p_answers jsonb)
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select case
    when jsonb_typeof(p_answers) <> 'object' then false
    else coalesce(
      octet_length(p_answers::text) <= 2048
      and (
        select count(*)
        from jsonb_object_keys(p_answers)
      ) = 6
      and p_answers ? 'aiTone'
      and p_answers ? 'supportStyle'
      and p_answers ? 'planningStyle'
      and p_answers ? 'motivationDriver'
      and p_answers ? 'proactivityLevel'
      and p_answers ? 'mainStruggle'
      and p_answers ->> 'aiTone' in ('friend', 'life_coach', 'calm_supporter', 'direct_assistant')
      and p_answers ->> 'supportStyle' in ('shrink_scope', 'pick_priority', 'starter_step', 'simplify_plan')
      and p_answers ->> 'planningStyle' in ('next_step', 'top_three', 'time_blocks', 'flexible_list')
      and p_answers ->> 'motivationDriver' in ('clarity', 'small_progress', 'gentle_reminder', 'accountability')
      and p_answers ->> 'proactivityLevel' in ('on_demand', 'balanced', 'active')
      and p_answers ->> 'mainStruggle' in ('unclear_priority', 'starting', 'too_many_tasks', 'low_energy'),
      false
    )
  end;
$$;

create or replace function app_private.is_valid_onboarding_preview(p_preview jsonb)
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select case
    when jsonb_typeof(p_preview) <> 'object' then false
    when jsonb_typeof(p_preview -> 'bullets') <> 'array' then false
    else coalesce(
      octet_length(p_preview::text) <= 2048
      and (
        select count(*)
        from jsonb_object_keys(p_preview)
      ) = 3
      and jsonb_typeof(p_preview -> 'title') = 'string'
      and char_length(btrim(p_preview ->> 'title')) between 1 and 120
      and jsonb_array_length(p_preview -> 'bullets') between 1 and 5
      and not exists (
        select 1
        from jsonb_array_elements(p_preview -> 'bullets') bullet(value)
        where jsonb_typeof(bullet.value) <> 'string'
          or char_length(btrim(bullet.value #>> '{}')) not between 1 and 220
      )
      and jsonb_typeof(p_preview -> 'firstTaskSuggestion') = 'string'
      and char_length(btrim(p_preview ->> 'firstTaskSuggestion')) between 1 and 160,
      false
    )
  end;
$$;

create or replace function app_private.track_product_event(
  p_event_type text,
  p_metadata jsonb default '{}'::jsonb,
  p_source_platform text default 'web'
)
returns uuid
language plpgsql
security definer
set search_path = public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  inserted_event_id uuid;
begin
  if current_user_id is null then
    raise exception 'track_product_event requires an authenticated user';
  end if;

  if p_source_platform not in ('web', 'mobile') then
    raise exception 'invalid source platform';
  end if;

  if p_event_type not in (
    'onboarding_completed',
    'onboarding_draft_submitted',
    'first_task_cta_shown',
    'first_task_cta_clicked',
    'first_task_cta_dismissed',
    'user_preferences_updated'
  ) then
    raise exception 'invalid product event type';
  end if;

  if jsonb_typeof(p_metadata) <> 'object' or octet_length(p_metadata::text) > 2048 then
    raise exception 'invalid product event metadata';
  end if;

  if exists (
    select 1
    from jsonb_each_text(p_metadata) metadata_entry(key, value)
    where lower(metadata_entry.key) like any (array[
      '%answer%',
      '%preview%',
      '%raw%',
      '%prompt%',
      '%email%',
      '%phone%',
      '%full_name%',
      '%fullname%'
    ])
      or metadata_entry.value ~* '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+'
      or metadata_entry.value ~* '(^|[^0-9])\+?[0-9][0-9[:space:]().-]{7,}[0-9]([^0-9]|$)'
  ) then
    raise exception 'unsafe product event metadata';
  end if;

  insert into public.product_events (
    user_id,
    event_type,
    source_platform,
    metadata
  )
  values (
    current_user_id,
    p_event_type,
    p_source_platform,
    p_metadata
  )
  returning id into inserted_event_id;

  return inserted_event_id;
end;
$$;

create or replace function app_private.update_user_preferences(
  p_ai_tone text,
  p_support_style text,
  p_planning_style text,
  p_motivation_driver text,
  p_proactivity_level text,
  p_main_struggle text,
  p_source_platform text default 'web'
)
returns jsonb
language plpgsql
security definer
set search_path = public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'update_user_preferences requires an authenticated user';
  end if;

  if p_source_platform not in ('web', 'mobile') then
    raise exception 'invalid source platform';
  end if;

  if not app_private.is_valid_onboarding_answers(jsonb_build_object(
    'aiTone', p_ai_tone,
    'supportStyle', p_support_style,
    'planningStyle', p_planning_style,
    'motivationDriver', p_motivation_driver,
    'proactivityLevel', p_proactivity_level,
    'mainStruggle', p_main_struggle
  )) then
    raise exception 'invalid user preferences';
  end if;

  perform public.bootstrap_user();

  insert into public.user_preferences (
    user_id,
    ai_tone,
    support_style,
    planning_style,
    motivation_driver,
    proactivity_level,
    main_struggle,
    onboarding_schema_version,
    onboarding_completed_at,
    source_platform
  )
  values (
    current_user_id,
    p_ai_tone,
    p_support_style,
    p_planning_style,
    p_motivation_driver,
    p_proactivity_level,
    p_main_struggle,
    1,
    now(),
    p_source_platform
  )
  on conflict (user_id) do update
  set
    ai_tone = excluded.ai_tone,
    support_style = excluded.support_style,
    planning_style = excluded.planning_style,
    motivation_driver = excluded.motivation_driver,
    proactivity_level = excluded.proactivity_level,
    main_struggle = excluded.main_struggle,
    onboarding_schema_version = excluded.onboarding_schema_version,
    source_platform = excluded.source_platform;

  perform app_private.track_product_event(
    'user_preferences_updated',
    jsonb_build_object(
      'schemaVersion', 1,
      'sourcePlatform', p_source_platform
    ),
    p_source_platform
  );

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function app_private.complete_onboarding(
  p_draft_id uuid,
  p_schema_version integer,
  p_answers jsonb,
  p_preview jsonb,
  p_source_platform text,
  p_draft_created_at timestamptz default null,
  p_draft_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  existing_response public.onboarding_responses;
  inserted_response_id uuid;
begin
  if current_user_id is null then
    raise exception 'complete_onboarding requires an authenticated user';
  end if;

  if p_draft_id is null then
    raise exception 'draft_id is required';
  end if;

  -- Handoff dashboard layout'tan once calisabilir; profile row burada garanti edilir.
  perform public.bootstrap_user();

  perform pg_advisory_xact_lock(
    hashtext('complete_onboarding'),
    hashtext(current_user_id::text)
  );

  select *
  into existing_response
  from public.onboarding_responses
  where user_id = current_user_id
    and draft_id = p_draft_id;

  if existing_response.id is not null then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'responseId', existing_response.id
    );
  end if;

  if p_schema_version <> 1 then
    raise exception 'unsupported onboarding schema version';
  end if;

  if p_source_platform not in ('web', 'mobile') then
    raise exception 'invalid source platform';
  end if;

  if p_draft_expires_at is null then
    raise exception 'draft expiration is required';
  end if;

  if p_draft_expires_at <= now() then
    raise exception 'onboarding draft expired';
  end if;

  if p_draft_created_at is not null and p_draft_created_at > now() + interval '5 minutes' then
    raise exception 'invalid draft creation time';
  end if;

  if p_draft_created_at is not null and p_draft_expires_at > p_draft_created_at + interval '7 days 5 minutes' then
    raise exception 'invalid draft expiration window';
  end if;

  if not app_private.is_valid_onboarding_answers(p_answers) then
    raise exception 'invalid onboarding answers';
  end if;

  if not app_private.is_valid_onboarding_preview(p_preview) then
    raise exception 'invalid onboarding preview';
  end if;

  insert into public.user_preferences (
    user_id,
    ai_tone,
    support_style,
    planning_style,
    motivation_driver,
    proactivity_level,
    main_struggle,
    onboarding_schema_version,
    onboarding_completed_at,
    source_platform
  )
  values (
    current_user_id,
    p_answers ->> 'aiTone',
    p_answers ->> 'supportStyle',
    p_answers ->> 'planningStyle',
    p_answers ->> 'motivationDriver',
    p_answers ->> 'proactivityLevel',
    p_answers ->> 'mainStruggle',
    p_schema_version,
    now(),
    p_source_platform
  )
  on conflict (user_id) do update
  set
    ai_tone = excluded.ai_tone,
    support_style = excluded.support_style,
    planning_style = excluded.planning_style,
    motivation_driver = excluded.motivation_driver,
    proactivity_level = excluded.proactivity_level,
    main_struggle = excluded.main_struggle,
    onboarding_schema_version = excluded.onboarding_schema_version,
    onboarding_completed_at = excluded.onboarding_completed_at,
    source_platform = excluded.source_platform;

  insert into public.onboarding_responses (
    user_id,
    draft_id,
    schema_version,
    answers,
    preview,
    source_platform,
    draft_created_at,
    draft_expires_at
  )
  values (
    current_user_id,
    p_draft_id,
    p_schema_version,
    p_answers,
    p_preview,
    p_source_platform,
    p_draft_created_at,
    p_draft_expires_at
  )
  returning id into inserted_response_id;

  update public.profiles
  set onboarding_completed = true
  where id = current_user_id;

  perform app_private.track_product_event(
    'onboarding_completed',
    jsonb_build_object(
      'schemaVersion', p_schema_version,
      'sourcePlatform', p_source_platform
    ),
    p_source_platform
  );

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'responseId', inserted_response_id
  );
end;
$$;

create or replace function public.complete_onboarding(
  p_draft_id uuid,
  p_schema_version integer,
  p_answers jsonb,
  p_preview jsonb,
  p_source_platform text,
  p_draft_created_at timestamptz default null,
  p_draft_expires_at timestamptz default null
)
returns jsonb
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.complete_onboarding(
    p_draft_id,
    p_schema_version,
    p_answers,
    p_preview,
    p_source_platform,
    p_draft_created_at,
    p_draft_expires_at
  );
$$;

create or replace function public.update_user_preferences(
  p_ai_tone text,
  p_support_style text,
  p_planning_style text,
  p_motivation_driver text,
  p_proactivity_level text,
  p_main_struggle text,
  p_source_platform text default 'web'
)
returns jsonb
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.update_user_preferences(
    p_ai_tone,
    p_support_style,
    p_planning_style,
    p_motivation_driver,
    p_proactivity_level,
    p_main_struggle,
    p_source_platform
  );
$$;

create or replace function public.track_product_event(
  p_event_type text,
  p_metadata jsonb default '{}'::jsonb,
  p_source_platform text default 'web'
)
returns uuid
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.track_product_event(
    p_event_type,
    p_metadata,
    p_source_platform
  );
$$;

revoke all on function app_private.is_valid_onboarding_answers(jsonb) from public;
revoke all on function app_private.is_valid_onboarding_preview(jsonb) from public;
revoke all on function app_private.track_product_event(text, jsonb, text) from public;
revoke all on function app_private.update_user_preferences(text, text, text, text, text, text, text) from public;
revoke all on function app_private.complete_onboarding(uuid, integer, jsonb, jsonb, text, timestamptz, timestamptz) from public;
revoke all on function public.track_product_event(text, jsonb, text) from public;
revoke all on function public.track_product_event(text, jsonb, text) from anon;
revoke all on function public.update_user_preferences(text, text, text, text, text, text, text) from public;
revoke all on function public.update_user_preferences(text, text, text, text, text, text, text) from anon;
revoke all on function public.complete_onboarding(uuid, integer, jsonb, jsonb, text, timestamptz, timestamptz) from public;
revoke all on function public.complete_onboarding(uuid, integer, jsonb, jsonb, text, timestamptz, timestamptz) from anon;

grant execute on function app_private.track_product_event(text, jsonb, text) to authenticated;
grant execute on function app_private.update_user_preferences(text, text, text, text, text, text, text) to authenticated;
grant execute on function app_private.complete_onboarding(uuid, integer, jsonb, jsonb, text, timestamptz, timestamptz) to authenticated;
grant execute on function public.track_product_event(text, jsonb, text) to authenticated;
grant execute on function public.update_user_preferences(text, text, text, text, text, text, text) to authenticated;
grant execute on function public.complete_onboarding(uuid, integer, jsonb, jsonb, text, timestamptz, timestamptz) to authenticated;
