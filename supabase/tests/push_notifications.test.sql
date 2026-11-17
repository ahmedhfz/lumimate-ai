-- Hatırlatma bildirimleri: tablolar, kullanıcı RPC'leri, kuyruğa ekleme koşulları, gönderici kapısı ve cron işleri.
-- Dosya tek transaction'dır ve sonunda geri alınır: dakikalık cron tick'i test verisini görmez, pg_net kuyruğuna ve
-- Vault'a yazılanlar kalıcı olmaz. Zaman kuyruğa eklemede parametredir (2027 günleri); gönderici fonksiyonları gerçek
-- now() ile çalışır.

begin;

create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(101);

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
        'authenticated', 'authenticated', test_user::text || '@push.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('test.a', '90000000-0000-0000-0000-000000000001', false);
  perform set_config('test.b', '90000000-0000-0000-0000-000000000002', false);
  perform set_config('test.endpoint_a', 'https://fcm.googleapis.com/fcm/send/push-test-a', false);
  perform set_config('test.p256dh', repeat('A', 87), false);
  perform set_config('test.auth', repeat('B', 22), false);
  perform set_config('test.secret', repeat('s', 48), false);
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000001', false);
end;
$$;

-- Yetkiler ------------------------------------------------------------------------------------------------------

select ok(
  has_table_privilege('authenticated', 'public.notification_preferences', 'SELECT')
  and has_table_privilege('authenticated', 'public.push_subscriptions', 'SELECT'),
  'authenticated can read preferences and subscriptions (RLS scoped)'
);
select ok(
  not has_table_privilege('authenticated', 'public.notification_preferences', 'INSERT,UPDATE,DELETE,TRUNCATE')
  and not has_table_privilege('authenticated', 'public.push_subscriptions', 'INSERT,UPDATE,DELETE,TRUNCATE'),
  'authenticated has no direct write privilege on preferences and subscriptions'
);
select ok(
  not has_table_privilege('anon', 'public.notification_preferences', 'SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('anon', 'public.push_subscriptions', 'SELECT,INSERT,UPDATE,DELETE'),
  'anon has no privilege on preferences and subscriptions'
);
select ok(
  not has_table_privilege('anon', 'app_private.push_deliveries', 'SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('authenticated', 'app_private.push_deliveries', 'SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('service_role', 'app_private.push_deliveries', 'SELECT,INSERT,UPDATE,DELETE'),
  'the delivery queue is closed to API roles'
);
select ok(
  has_function_privilege('anon', 'public.claim_push_deliveries(text,integer)', 'execute')
  and has_function_privilege('anon', 'public.report_push_deliveries(text,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.claim_push_deliveries(text,integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.report_push_deliveries(text,jsonb)', 'execute'),
  'only anon (the sender, guarded by the secret) can call the gateway'
);
select ok(
  not has_function_privilege('anon', 'app_push.require_dispatch_secret(text)', 'execute')
  and not has_function_privilege('authenticated', 'app_push.require_dispatch_secret(text)', 'execute'),
  'the secret check itself is not callable'
);
select ok(
  has_function_privilege('authenticated', 'public.upsert_push_subscription(text,text,text)', 'execute')
  and has_function_privilege('authenticated', 'public.delete_push_subscription(text)', 'execute')
  and has_function_privilege('authenticated', 'public.get_notification_preferences()', 'execute')
  and has_function_privilege('authenticated', 'public.update_notification_preferences(boolean,boolean,time,boolean,time,boolean,time,time)', 'execute')
  and has_function_privilege('authenticated', 'public.enqueue_test_push(text)', 'execute'),
  'authenticated can execute the notification RPCs'
);
select ok(
  not has_function_privilege('anon', 'public.upsert_push_subscription(text,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.update_notification_preferences(boolean,boolean,time,boolean,time,boolean,time,time)', 'execute')
  and not has_function_privilege('anon', 'public.enqueue_test_push(text)', 'execute'),
  'anon cannot execute the notification RPCs'
);
select ok(
  not has_function_privilege('authenticated', 'app_private.push_tick()', 'execute')
  and not has_function_privilege('anon', 'app_private.push_tick()', 'execute')
  and not has_function_privilege('service_role', 'app_private.push_tick()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.push_enqueue_due(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.push_cleanup()', 'execute'),
  'tick, enqueue and cleanup are owner-only'
);

set role authenticated;
select throws_ok(
  $$ select app_private.push_tick() $$,
  '42501',
  null,
  'authenticated is rejected when calling the tick'
);
reset role;

-- Cron işleri ---------------------------------------------------------------------------------------------------

select results_eq(
  $$ select jobname::text, schedule::text, command::text from cron.job where jobname like 'lumimate-%' order by jobname $$,
  $$ values
    ('lumimate-push-cleanup', '20 0 * * *', 'select app_private.push_cleanup()'),
    ('lumimate-push-tick', '* * * * *', 'select app_private.push_tick()'),
    ('lumimate-recurring-tasks', '5 21 * * *', 'select app_private.generate_recurring_tasks_for_all_users(7)') $$,
  'cron jobs: minute tick, nightly recurring tasks (00:05 Istanbul) and nightly cleanup'
);

-- Abonelik ve tercihler (A) ------------------------------------------------------------------------------------

set role authenticated;

select lives_ok(
  $$ select public.upsert_push_subscription(current_setting('test.endpoint_a'), current_setting('test.p256dh'), current_setting('test.auth')) $$,
  'A registers this device'
);
select lives_ok(
  $$ select public.upsert_push_subscription(current_setting('test.endpoint_a'), repeat('C', 87), repeat('D', 22)) $$,
  're-registering the same endpoint updates its keys'
);
select is(
  (select count(*)::integer from public.push_subscriptions),
  1,
  'A sees exactly its own subscription'
);
select is(
  (select p256dh from public.push_subscriptions where endpoint = current_setting('test.endpoint_a')),
  repeat('C', 87),
  'keys were updated in place'
);
select throws_ok(
  $$ select public.upsert_push_subscription('https://evil.example.com/push/1', current_setting('test.p256dh'), current_setting('test.auth')) $$,
  '22023',
  null,
  'unknown push services are rejected'
);
select throws_ok(
  $$ select public.upsert_push_subscription('http://fcm.googleapis.com/fcm/send/plain', current_setting('test.p256dh'), current_setting('test.auth')) $$,
  '22023',
  null,
  'plain http endpoints are rejected'
);
select throws_ok(
  $$ select public.upsert_push_subscription('https://fcm.googleapis.com.evil.example/x', current_setting('test.p256dh'), current_setting('test.auth')) $$,
  '22023',
  null,
  'look-alike hosts are rejected'
);
select throws_ok(
  $$ select public.upsert_push_subscription(current_setting('test.endpoint_a'), 'not-a-key', current_setting('test.auth')) $$,
  '22023',
  null,
  'malformed keys are rejected'
);
select throws_ok(
  $$ insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
     values (current_setting('test.a')::uuid, 'https://fcm.googleapis.com/fcm/send/direct', repeat('A', 87), repeat('B', 22)) $$,
  '42501',
  null,
  'direct inserts into subscriptions are denied'
);
select throws_ok(
  $$ update public.notification_preferences set task_reminders = false $$,
  '42501',
  null,
  'direct updates of preferences are denied'
);
select results_eq(
  $$ select task_reminders, streak_warning, streak_warning_time, daily_summary, daily_summary_time, quiet_hours, quiet_start, quiet_end, timezone
     from public.get_notification_preferences() $$,
  $$ values (true, true, '21:00'::time, true, '08:00'::time, true, '23:00'::time, '07:00'::time, 'Europe/Istanbul') $$,
  'registering a device opens default preferences'
);
select throws_ok(
  $$ select * from public.update_notification_preferences(true, true, null, true, '08:00', true, '23:00', '07:00') $$,
  '22023',
  null,
  'incomplete preferences are rejected'
);
select is(
  (select streak_warning_time from public.update_notification_preferences(true, true, '21:30:45', true, '08:00', true, '23:00', '07:00')),
  '21:30'::time,
  'preference times are rounded to the minute'
);
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', true, '08:00', true, '23:00', '07:00') $$,
  'A restores default preferences'
);

-- B: başkasının aboneliğine dokunamaz; aynı tarayıcıda hesap değişince endpoint yeni hesaba geçer.
select set_config('request.jwt.claim.sub', current_setting('test.b'), false);

select is(
  (select count(*)::integer from public.push_subscriptions),
  0,
  'B does not see A''s subscriptions'
);
select is(
  (select count(*)::integer from public.notification_preferences),
  0,
  'B does not see A''s preferences'
);
select is(
  public.delete_push_subscription(current_setting('test.endpoint_a')),
  false,
  'B cannot delete A''s subscription'
);
select throws_ok(
  $$ select public.enqueue_test_push(current_setting('test.endpoint_a')) $$,
  'P0002',
  null,
  'B cannot send a test notification to A''s device'
);
select lives_ok(
  $$ select public.upsert_push_subscription('https://fcm.googleapis.com/fcm/send/shared-browser', current_setting('test.p256dh'), current_setting('test.auth')) $$,
  'B registers a shared browser'
);

select set_config('request.jwt.claim.sub', current_setting('test.a'), false);
select lives_ok(
  $$ select public.upsert_push_subscription('https://fcm.googleapis.com/fcm/send/shared-browser', current_setting('test.p256dh'), current_setting('test.auth')) $$,
  'A signs in on the shared browser'
);
select is(
  (select count(*)::integer from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/shared-browser'),
  1,
  'the shared endpoint now belongs to A'
);
select is(
  public.delete_push_subscription('https://fcm.googleapis.com/fcm/send/shared-browser'),
  true,
  'A turns notifications off on the shared browser'
);

select set_config('request.jwt.claim.sub', current_setting('test.b'), false);
select is(
  (select count(*)::integer from public.push_subscriptions),
  0,
  'B lost the endpoint when A signed in on the same browser'
);
do $$
begin
  for device in 1..11 loop
    perform public.upsert_push_subscription(
      'https://fcm.googleapis.com/fcm/send/b-device-' || device,
      current_setting('test.p256dh'),
      current_setting('test.auth')
    );
  end loop;
end;
$$;
select is(
  (select count(*)::integer from public.push_subscriptions),
  10,
  'at most 10 subscriptions are kept per user'
);
do $$
begin
  for device in 1..11 loop
    perform public.delete_push_subscription('https://fcm.googleapis.com/fcm/send/b-device-' || device);
  end loop;
end;
$$;

reset role;
select set_config('request.jwt.claim.sub', current_setting('test.a'), false);

-- Tick boştayken gönderim denemez.
select is(
  app_private.push_tick() ->> 'dispatch',
  'idle',
  'tick does nothing when the queue is empty'
);

-- Kuyruğa ekleme koşulları (2027-03-10 Çarşamba; İstanbul = UTC+3) ------------------------------------------------

insert into public.tasks (id, user_id, title, status, priority, due_date, start_time, completed_at, created_at)
values
  ('91000000-0000-0000-0000-000000000001', current_setting('test.a')::uuid, 'Spor', 'todo', 'medium', '2027-03-10', '2027-03-10 06:00:00+00', null, now()),
  ('91000000-0000-0000-0000-000000000002', current_setting('test.a')::uuid, 'Saatsiz iş', 'todo', 'urgent', '2027-03-10', null, null, now()),
  ('91000000-0000-0000-0000-000000000003', current_setting('test.a')::uuid, 'Bitmiş iş', 'done', 'medium', '2027-03-10', '2027-03-10 06:00:00+00', '2027-03-10 05:50:00+00', now()),
  ('91000000-0000-0000-0000-000000000004', current_setting('test.a')::uuid, 'Silinmiş iş', 'archived', 'medium', '2027-03-10', '2027-03-10 06:00:00+00', null, now()),
  ('91000000-0000-0000-0000-000000000005', current_setting('test.a')::uuid, 'Gece işi', 'todo', 'medium', '2027-03-10', '2027-03-10 20:30:00+00', null, now()),
  ('91000000-0000-0000-0000-000000000006', current_setting('test.a')::uuid, 'Sabah yürüyüşü', 'todo', 'low', '2027-03-10', '2027-03-10 05:20:00+00', null, now()),
  ('91000000-0000-0000-0000-000000000007', current_setting('test.a')::uuid, 'Sonradan eklenen', 'todo', 'medium', '2027-03-10', '2027-03-10 07:00:00+00', null, '2027-03-10 07:01:00+00'),
  ('91000000-0000-0000-0000-000000000009', current_setting('test.a')::uuid, 'Dünün işi', 'done', 'medium', '2027-03-11', null, '2027-03-11 10:00:00+00', now()),
  ('91000000-0000-0000-0000-000000000010', current_setting('test.a')::uuid, 'Pazartesi işi', 'todo', 'medium', '2027-03-15', null, null, now()),
  ('91000000-0000-0000-0000-000000000011', current_setting('test.a')::uuid, 'Erken iş', 'todo', 'medium', '2027-03-17', null, null, now());

select is(
  app_private.push_enqueue_due('2027-03-10 05:00:30+00'),
  1,
  'at 08:00 the morning summary is queued (no task starts yet)'
);
select is(
  (select facts from app_private.push_deliveries where user_id = current_setting('test.a')::uuid and kind = 'daily_summary'),
  '{"date": "2027-03-10", "count": 5, "firstTitle": "Sabah yürüyüşü", "firstTime": "08:20"}'::jsonb,
  'summary counts the open tasks of the day and names the first timed one'
);
select is(
  app_private.push_enqueue_due('2027-03-10 05:10:00+00'),
  0,
  'the morning summary is queued once a day'
);
select is(
  app_private.push_enqueue_due('2027-03-10 06:00:30+00'),
  1,
  'at 09:00 only the open timed task starting now is queued'
);
select is(
  (select array_agg(task_id) from app_private.push_deliveries where kind = 'task_due'),
  array['91000000-0000-0000-0000-000000000001']::uuid[],
  'done, archived and untimed tasks get no start reminder'
);
select is(
  (select facts - 'startAt' from app_private.push_deliveries where kind = 'task_due'),
  '{"taskId": "91000000-0000-0000-0000-000000000001", "title": "Spor", "dueDate": "2027-03-10", "time": "09:00", "phase": "start"}'::jsonb,
  'task reminder carries title, day and local start time'
);
select is(
  app_private.push_enqueue_due('2027-03-10 06:01:00+00'),
  0,
  'the tick is idempotent'
);
select ok(
  not exists (select 1 from app_private.push_deliveries where task_id = '91000000-0000-0000-0000-000000000006'),
  'a reminder more than 30 minutes late is skipped'
);
select is(
  app_private.push_enqueue_due('2027-03-10 07:00:30+00'),
  0,
  'a task created after its start time is not reminded'
);
select is(
  app_private.push_enqueue_due('2027-03-10 20:30:30+00'),
  0,
  'quiet hours suppress the 23:30 reminder'
);

set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', true, '08:00', false, '23:00', '07:00') $$,
  'A turns quiet hours off'
);
reset role;
select is(
  app_private.push_enqueue_due('2027-03-10 20:30:30+00'),
  1,
  'without quiet hours the 23:30 reminder is queued'
);

set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(false, true, '21:00', true, '08:00', true, '23:00', '07:00') $$,
  'A turns task reminders off'
);
reset role;
insert into public.tasks (id, user_id, title, status, priority, due_date, start_time, created_at)
values ('91000000-0000-0000-0000-000000000008', current_setting('test.a')::uuid, 'Öğle işi', 'todo', 'medium', '2027-03-10', '2027-03-10 09:00:00+00', now());
select is(
  app_private.push_enqueue_due('2027-03-10 09:00:30+00'),
  0,
  'no task reminder while the type is off'
);
set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', true, '08:00', true, '23:00', '07:00') $$,
  'A turns task reminders back on'
);
reset role;
select is(
  app_private.push_enqueue_due('2027-03-10 09:00:30+00'),
  1,
  'the task reminder is queued once the type is on'
);

