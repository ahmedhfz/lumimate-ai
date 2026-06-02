-- Adds minimal AI observability logs for Phase 3.6.
-- Log rows are user-owned and intentionally avoid raw prompts, raw context, and raw message content.

create table if not exists public.ai_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread_id uuid references public.ai_threads(id) on delete set null,
  message_id uuid references public.ai_messages(id) on delete set null,
  route text not null default '/api/ai/chat' check (char_length(btrim(route)) between 1 and 120),
  route_type text not null check (
    route_type in (
      'normal_chat',
      'memory_remember',
      'memory_forget',
      'memory_ambiguous',
      'memory_rejected',
      'provider_error',
      'validation_error',
      'auth_error'
    )
  ),
  model text check (model is null or char_length(btrim(model)) between 1 and 120),
  prompt_version text check (prompt_version is null or char_length(btrim(prompt_version)) between 1 and 120),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  total_tokens integer check (total_tokens is null or total_tokens >= 0),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  success boolean not null default false,
  error_type text check (error_type is null or char_length(btrim(error_type)) between 1 and 80),
  error_message text check (error_message is null or char_length(error_message) <= 300),
  memory_count integer not null default 0 check (memory_count >= 0),
  context_unavailable_count integer not null default 0 check (context_unavailable_count >= 0),
  has_enough_signal boolean,
  created_at timestamptz not null default now()
);

create index if not exists ai_logs_user_created_at_idx
  on public.ai_logs (user_id, created_at desc);

create index if not exists ai_logs_route_type_created_at_idx
  on public.ai_logs (route_type, created_at desc);

create index if not exists ai_logs_success_created_at_idx
  on public.ai_logs (success, created_at desc);

alter table public.ai_logs enable row level security;

-- Public schema Data API needs grants; RLS below still owns row-level access.
revoke all on public.ai_logs from anon;
revoke all on public.ai_logs from authenticated;

grant select, insert on public.ai_logs to authenticated;

drop policy if exists "ai_logs_select_own" on public.ai_logs;
drop policy if exists "ai_logs_insert_own" on public.ai_logs;

create policy "ai_logs_select_own"
on public.ai_logs
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "ai_logs_insert_own"
on public.ai_logs
for insert
to authenticated
with check (
  (select auth.uid()) = user_id
  and (
    thread_id is null
    or exists (
      select 1
      from public.ai_threads owned_thread
      where owned_thread.id = thread_id
        and owned_thread.user_id = (select auth.uid())
    )
  )
  and (
    message_id is null
    or exists (
      select 1
      from public.ai_messages owned_message
      where owned_message.id = message_id
        and owned_message.user_id = (select auth.uid())
    )
  )
);
