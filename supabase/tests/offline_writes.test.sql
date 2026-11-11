create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(35);

-- Çevrimdışı kuyruğun idempotent yazma yolları (create_task_with_id, add_water_log_with_id). A yazar, B aynı
-- kimliklerle çakışmayı dener. Kimlikler ve bugünün İstanbul günü ayarlarda tutulur.
do $$
declare
  test_user uuid;
begin
  foreach test_user in array array[
    '90000000-0000-0000-0000-000000000001'::uuid,
    '90000000-0000-0000-0000-000000000002'::uuid
  ] loop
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
        'authenticated', 'authenticated', test_user::text || '@offline.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('test.today', (now() at time zone 'Europe/Istanbul')::date::text, false);
  perform set_config('test.task', '9a000000-0000-4000-8000-000000000001', false);
  perform set_config('test.water', '9b000000-0000-4000-8000-000000000001', false);
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000001', false);
end;
$$;

-- Yetkiler ------------------------------------------------------------------------------------------------------

select ok(
  has_function_privilege('authenticated', 'public.create_task_with_id(uuid,text,text,text,text,text,date,time,time)', 'execute')
  and has_function_privilege('authenticated', 'public.add_water_log_with_id(uuid,date,integer)', 'execute'),
  'authenticated can execute the idempotent write RPCs'
);
select ok(
  not has_function_privilege('anon', 'public.create_task_with_id(uuid,text,text,text,text,text,date,time,time)', 'execute')
  and not has_function_privilege('anon', 'public.add_water_log_with_id(uuid,date,integer)', 'execute')
  and not has_function_privilege('anon', 'app_private.create_task_with_id(uuid,text,text,text,text,text,date,time,time)', 'execute')
  and not has_function_privilege('anon', 'app_private.add_water_log_with_id(uuid,date,integer)', 'execute'),
  'anon cannot execute the idempotent write RPCs'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('create_task_with_id', 'add_water_log_with_id')
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  2,
  'private bodies are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('create_task_with_id', 'add_water_log_with_id')
      and not proc.prosecdef
  ),
  2,
  'public wrappers are security invoker'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in ('create_task_with_label', 'add_water_log')
  ),
  4,
  'existing create/water RPCs keep a single signature each (no overload)'
);

set role anon;
select throws_ok(
  $$ select public.create_task_with_id('9a000000-0000-4000-8000-0000000000ff', 'Anon', null, 'İş', 'blue', 'medium', current_date, null, null) $$,
  '42501',
  null,
  'anon is rejected when creating a task'
);
select throws_ok(
  $$ select public.add_water_log_with_id('9b000000-0000-4000-8000-0000000000ff', current_date, 250) $$,
  '42501',
  null,
  'anon is rejected when adding water'
);
reset role;

-- Görev: aynı kimlikle iki çağrı tek görev ------------------------------------------------------------------------

set role authenticated;

select is(
  public.create_task_with_id(
    current_setting('test.task')::uuid, '  Raporu bitir  ', 'Çevrimdışı eklendi', 'Sağlık', 'green', 'high',
    current_setting('test.today')::date, '09:00', '10:00'
  ),
  current_setting('test.task')::uuid,
  'first call returns the client id'
);
select is(
  public.create_task_with_id(
    current_setting('test.task')::uuid, 'Raporu bitir', 'Çevrimdışı eklendi', 'Sağlık', 'green', 'high',
    current_setting('test.today')::date, '09:00', '10:00'
  ),
  current_setting('test.task')::uuid,
  'retry with the same id returns the same id'
);
select is(
  public.create_task_with_id(
    current_setting('test.task')::uuid, 'Farklı başlık', null, 'İş', 'blue', 'low',
    current_setting('test.today')::date + 1, null, null
  ),
  current_setting('test.task')::uuid,
  'retry with a different payload still returns the existing id'
);

reset role;

select is(
  (select count(*)::integer from public.tasks where id = current_setting('test.task')::uuid),
  1,
  'three calls with one id produce exactly one task'
);
select is(
  (
    select title || '|' || coalesce(description, '') || '|' || priority || '|' || xp_reward || '|' || status || '|' || source || '|' || due_date
    from public.tasks where id = current_setting('test.task')::uuid
  ),
  'Raporu bitir|Çevrimdışı eklendi|high|20|todo|manual|' || current_setting('test.today'),
  'the first write wins; retries do not modify the task'
);
select is(
  (select start_time from public.tasks where id = current_setting('test.task')::uuid),
  (current_setting('test.today')::date + time '09:00') at time zone 'Europe/Istanbul',
  'local start time is stored like create_task_with_label'
);
select is(
  (
    select count(*)::integer
    from public.task_label_links link
    join public.task_labels label on label.id = link.label_id and label.user_id = link.user_id
    where link.task_id = current_setting('test.task')::uuid and label.name = 'Sağlık'
  ),
  1,
  'the task has exactly one label link'
);
select is(
  (select user_id from public.tasks where id = current_setting('test.task')::uuid),
  '90000000-0000-0000-0000-000000000001'::uuid,
  'the task belongs to the caller'
);