-- Görevin başlangıcından sonra açılan ikinci cihaz o görev için hatırlatma almaz (ilk cihaz alır).
insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
values ('92000000-0000-0000-0000-000000000003', current_setting('test.a')::uuid, 'https://fcm.googleapis.com/fcm/send/push-test-late', repeat('A', 87), repeat('B', 22), '2027-03-10 09:07:00+00');
insert into public.tasks (id, user_id, title, status, priority, due_date, start_time, created_at)
values ('91000000-0000-0000-0000-000000000013', current_setting('test.a')::uuid, 'Kahve molası', 'todo', 'low', '2027-03-10', '2027-03-10 09:05:00+00', now());
select is(
  app_private.push_enqueue_due('2027-03-10 09:10:30+00'),
  1,
  'a device subscribed after the start time gets no catch-up reminder'
);
delete from public.push_subscriptions where id = '92000000-0000-0000-0000-000000000003';

-- Seri uyarısı: 11 Mart'ta tamamlanan görev var; 12 Mart'ta yok (seri 10–11 Mart: 2 gün).
select is(
  app_private.push_enqueue_due('2027-03-11 18:00:30+00'),
  0,
  'no streak warning when a task is already done today'
);
select is(
  app_private.push_enqueue_due('2027-03-12 19:00:30+00'),
  0,
  'a streak warning more than an hour late is skipped'
);
set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, false, '21:00', true, '08:00', true, '23:00', '07:00') $$,
  'A turns streak warnings off'
);
reset role;
select is(
  app_private.push_enqueue_due('2027-03-12 18:00:30+00'),
  0,
  'no streak warning while the type is off'
);
set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', true, '08:00', true, '23:00', '07:00') $$,
  'A turns streak warnings back on'
);
reset role;
select is(
  app_private.push_enqueue_due('2027-03-12 18:00:30+00'),
  1,
  'at 21:00 a streak with nothing done today gets a warning'
);
select is(
  (select facts from app_private.push_deliveries where kind = 'streak_warning'),
  '{"date": "2027-03-12", "streak": 2}'::jsonb,
  'the warning carries the streak that ends yesterday'
);
select is(
  app_private.push_enqueue_due('2027-03-14 18:00:30+00'),
  0,
  'no streak warning when there is no streak to protect'
);

