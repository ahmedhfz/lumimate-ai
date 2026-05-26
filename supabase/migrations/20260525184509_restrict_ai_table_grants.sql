-- Restricts AI chat table privileges to the operations used by the API route.
-- RLS still decides row access; grants keep authenticated users from having broad table privileges.

revoke all on public.ai_threads from anon;
revoke all on public.ai_messages from anon;
revoke all on public.ai_threads from authenticated;
revoke all on public.ai_messages from authenticated;

grant select, insert on public.ai_threads to authenticated;
grant select, insert on public.ai_messages to authenticated;