set role authenticated;

select is(
  (
    select count(*)::integer
    from public.list_tasks_in_date_range(current_setting('test.today')::date, current_setting('test.today')::date)
    where id = current_setting('test.task')::uuid
  ),
  1,
  'the owner reads the task through the list RPC'
);

-- Tamamlama hedef durumu taşır: kuyruktan iki kez gelmesi tek XP olayı bırakır.
select lives_ok(
  $$ select public.set_task_completion(current_setting('test.task')::uuid, true) $$,
  'completion succeeds'
);
select lives_ok(
  $$ select public.set_task_completion(current_setting('test.task')::uuid, true) $$,
  'repeated completion succeeds'
);

reset role;

select is(
  (
    select count(*)::integer from public.xp_events
    where related_entity_id = current_setting('test.task')::uuid and reason = 'task_completed'
  ),
  1,
  'repeated completion keeps a single XP event'
);

-- Arşivlenen görev aynı kimlikle yeniden gönderilirse geri gelmez.
set role authenticated;
select lives_ok(
  $$ select public.archive_task_with_progress(current_setting('test.task')::uuid) $$,
  'owner archives the task'
);
select is(
  public.create_task_with_id(
    current_setting('test.task')::uuid, 'Raporu bitir', null, 'Sağlık', 'green', 'high',
    current_setting('test.today')::date, '09:00', '10:00'
  ),
  current_setting('test.task')::uuid,
  'a stale retry after archiving returns the id'
);
reset role;

select is(
  (select status from public.tasks where id = current_setting('test.task')::uuid),
  'archived',
  'a stale retry does not resurrect an archived task'
);

-- Başka kullanıcının kimliği: reddedilir, satır değişmez ve görünmez.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000002', false);
end;
$$;

set role authenticated;

select throws_ok(
  $$
    select public.create_task_with_id(
      current_setting('test.task')::uuid, 'Ele geçir', null, 'İş', 'blue', 'medium',
      current_setting('test.today')::date, null, null
    )
  $$,
  '23505',
  null,
  'another user cannot reuse an existing task id'
);
select is(
  (select count(*)::integer from public.tasks where id = current_setting('test.task')::uuid),
  0,
  'RLS hides the other user''s task'
);
select throws_ok(
  $$ select public.create_task_with_id(null, 'Kimliksiz', null, 'İş', 'blue', 'medium', current_date, null, null) $$,
  '22023',
  null,
  'a null id is rejected'
);
select throws_ok(
  $$ select public.create_task_with_id('9a000000-0000-4000-8000-000000000002', '   ', null, 'İş', 'blue', 'medium', current_date, null, null) $$,
  '22023',
  null,
  'an empty title is rejected'
);

reset role;

select is(
  (select title || '|' || user_id from public.tasks where id = current_setting('test.task')::uuid),
  'Raporu bitir|90000000-0000-0000-0000-000000000001',
  'the conflicting call leaves the owner''s task unchanged'
);

-- Su: aynı kimlikle iki çağrı tek kayıt -------------------------------------------------------------------------

do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000001', false);
end;
$$;

set role authenticated;

select is(
  (select id from public.add_water_log_with_id(current_setting('test.water')::uuid, current_setting('test.today')::date, 250)),
  current_setting('test.water')::uuid,
  'water add returns the client id'
);
select is(
  (select amount_ml from public.add_water_log_with_id(current_setting('test.water')::uuid, current_setting('test.today')::date, 500)),
  250,
  'water retry returns the existing row unchanged'
);
select throws_ok(
  $$ select public.add_water_log_with_id('9b000000-0000-4000-8000-000000000002', current_setting('test.today')::date, 0) $$,
  '22023',
  null,
  'water rejects a zero amount'
);
select throws_ok(
  $$ select public.add_water_log_with_id('9b000000-0000-4000-8000-000000000003', current_setting('test.today')::date + 5, 250) $$,
  '22023',
  null,
  'water rejects a future day'
);

reset role;

select is(
  (select count(*)::integer from public.water_logs where id = current_setting('test.water')::uuid),
  1,
  'two water calls with one id produce exactly one log'
);
set role authenticated;

select is(
  (public.get_nutrition_day(current_setting('test.today')::date) ->> 'water_ml')::integer,
  250,
  'the owner''s day total counts the retried water add once'
);

reset role;

do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000002', false);
end;
$$;

set role authenticated;

select throws_ok(
  $$ select public.add_water_log_with_id(current_setting('test.water')::uuid, current_setting('test.today')::date, 250) $$,
  '23505',
  null,
  'another user cannot reuse an existing water log id'
);
select is(
  (select count(*)::integer from public.water_logs where id = current_setting('test.water')::uuid),
  0,
  'RLS hides the other user''s water log'
);

reset role;

do $$
begin
  delete from auth.users where id in (
    '90000000-0000-0000-0000-000000000001',
    '90000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