-- Sabah özeti: tür kapalıyken yok; açık görev yoksa yok; sessiz saate düşen özet yok.
set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', false, '08:00', true, '23:00', '07:00') $$,
  'A turns the morning summary off'
);
reset role;
select is(
  app_private.push_enqueue_due('2027-03-15 05:00:30+00'),
  0,
  'no summary while the type is off'
);
set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', true, '08:00', true, '23:00', '07:00') $$,
  'A turns the morning summary back on'
);
reset role;
select is(
  app_private.push_enqueue_due('2027-03-15 05:00:30+00'),
  1,
  'the summary is queued once the type is on'
);
select is(
  app_private.push_enqueue_due('2027-03-16 05:00:30+00'),
  0,
  'no summary on a day without open tasks'
);
set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', true, '06:30', true, '23:00', '07:00') $$,
  'A moves the summary into quiet hours'
);
reset role;
select is(
  app_private.push_enqueue_due('2027-03-17 03:30:30+00'),
  0,
  'a summary inside quiet hours is not queued'
);
set role authenticated;
select lives_ok(
  $$ select * from public.update_notification_preferences(true, true, '21:00', true, '08:00', true, '23:00', '07:00') $$,
  'A restores the summary time'
);

-- Deneme bildirimi: yalnız kendi cihazına, 10 dakikada en çok 5.
select is(
  public.enqueue_test_push(current_setting('test.endpoint_a')),
  1,
  'A queues a test notification for this device'
);
do $$
begin
  for attempt in 1..4 loop
    perform public.enqueue_test_push(current_setting('test.endpoint_a'));
  end loop;
