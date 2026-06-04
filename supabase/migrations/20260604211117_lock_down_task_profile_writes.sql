-- Phase 3.7.1 P0 data integrity lockdown.
-- Task progress mutations must stay behind RPCs so XP/rank/streak recalculation cannot be bypassed.

revoke insert, update, delete on public.tasks from anon;
revoke insert, update, delete on public.tasks from authenticated;

drop policy if exists "tasks_insert_own" on public.tasks;
drop policy if exists "tasks_update_own" on public.tasks;
drop policy if exists "tasks_delete_own" on public.tasks;

grant select on public.tasks to authenticated;

-- Profiles are user-owned, but progress fields are system-owned.
-- Direct client updates stay limited to non-progress profile fields.

revoke insert, update on public.profiles from anon;
revoke insert, update on public.profiles from authenticated;

drop policy if exists "profiles_insert_own" on public.profiles;

grant select on public.profiles to authenticated;
grant update (display_name, avatar_url, timezone, locale, onboarding_completed) on public.profiles to authenticated;

-- Verification notes after applying this migration:
-- - An authenticated Data API update to public.tasks.status must be rejected.
-- - An authenticated Data API update to public.profiles.total_xp or current_rank_id must be rejected.
-- - public.create_task_with_label, public.update_task_with_label,
--   public.set_task_completion and public.delete_task_with_progress must still work for the owner.
-- - public.bootstrap_user must still be able to create/prepare profile rows.
