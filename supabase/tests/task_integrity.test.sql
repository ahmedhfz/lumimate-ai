create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(38);

do $$
declare
  test_user constant uuid := '10000000-0000-0000-0000-000000000001';
  canonical_label_id uuid;
begin
  delete from auth.users where id = test_user;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'instance_id'
  ) then
    execute $insert$
      insert into auth.users (
        id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      ) values (
        '10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'task-integrity@example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      )
    $insert$;
  else
    insert into auth.users (id) values (test_user);
  end if;

  perform set_config('request.jwt.claim.sub', test_user::text, false);
  perform public.bootstrap_user();

  insert into public.task_labels (user_id, name, color)
  values (test_user, 'İş', 'blue')
  on conflict (user_id, lower(name)) do nothing;

  select id into canonical_label_id
  from public.task_labels
  where user_id = test_user and name = 'İş';

  insert into public.tasks (id, user_id, title, status, priority, due_date, xp_reward)
  values
    ('20000000-0000-0000-0000-000000000001', test_user, 'Concurrent complete', 'todo', 'medium', (now() at time zone 'Europe/Istanbul')::date, 10),
    ('20000000-0000-0000-0000-000000000002', test_user, 'Complete and archive', 'todo', 'high', (now() at time zone 'Europe/Istanbul')::date, 20),
    ('20000000-0000-0000-0000-000000000003', test_user, 'Rollback completion', 'todo', 'urgent', (now() at time zone 'Europe/Istanbul')::date, 30),
    ('20000000-0000-0000-0000-000000000004', test_user, 'Label merge', 'todo', 'medium', (now() at time zone 'Europe/Istanbul')::date + 30, 10);

  insert into public.task_label_links (user_id, task_id, label_id)
  select test_user, task_id, canonical_label_id
  from unnest(array[
    '20000000-0000-0000-0000-000000000001'::uuid,
    '20000000-0000-0000-0000-000000000002'::uuid,
    '20000000-0000-0000-0000-000000000003'::uuid,
    '20000000-0000-0000-0000-000000000004'::uuid
  ]) as task_id;

  perform dblink_connect('progress_a', format('hostaddr=%s port=%s dbname=%s user=postgres password=postgres', inet_server_addr(), current_setting('port'), current_database()));
  perform dblink_connect('progress_b', format('hostaddr=%s port=%s dbname=%s user=postgres password=postgres', inet_server_addr(), current_setting('port'), current_database()));
  perform value from dblink(
    'progress_a',
    format('select set_config(%L, %L, false)', 'request.jwt.claim.sub', test_user::text)
  ) as configured(value text);
  perform value from dblink(
    'progress_b',
    format('select set_config(%L, %L, false)', 'request.jwt.claim.sub', test_user::text)
  ) as configured(value text);
end;
$$;

select is(
  (select count(*)::bigint from public.profiles where id = '10000000-0000-0000-0000-000000000001'),
  1::bigint,
  'test user profile is bootstrapped'
);
select is(
  (select count(*)::bigint from public.task_labels where user_id = '10000000-0000-0000-0000-000000000001' and name = 'İş'),
  1::bigint,
  'canonical İş label exists'
);
select ok(
  has_function_privilege('authenticated', 'public.list_tasks_in_date_range(date,date,date,uuid,integer)', 'execute'),
  'authenticated can execute bounded list RPC'
);
select ok(
  not has_function_privilege('authenticated', 'public.recalculate_user_progress(uuid)', 'execute'),
  'authenticated cannot recalculate arbitrary user progress'
);
select ok(
  not has_table_privilege('authenticated', 'app_private.task_delete_snapshots', 'select'),
  'delete snapshots are private'
);

do $$
begin
  perform dblink_exec('progress_a', 'begin');
  perform result from dblink(
    'progress_a',
    $query$select public.set_task_completion('20000000-0000-0000-0000-000000000001', true)::text$query$
  ) as completed(result text);
  perform dblink_exec('progress_b', 'begin');
  perform dblink_send_query(
    'progress_b',
    $query$select public.set_task_completion('20000000-0000-0000-0000-000000000001', true)::text$query$
  );
  perform pg_sleep(0.05);
end;
$$;

select is(dblink_is_busy('progress_b'), 1, 'same-user completion waits on the shared progress lock');

do $$
begin
  perform dblink_exec('progress_a', 'commit');
  perform result from dblink_get_result('progress_b', false) as completed(result text);
  perform result from dblink_get_result('progress_b', false) as completed(result text);
  perform dblink_exec('progress_b', 'commit');
end;
$$;