end;
$$;
select throws_ok(
  $$ select public.enqueue_test_push(current_setting('test.endpoint_a')) $$,
  '54000',
  null,
  'test notifications are rate limited'
);
reset role;

-- Gönderici kapısı ----------------------------------------------------------------------------------------------

select set_config('test.queue_before', (select count(*)::text from net.http_request_queue), false);
select is(
  app_private.push_tick() ->> 'dispatch',
  'not_configured',
  'without Vault secrets the tick does not call the sender'
);
select is(
  (select count(*)::text from net.http_request_queue),
  current_setting('test.queue_before'),
  'no HTTP request is queued without secrets'
);

set role anon;
select throws_ok(
  $$ select * from public.claim_push_deliveries(current_setting('test.secret'), 10) $$,
  '42501',
  null,
  'claim is refused while no secret is configured'
);
reset role;

select lives_ok(
  $$ select vault.create_secret('http://127.0.0.1:9/api/push/dispatch', 'lumimate_push_dispatch_url', 'test')$$,
  'test dispatch URL is stored in Vault'
);
select lives_ok(
  $$ select vault.create_secret(current_setting('test.secret'), 'lumimate_push_dispatch_secret', 'test') $$,
  'test dispatch secret is stored in Vault'
);
select is(
  app_private.push_tick() ->> 'dispatch',
  'requested',
  'with secrets and pending work the tick calls the sender'
);
select ok(
  exists (
    select 1
    from net.http_request_queue request
    where request.url = 'http://127.0.0.1:9/api/push/dispatch'
      and request.method = 'POST'
      and request.headers ->> 'Authorization' = 'Bearer ' || current_setting('test.secret')
      and request.timeout_milliseconds >= 10000
  ),
  'the sender request carries the secret and a cold-start friendly timeout'
);

