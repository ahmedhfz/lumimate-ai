-- Keep RPC names stable for the app while moving SECURITY DEFINER bodies out of the exposed public schema.
-- Public wrappers are SECURITY INVOKER; private implementations still enforce auth.uid() and ownership checks.

create schema if not exists app_private;

alter function public.bootstrap_user() set schema app_private;
alter function public.create_task_with_label(text, text, text, text, text, date, time, time) set schema app_private;
alter function public.update_task_with_label(uuid, text, text, text, text, text, date, time, time) set schema app_private;
alter function public.set_task_completion(uuid, boolean) set schema app_private;
alter function public.delete_task_with_progress(uuid) set schema app_private;

revoke all on schema app_private from public;
grant usage on schema app_private to authenticated;

revoke all on function app_private.bootstrap_user() from public;
revoke all on function app_private.create_task_with_label(text, text, text, text, text, date, time, time) from public;
revoke all on function app_private.update_task_with_label(uuid, text, text, text, text, text, date, time, time) from public;
revoke all on function app_private.set_task_completion(uuid, boolean) from public;
revoke all on function app_private.delete_task_with_progress(uuid) from public;

grant execute on function app_private.bootstrap_user() to authenticated;
grant execute on function app_private.create_task_with_label(text, text, text, text, text, date, time, time) to authenticated;
grant execute on function app_private.update_task_with_label(uuid, text, text, text, text, text, date, time, time) to authenticated;
grant execute on function app_private.set_task_completion(uuid, boolean) to authenticated;
grant execute on function app_private.delete_task_with_progress(uuid) to authenticated;

create or replace function public.bootstrap_user()
returns public.profiles
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.bootstrap_user();
$$;

create or replace function public.create_task_with_label(
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_due_date date,
  p_start_time time,
  p_end_time time
)
returns uuid
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.create_task_with_label(
    p_title,
    p_description,
    p_category,
    p_color,
    p_priority,
    p_due_date,
    p_start_time,
    p_end_time
  );
$$;

create or replace function public.update_task_with_label(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_due_date date,
  p_start_time time,
  p_end_time time
)
returns void
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.update_task_with_label(
    p_task_id,
    p_title,
    p_description,
    p_category,
    p_color,
    p_priority,
    p_due_date,
    p_start_time,
    p_end_time
  );
$$;

create or replace function public.set_task_completion(
  p_task_id uuid,
  p_completed boolean
)
returns void
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.set_task_completion(p_task_id, p_completed);
$$;

create or replace function public.delete_task_with_progress(p_task_id uuid)
returns void
language sql
security invoker
set search_path = public, app_private
as $$
  select app_private.delete_task_with_progress(p_task_id);
$$;

revoke all on function public.bootstrap_user() from public;
revoke all on function public.create_task_with_label(text, text, text, text, text, date, time, time) from public;
revoke all on function public.update_task_with_label(uuid, text, text, text, text, text, date, time, time) from public;
revoke all on function public.set_task_completion(uuid, boolean) from public;
revoke all on function public.delete_task_with_progress(uuid) from public;

grant execute on function public.bootstrap_user() to authenticated;
grant execute on function public.create_task_with_label(text, text, text, text, text, date, time, time) to authenticated;
grant execute on function public.update_task_with_label(uuid, text, text, text, text, text, date, time, time) to authenticated;
grant execute on function public.set_task_completion(uuid, boolean) to authenticated;
grant execute on function public.delete_task_with_progress(uuid) to authenticated;