select is((select status from public.tasks where id = '20000000-0000-0000-0000-000000000001'), 'done', 'concurrent completion ends done');
select is((select count(*)::bigint from public.xp_events where related_entity_id = '20000000-0000-0000-0000-000000000001'), 1::bigint, 'concurrent completion creates one XP event');
select is((select total_xp from public.profiles where id = '10000000-0000-0000-0000-000000000001'), 10, 'profile XP is exact after concurrent completion');
select is((select current_count from public.streaks where user_id = '10000000-0000-0000-0000-000000000001' and streak_type = 'task'), 1, 'streak is exact after completion');

do $$
begin
  perform dblink_exec('progress_a', 'begin');
  perform result from dblink(
    'progress_a',
    $query$select public.set_task_completion('20000000-0000-0000-0000-000000000002', true)::text$query$
  ) as completed(result text);
  perform dblink_exec('progress_b', 'begin');
  perform dblink_send_query(
    'progress_b',
    $query$select public.archive_task_with_progress('20000000-0000-0000-0000-000000000002')::text$query$
  );
  perform pg_sleep(0.05);
end;
$$;

select is(dblink_is_busy('progress_b'), 1, 'completion and archive serialize across independent sessions');

do $$
begin
  perform dblink_exec('progress_a', 'commit');
  perform result from dblink_get_result('progress_b', false) as archived(result text);
  perform result from dblink_get_result('progress_b', false) as archived(result text);
  perform dblink_exec('progress_b', 'commit');
end;
$$;

select is((select status from public.tasks where id = '20000000-0000-0000-0000-000000000002'), 'archived', 'completion/archive race ends archived');
select is((select count(*)::bigint from public.xp_events where related_entity_id = '20000000-0000-0000-0000-000000000002'), 0::bigint, 'archived task contributes no XP event');
select is((select total_xp from public.profiles where id = '10000000-0000-0000-0000-000000000001'), 10, 'profile XP remains exact after completion/archive race');

do $$
begin
  perform dblink_exec('progress_a', 'begin');
  perform result from dblink(
    'progress_a',
    $query$select public.set_task_completion('20000000-0000-0000-0000-000000000003', true)::text$query$
  ) as completed(result text);
  perform dblink_exec('progress_a', 'rollback');
end;
$$;

select is((select status from public.tasks where id = '20000000-0000-0000-0000-000000000003'), 'todo', 'rolled-back completion preserves task status');
select is((select count(*)::bigint from public.xp_events where related_entity_id = '20000000-0000-0000-0000-000000000003'), 0::bigint, 'rolled-back completion preserves XP source of truth');

create temporary table restore_before as
select completed_at
from public.tasks
where id = '20000000-0000-0000-0000-000000000001';

select is(
  public.archive_task_with_progress('20000000-0000-0000-0000-000000000001'),
  '20000000-0000-0000-0000-000000000001'::uuid,
  'archive returns the original task ID'
);
select is((select status from public.tasks where id = '20000000-0000-0000-0000-000000000001'), 'archived', 'archive preserves row under archived status');
select is(
  public.restore_task_with_progress('20000000-0000-0000-0000-000000000001'),
  '20000000-0000-0000-0000-000000000001'::uuid,
  'restore returns the same task ID'
);
select is((select status from public.tasks where id = '20000000-0000-0000-0000-000000000001'), 'done', 'restore preserves prior status');
select is((select completed_at from public.tasks where id = '20000000-0000-0000-0000-000000000001'), (select completed_at from restore_before), 'restore preserves completion timestamp');
select is((select count(*)::bigint from public.task_label_links where task_id = '20000000-0000-0000-0000-000000000001'), 1::bigint, 'restore preserves label links');
select is((select count(*)::bigint from public.xp_events where related_entity_id = '20000000-0000-0000-0000-000000000001'), 1::bigint, 'restore restores one XP event');

do $$
declare
  test_user constant uuid := '10000000-0000-0000-0000-000000000001';
  canonical_label_id uuid;
begin
  select id into canonical_label_id
  from public.task_labels
  where user_id = test_user and name = 'İş';

  insert into public.tasks (user_id, title, status, priority, due_date, xp_reward)
  select test_user, 'Bulk task ' || series, 'todo', 'low', (now() at time zone 'Europe/Istanbul')::date + 20, 10
  from generate_series(1, 1205) as series;

  insert into public.task_label_links (user_id, task_id, label_id)
  select test_user, id, canonical_label_id
  from public.tasks
  where user_id = test_user and title like 'Bulk task %';
end;
$$;

create temporary table paged_tasks (page integer not null, id uuid primary key, due_date date not null);

do $$
declare
  cursor_due date;
  cursor_id uuid;
  bulk_date date := (now() at time zone 'Europe/Istanbul')::date + 20;