set role anon;
select throws_ok(
  $$ select * from public.claim_push_deliveries('wrong-secret-' || repeat('x', 40), 10) $$,
  '42501',
  null,
  'claim is refused with a wrong secret'
);
select throws_ok(
  $$ select * from public.claim_push_deliveries(null, 10) $$,
  '42501',
  null,
  'claim is refused without a secret'
);
select throws_ok(
  $$ select public.report_push_deliveries('wrong-secret-' || repeat('x', 40), '[]'::jsonb) $$,
  '42501',
  null,
  'report is refused with a wrong secret'
);
reset role;

-- Geçerliliğini yitiren işler atlanır: görev tamamlandı (Spor), bugün görev bitti (seri uyarısı günü).
update public.tasks set status = 'done', completed_at = now() where id = '91000000-0000-0000-0000-000000000001';
insert into public.tasks (id, user_id, title, status, priority, due_date, completed_at, created_at)
values ('91000000-0000-0000-0000-000000000012', current_setting('test.a')::uuid, 'Seri kurtaran', 'done', 'medium', '2027-03-12', now(), now());

set role anon;
do $$
begin
  perform set_config(
    'test.claim1',
    (
      select json_agg(row_to_json(claimed) order by claimed.delivery_id)::text
      from public.claim_push_deliveries(current_setting('test.secret'), 3) claimed
    ),
    false
  );
