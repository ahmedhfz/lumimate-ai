-- Backend security hardening for public beta.
-- Refund is intentionally no longer callable by authenticated users.
-- Active explicit memory rows are capped per user, excluding soft-deleted rows.

revoke all on function public.refund_ai_daily_usage() from public;
revoke all on function public.refund_ai_daily_usage() from anon;
revoke all on function public.refund_ai_daily_usage() from authenticated;

revoke all on function app_private.refund_ai_daily_usage(date) from public;
revoke all on function app_private.refund_ai_daily_usage(date) from anon;
revoke all on function app_private.refund_ai_daily_usage(date) from authenticated;

alter table public.ai_messages
drop constraint if exists ai_messages_role_check;

alter table public.ai_messages
add constraint ai_messages_role_check
check (role in ('user', 'assistant')) not valid;

create or replace function public.enforce_user_memories_active_limit()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  active_memory_count integer;
begin
  if new.deleted_at is not null then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtext('user_memories_active_limit'),
    hashtext(new.user_id::text)
  );

  select count(*)
  into active_memory_count
  from public.user_memories
  where user_id = new.user_id
    and deleted_at is null
    and id <> new.id;

  if active_memory_count >= 50 then
    raise exception 'active user memory limit exceeded'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_user_memories_active_limit() from public;

drop trigger if exists enforce_user_memories_active_limit on public.user_memories;
create trigger enforce_user_memories_active_limit
before insert or update of user_id, deleted_at on public.user_memories
for each row
execute function public.enforce_user_memories_active_limit();
