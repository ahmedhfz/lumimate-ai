-- Hardens AI chat access so messages are authorized through the owning thread.
-- user_id remains denormalized for filtering, but thread ownership is the source of truth.

alter table public.ai_threads enable row level security;
alter table public.ai_messages enable row level security;

revoke all on public.ai_threads from anon;
revoke all on public.ai_messages from anon;
revoke all on public.ai_threads from authenticated;
revoke all on public.ai_messages from authenticated;

grant select, insert on public.ai_threads to authenticated;
grant select, insert on public.ai_messages to authenticated;

drop policy if exists "ai_threads_select_own" on public.ai_threads;
drop policy if exists "ai_threads_insert_own" on public.ai_threads;
drop policy if exists "ai_threads_update_own" on public.ai_threads;
drop policy if exists "ai_threads_delete_own" on public.ai_threads;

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

drop policy if exists "ai_messages_select_own" on public.ai_messages;
drop policy if exists "ai_messages_insert_own" on public.ai_messages;
drop policy if exists "ai_messages_select_own_thread" on public.ai_messages;
drop policy if exists "ai_messages_insert_own_thread" on public.ai_messages;

create index if not exists ai_messages_thread_user_idx
on public.ai_messages (thread_id, user_id);

create policy "ai_messages_select_own_thread"
on public.ai_messages
for select
to authenticated
using (
  exists (
    select 1
    from public.ai_threads owned_thread
    where owned_thread.id = ai_messages.thread_id
      and owned_thread.user_id = (select auth.uid())
  )
);

create policy "ai_messages_insert_own_thread"
on public.ai_messages
for insert
to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.ai_threads owned_thread
    where owned_thread.id = ai_messages.thread_id
      and owned_thread.user_id = (select auth.uid())
  )
);