end;
$$;
reset role;

select is(
  json_array_length(current_setting('test.claim1')::json),
  3,
  'claim respects the limit'
);
select ok(
  (
    select bool_and(
      item ->> 'kind' = 'test'
      and item ->> 'endpoint' = current_setting('test.endpoint_a')
      and item ->> 'p256dh' = repeat('C', 87)
      and item ->> 'auth' = repeat('D', 22)
      and (item ->> 'ttl_seconds')::integer between 60 and 600
      and (item ->> 'attempt')::integer = 1
    )
    from json_array_elements(current_setting('test.claim1')::json) item
  ),
  'claim returns the oldest work with only the fields needed to send'
);
select is(
  (
    select count(*)::integer
    from app_private.push_deliveries delivery
    where delivery.status = 'sending'
      and delivery.id in (select (item ->> 'delivery_id')::bigint from json_array_elements(current_setting('test.claim1')::json) item)
  ),
  3,
  'claimed rows are leased'
);
select is(
  (select status from app_private.push_deliveries where task_id = '91000000-0000-0000-0000-000000000001'),
  'skipped',
  'a reminder for a task completed meanwhile is skipped'
);
select is(
  (select status from app_private.push_deliveries where kind = 'streak_warning'),
  'skipped',
  'a streak warning is skipped once a task is done that day'
);

