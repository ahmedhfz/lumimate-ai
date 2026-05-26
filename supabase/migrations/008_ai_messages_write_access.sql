-- Allows authenticated users to persist their own AI chat messages.
-- The API route still validates the session before writing; RLS keeps rows user-scoped.

drop policy if exists "ai_messages_insert_own" on public.ai_messages;

create policy "ai_messages_insert_own"
on public.ai_messages
for insert
to authenticated
with check ((select auth.uid()) = user_id);

grant select, insert on public.ai_messages to authenticated;
