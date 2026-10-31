create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(12);

-- 60000000-...-0001 yalnız rekor seri kuralları için kullanılır.
do $$
declare
  test_user constant uuid := '60000000-0000-0000-0000-000000000001';
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  delete from auth.users where id = test_user;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'instance_id'
  ) then
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      test_user,
      '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated', 'best-streak@example.invalid', '', now(),
      '{}'::jsonb, '{}'::jsonb, now(), now()
    );
  else
    insert into auth.users (id) values (test_user);
  end if;

  perform set_config('request.jwt.claim.sub', test_user::text, false);
  perform public.bootstrap_user();

  -- Geçmişte tek günlük bir seri, bugün ve yarın için tamamlanacak iki görev.
  insert into public.tasks (id, user_id, title, status, priority, due_date, completed_at, xp_reward)
  values
    ('61000000-0000-0000-0000-000000000001', test_user, 'Past single day', 'done', 'medium', local_today - 10, now(), 10),
    ('61000000-0000-0000-0000-000000000002', test_user, 'Today', 'todo', 'medium', local_today, null, 10),
    ('61000000-0000-0000-0000-000000000003', test_user, 'Tomorrow', 'todo', 'medium', local_today + 1, null, 10);

  perform public.set_task_completion('61000000-0000-0000-0000-000000000002', true);
  perform public.set_task_completion('61000000-0000-0000-0000-000000000003', true);
end;
$$;

select is(
  (select best_count from public.streaks where user_id = '60000000-0000-0000-0000-000000000001' and streak_type = 'task' and habit_id is null),
  1,
  'stored best streak ignores a completed future day'
);
select is(
  (select last_active_date from public.streaks where user_id = '60000000-0000-0000-0000-000000000001' and streak_type = 'task' and habit_id is null),
  (now() at time zone 'Europe/Istanbul')::date,
  'stored last active date never moves into the future'
);
select is(
  (select best_count from public.streaks where user_id = '60000000-0000-0000-0000-000000000001' and streak_type = 'overall' and habit_id is null),
  1,
  'overall streak row follows the same rule'
);
select is(
  (select current_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date)),
  1,
  'analytics current streak counts today only'
);
select is(
  (select best_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date)),
  1,
  'analytics best streak does not exceed the live streak because of a future day'
);
select is(
  (select best_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date + 1)),
  2,
  'analytics best streak counts the day once it is reached'
);
select is(
  (select current_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date + 2)),
  0,
  'analytics current streak ends after a missed day'
);
select is(
  (select best_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date + 2)),
  2,
  'analytics best streak keeps the finished run without waiting for a new mutation'
);

-- Daha uzun bir geçmiş seri mutation olmadan da rekor olarak görünür.
insert into public.tasks (user_id, title, status, priority, due_date, completed_at, xp_reward)
select
  '60000000-0000-0000-0000-000000000001',
  'Past run ' || offset_days,
  'done',
  'low',
  (now() at time zone 'Europe/Istanbul')::date - offset_days,
  now(),
  10
from generate_series(18, 20) as offset_days;

select is(
  (select best_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date)),
  3,
  'analytics best streak finds the longest past run'
);

do $$
begin
  perform public.set_task_completion('61000000-0000-0000-0000-000000000003', false);
end;
$$;

select is(
  (select best_count from public.streaks where user_id = '60000000-0000-0000-0000-000000000001' and streak_type = 'task' and habit_id is null),
  3,
  'stored best streak is recalculated from past runs on the next mutation'
);
select is(
  (select current_count from public.streaks where user_id = '60000000-0000-0000-0000-000000000001' and streak_type = 'task' and habit_id is null),
  1,
  'stored current streak is unchanged by the future-day rule'
);
select is(
  (select best_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date + 2)),
  3,
  'analytics best streak stays bounded by the request day'
);

do $$
begin
  delete from auth.users where id = '60000000-0000-0000-0000-000000000001';
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