do $$
declare
  ids bigint[];
begin
  select array_agg((item ->> 'delivery_id')::bigint order by (item ->> 'delivery_id')::bigint)
  into ids
  from json_array_elements(current_setting('test.claim1')::json) item;

  perform set_config('test.sent_id', ids[1]::text, false);
  perform set_config('test.retry_id', ids[2]::text, false);
  perform set_config('test.failed_id', ids[3]::text, false);
end;
$$;

set role anon;
select throws_ok(
  $$ select public.report_push_deliveries(current_setting('test.secret'), '{}'::jsonb) $$,
  '22023',
  null,
  'a report must be an array'
);
select throws_ok(
  $$ select public.report_push_deliveries(current_setting('test.secret'), jsonb_build_array(jsonb_build_object('id', 1, 'outcome', 'boom'))) $$,
  '22023',
  null,
  'unknown outcomes are rejected'
);
select is(
  public.report_push_deliveries(
    current_setting('test.secret'),
    jsonb_build_array(
      jsonb_build_object('id', current_setting('test.sent_id')::bigint, 'outcome', 'sent', 'status', 201),
      jsonb_build_object('id', current_setting('test.retry_id')::bigint, 'outcome', 'retry', 'status', 503),
      jsonb_build_object('id', current_setting('test.failed_id')::bigint, 'outcome', 'failed', 'status', 400)
    )
  ),
  3,
  'the sender reports three results'
);
select is(
  public.report_push_deliveries(
    current_setting('test.secret'),
    jsonb_build_array(jsonb_build_object('id', current_setting('test.sent_id')::bigint, 'outcome', 'failed', 'status', 400))
  ),
  0,
  'a replayed report does not change a finished delivery'
);
reset role;

select ok(
  (select status = 'sent' and sent_at is not null and last_status = 201 from app_private.push_deliveries where id = current_setting('test.sent_id')::bigint),
  'sent delivery is closed'
);
select ok(
  (select status = 'pending' and next_attempt_at > now() and attempts = 1 and last_status = 503 from app_private.push_deliveries where id = current_setting('test.retry_id')::bigint),
  'retryable failure goes back to the queue with a delay'
);
select ok(
  (select status = 'failed' and last_status = 400 from app_private.push_deliveries where id = current_setting('test.failed_id')::bigint),
  'permanent failure is closed'
);
select ok(
  (select last_success_at is not null and failure_count = 1 from public.push_subscriptions where endpoint = current_setting('test.endpoint_a')),
  'subscription keeps its last success and counts the failure'
);