begin
  insert into paged_tasks
  select 1, id, due_date
  from public.list_tasks_in_date_range(bulk_date, bulk_date, null, null, 500);

  select due_date, id into cursor_due, cursor_id
  from paged_tasks where page = 1
  order by due_date desc, id desc limit 1;

  insert into paged_tasks
  select 2, id, due_date
  from public.list_tasks_in_date_range(bulk_date, bulk_date, cursor_due, cursor_id, 500);

  select due_date, id into cursor_due, cursor_id
  from paged_tasks where page = 2
  order by due_date desc, id desc limit 1;

  insert into paged_tasks
  select 3, id, due_date
  from public.list_tasks_in_date_range(bulk_date, bulk_date, cursor_due, cursor_id, 500);
end;
$$;

select is((select count(*)::bigint from paged_tasks), 1205::bigint, 'cursor pagination returns all 1205 tasks');
select is((select count(distinct id)::bigint from paged_tasks), 1205::bigint, 'cursor pagination has no duplicates');
select is(
  (select string_agg(page || ':' || task_count, ',' order by page) from (select page, count(*) as task_count from paged_tasks group by page) counts),
  '1:500,2:500,3:205',
  'cursor pages have exact bounded sizes'
);

select is((select jsonb_array_length(week_days) from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date)), 14, 'analytics returns exactly 14 week days');
select is((select jsonb_array_length(recent_days) from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date)), 10, 'analytics returns exactly 10 recent days');
select is((select total_xp from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date)), 10, 'analytics total XP matches profile source of truth');
select is((select current_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date)), 1, 'analytics streak matches serialized progress');
select is((select current_streak from public.get_task_dashboard_analytics((now() at time zone 'Europe/Istanbul')::date + 2)), 0, 'analytics current streak decays without a new mutation');

do $$
declare
  test_user constant uuid := '10000000-0000-0000-0000-000000000001';
  legacy_label_id uuid;
  custom_label_id uuid;
begin
  insert into public.task_labels (user_id, name, color)
  values (test_user, 'Is', 'orange')
  returning id into legacy_label_id;

  insert into public.task_labels (user_id, name, color)
  values (test_user, 'Özel', 'slate')
  returning id into custom_label_id;

  insert into public.task_label_links (user_id, task_id, label_id)
  values
    (test_user, '20000000-0000-0000-0000-000000000004', legacy_label_id),
    (test_user, '20000000-0000-0000-0000-000000000004', custom_label_id);

  perform app_private.merge_legacy_task_labels();
end;
$$;

select is((select count(*)::bigint from public.task_labels where user_id = '10000000-0000-0000-0000-000000000001' and name = 'Is'), 0::bigint, 'legacy Is label is removed conflict-safely');
select is((select count(*)::bigint from public.task_label_links links join public.task_labels labels on labels.id = links.label_id where links.task_id = '20000000-0000-0000-0000-000000000004' and labels.name = 'İş'), 1::bigint, 'legacy link converges on one canonical İş link');
select is((select count(*)::bigint from public.task_label_links links left join public.tasks tasks on tasks.id = links.task_id and tasks.user_id = links.user_id left join public.task_labels labels on labels.id = links.label_id and labels.user_id = links.user_id where tasks.id is null or labels.id is null), 0::bigint, 'label migration leaves no orphan links');
select is((select count(*)::bigint from public.task_labels where user_id = '10000000-0000-0000-0000-000000000001' and name = 'Özel'), 1::bigint, 'custom categories remain intact');

do $$
declare
  test_user constant uuid := '10000000-0000-0000-0000-000000000001';
  legacy_label_id uuid;
begin
  -- Exact "İş" yerine yalnız lower() eşdeğeri bir varyant varken legacy rename unique index'e çarpmamalı.
  update public.task_labels
  set name = 'İŞ'
  where user_id = test_user and name = 'İş';

  insert into public.task_labels (user_id, name, color)
  values (test_user, 'Is', 'orange')
  returning id into legacy_label_id;

  insert into public.task_label_links (user_id, task_id, label_id)
  values (test_user, '20000000-0000-0000-0000-000000000004', legacy_label_id);

  perform app_private.merge_legacy_task_labels();
end;
$$;

select is((select count(*)::bigint from public.task_labels where user_id = '10000000-0000-0000-0000-000000000001' and name = 'Is'), 0::bigint, 'legacy Is label merges into case-variant canonical label');
select is((select count(*)::bigint from public.task_labels where user_id = '10000000-0000-0000-0000-000000000001' and lower(name) = lower('İş')), 1::bigint, 'exactly one canonical label remains under the unique lower(name) rule');
select is((select count(*)::bigint from public.task_label_links links join public.task_labels labels on labels.id = links.label_id where links.task_id = '20000000-0000-0000-0000-000000000004' and lower(labels.name) = lower('İş')), 1::bigint, 'case-variant merge keeps a single canonical link');

do $$
begin
  perform dblink_disconnect('progress_a');
  perform dblink_disconnect('progress_b');
  delete from auth.users where id = '10000000-0000-0000-0000-000000000001';
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