-- Kirası dolan iş yeniden alınır; süresi geçen iş kapanır.
do $$
declare
  stale_id bigint;
begin
  update app_private.push_deliveries delivery
  set status = 'sending', claimed_at = now() - interval '3 minutes', attempts = 1
  where delivery.id = (
    select pending.id
    from app_private.push_deliveries pending
    where pending.kind = 'test'
      and pending.status = 'pending'
      and pending.id <> current_setting('test.retry_id')::bigint
    order by pending.id
    limit 1
  )
  returning delivery.id into stale_id;

  perform set_config('test.stale_id', stale_id::text, false);
end;
$$;

update app_private.push_deliveries
set expires_at = now() - interval '1 minute'
where kind = 'daily_summary' and (facts ->> 'date') = '2027-03-15';

-- İkinci cihaz: push servisi 410 döner, abonelik ve kuyruğu silinir.
insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth)
values ('92000000-0000-0000-0000-000000000002', current_setting('test.a')::uuid, 'https://fcm.googleapis.com/fcm/send/push-test-gone', repeat('A', 87), repeat('B', 22));
insert into app_private.push_deliveries (subscription_id, user_id, kind, dedupe_key, scheduled_for, expires_at)
values ('92000000-0000-0000-0000-000000000002', current_setting('test.a')::uuid, 'test', 'test:gone', now() - interval '1 hour', now() + interval '10 minutes');

set role anon;
do $$
begin
  perform set_config(
    'test.claim2',
    (
      select json_agg(row_to_json(claimed) order by claimed.delivery_id)::text
      from public.claim_push_deliveries(current_setting('test.secret'), 100) claimed
    ),
    false
  );
end;
$$;
reset role;

select ok(
  exists (
    select 1
    from json_array_elements(current_setting('test.claim2')::json) item
    where (item ->> 'delivery_id')::bigint = current_setting('test.stale_id')::bigint
      and (item ->> 'attempt')::integer = 2
  ),
  'a lease older than two minutes is claimed again'
);
select ok(
  not exists (
    select 1
    from json_array_elements(current_setting('test.claim2')::json) item
    where (item ->> 'delivery_id')::bigint = current_setting('test.retry_id')::bigint
  ),
  'a delayed retry is not claimed before its time'
);
select is(
  (select status from app_private.push_deliveries where kind = 'daily_summary' and (facts ->> 'date') = '2027-03-15'),
  'expired',
  'an expired delivery is closed instead of being sent'
);

set role anon;
select is(
  public.report_push_deliveries(
    current_setting('test.secret'),
    (
      select jsonb_agg(jsonb_build_object('id', (item ->> 'delivery_id')::bigint, 'outcome', 'gone', 'status', 410))
      from json_array_elements(current_setting('test.claim2')::json) item
      where item ->> 'endpoint' = 'https://fcm.googleapis.com/fcm/send/push-test-gone'
    )
  ),
  1,
  'the sender reports a gone subscription'
);
reset role;

select ok(
  not exists (select 1 from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/push-test-gone')
  and not exists (select 1 from app_private.push_deliveries where subscription_id = '92000000-0000-0000-0000-000000000002'),
  '404/410 removes the subscription and its queue'
);
select ok(
  exists (select 1 from public.push_subscriptions where endpoint = current_setting('test.endpoint_a')),
  'other devices are kept'
);

-- Profil silinince abonelik, tercih ve kuyruk birlikte gider.
delete from auth.users where id = current_setting('test.a')::uuid;
select ok(
  not exists (select 1 from public.push_subscriptions where user_id = current_setting('test.a')::uuid)
  and not exists (select 1 from public.notification_preferences where user_id = current_setting('test.a')::uuid)
  and not exists (select 1 from app_private.push_deliveries where user_id = current_setting('test.a')::uuid),
  'deleting the user removes subscriptions, preferences and queued notifications'
);

select * from finish();

rollback;
