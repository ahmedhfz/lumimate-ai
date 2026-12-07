-- Hatırlatma paketi (20261117100000): tercih RPC'leri, görev başına zaman ve kuyruğa ekleme kuralları saat saat.
-- Dosya tek transaction'dır ve sonunda geri alınır. Zaman kuyruğa eklemede parametredir (2027 günleri, İstanbul =
-- UTC+3); gönderici kapısı gerçek now() ile çalışır (2027 satırlarının süresi dolmamıştır).
--
-- Günler: 10 Mart 2027 Çarşamba (D1) … 14 Mart Pazar (D5) … 19 Mart Cuma (D10).

begin;

create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(104);

do $$
declare
  test_user uuid;
begin
  foreach test_user in array array[
    '93000000-0000-0000-0000-000000000001'::uuid,
    '93000000-0000-0000-0000-000000000002'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@reminder.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('test.a', '93000000-0000-0000-0000-000000000001', false);
  perform set_config('test.b', '93000000-0000-0000-0000-000000000002', false);
  perform set_config('test.secret', repeat('r', 48), false);
end;
$$;

-- Kısa yardımcılar (geçici şema; transaction'la gider).
create function pg_temp.tick(p_at text) returns integer
language sql
as $$ select app_private.push_enqueue_due(p_at::timestamptz) $$;

create function pg_temp.status_of(p_key text) returns text
language sql
as $$ select status from app_private.push_deliveries where dedupe_key = p_key $$;

-- Cihazlar 1 Mart'ta açılmış.
insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
values
  ('96000000-0000-0000-0000-000000000001', current_setting('test.a')::uuid, 'https://fcm.googleapis.com/fcm/send/reminder-a', repeat('A', 87), repeat('B', 22), '2027-03-01 00:00:00+00'),
  ('96000000-0000-0000-0000-000000000002', current_setting('test.b')::uuid, 'https://fcm.googleapis.com/fcm/send/reminder-b', repeat('A', 87), repeat('B', 22), '2027-03-01 00:00:00+00');

-- Yetkiler ------------------------------------------------------------------------------------------------------

select ok(
  has_function_privilege('authenticated', 'public.get_notification_settings()', 'execute')
  and has_function_privilege('authenticated', 'public.save_notification_settings(boolean,integer,boolean,integer,boolean,boolean,time,boolean,time,boolean,time,boolean,time[],boolean,time,time,time,boolean,time,time)', 'execute')
  and has_function_privilege('authenticated', 'public.get_task_reminder_settings(uuid,uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.set_task_reminder_lead(uuid,integer)', 'execute')
  and has_function_privilege('authenticated', 'public.set_recurrence_reminder_lead(uuid,integer)', 'execute'),
  'authenticated can execute the reminder RPCs'
);
select ok(
  not has_function_privilege('anon', 'public.get_notification_settings()', 'execute')
  and not has_function_privilege('anon', 'public.save_notification_settings(boolean,integer,boolean,integer,boolean,boolean,time,boolean,time,boolean,time,boolean,time[],boolean,time,time,time,boolean,time,time)', 'execute')
  and not has_function_privilege('anon', 'public.get_task_reminder_settings(uuid,uuid)', 'execute')
  and not has_function_privilege('anon', 'public.set_task_reminder_lead(uuid,integer)', 'execute')
  and not has_function_privilege('anon', 'public.set_recurrence_reminder_lead(uuid,integer)', 'execute'),
  'anon cannot execute the reminder RPCs'
);
select ok(
  not has_table_privilege('authenticated', 'public.tasks', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.task_recurrences', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.notification_preferences', 'UPDATE'),
  'reminder columns are written only through RPCs'
);

-- Varsayılanlar: yeni türlerin hepsi kapalı, görev saatinde -------------------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.b'), false);
set role authenticated;
select results_eq(
  $$ select task_reminders, task_lead_minutes, task_repeat, task_repeat_minutes, streak_warning, day_close,
            streak_warning_time, daily_summary, daily_summary_time, weekly_review, weekly_review_time,
            water_reminder, water_reminder_times, meal_reminder, meal_breakfast_time, meal_lunch_time,
            meal_dinner_time, quiet_hours, quiet_start, quiet_end, timezone
     from public.get_notification_settings() $$,
  $$ values (true, 0::smallint, false, 15::smallint, true, false, '21:00'::time, true, '08:00'::time, false,
             '20:00'::time, false, array['11:00', '15:00', '19:00']::time[], false, '09:30'::time, '13:00'::time,
             null::time, true, '23:00'::time, '07:00'::time, 'Europe/Istanbul') $$,
  'defaults: existing three types unchanged, every new type off, task reminder at start time'
);

-- A: tercihler RPC ile yazılır; doğrulama ve normalleştirme.
select set_config('request.jwt.claim.sub', current_setting('test.a'), false);

select throws_ok(
  $$ select * from public.save_notification_settings(true, 7, false, 15, false, false, '21:00', false, '08:00', false, '20:00', false, array['11:00']::time[], false, '09:30', '13:00', null, true, '23:00', '07:00') $$,
  '22023', null, 'an unknown lead time is rejected'
);
select throws_ok(
  $$ select * from public.save_notification_settings(true, 10, true, 20, false, false, '21:00', false, '08:00', false, '20:00', false, array['11:00']::time[], false, '09:30', '13:00', null, true, '23:00', '07:00') $$,
  '22023', null, 'an unknown repeat interval is rejected'
);
select throws_ok(
  $$ select * from public.save_notification_settings(true, 10, false, 15, false, false, '21:00', false, '08:00', false, '20:00', false, array[]::time[], false, '09:30', '13:00', null, true, '23:00', '07:00') $$,
  '22023', null, 'water reminders need at least one time'
);
select throws_ok(
  $$ select * from public.save_notification_settings(true, 10, false, 15, false, false, '21:00', false, '08:00', false, '20:00', false, array['08:00','09:00','10:00','11:00','12:00','13:00','14:00']::time[], false, '09:30', '13:00', null, true, '23:00', '07:00') $$,
  '22023', null, 'at most six water times'
);
select throws_ok(
  $$ select * from public.save_notification_settings(true, 10, false, 15, false, null, '21:00', false, '08:00', false, '20:00', false, array['11:00']::time[], false, '09:30', '13:00', null, true, '23:00', '07:00') $$,
  '22023', null, 'incomplete settings are rejected'
);
select is(
  (select water_reminder_times from public.save_notification_settings(true, 10, false, 15, false, false, '21:00:40', false, '08:00', false, '20:00', false, array['19:00:30', '11:00', '11:00']::time[], false, '09:30', '13:00', null, true, '23:00', '07:00')),
  array['11:00', '19:00']::time[],
  'water times are rounded to the minute, deduplicated and sorted'
);
select is(
  (select streak_warning_time from public.get_notification_settings()),
  '21:00'::time,
  'the evening time is rounded to the minute'
);
-- A'nın çalışma tercihleri: genel zaman 10 dk önce; sabah özeti ve seri uyarısı kapalı (sayımlar sade kalsın).
select lives_ok(
  $$ select * from public.save_notification_settings(true, 10, false, 15, false, false, '21:00', false, '08:00', false, '20:00', false, array['11:00', '15:00', '19:00']::time[], false, '09:30', '13:00', null, true, '23:00', '07:00') $$,
  'A saves a 10 minute general lead'
);
select lives_ok(
  $$ select * from public.update_notification_preferences(true, false, '21:00', false, '08:00', true, '23:00', '07:00') $$,
  'the old preferences RPC still works'
);
select is(
  (select task_lead_minutes from public.get_notification_settings()),
  10::smallint,
  'the old preferences RPC does not touch the new settings'
);
select throws_ok(
  $$ update public.tasks set reminder_lead_minutes = 5 where user_id = current_setting('test.a')::uuid $$,
  '42501', null, 'direct task updates stay denied'
);
reset role;

-- Görevler ------------------------------------------------------------------------------------------------------

insert into public.task_recurrences (id, user_id, kind, starts_on, title, category, color, priority, start_time, reminder_lead_minutes)
values
  ('95000000-0000-0000-0000-000000000001', current_setting('test.a')::uuid, 'daily', '2027-03-01', 'Akşam yürüyüşü', 'Sağlık', 'green', 'medium', '18:00', 60),
  ('95000000-0000-0000-0000-000000000002', current_setting('test.a')::uuid, 'daily', '2027-03-01', 'İlaç', 'Sağlık', 'green', 'medium', '08:00', null);

insert into public.tasks (id, user_id, title, status, priority, due_date, start_time, completed_at, created_at, reminder_lead_minutes, recurrence_id, occurrence_date)
values
  -- D1 = 10 Mart
  ('94000000-0000-0000-0000-000000000001', current_setting('test.a')::uuid, 'Spor', 'todo', 'medium', '2027-03-10', '2027-03-10 06:00:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000002', current_setting('test.a')::uuid, 'Dişçi', 'todo', 'high', '2027-03-10', '2027-03-10 06:00:00+00', null, '2027-03-01 10:00:00+00', 30, null, null),
  ('94000000-0000-0000-0000-000000000003', current_setting('test.a')::uuid, 'Toplantı', 'todo', 'medium', '2027-03-10', '2027-03-10 06:00:00+00', null, '2027-03-01 10:00:00+00', 0, null, null),
  ('94000000-0000-0000-0000-000000000004', current_setting('test.a')::uuid, 'Geç eklenen', 'todo', 'medium', '2027-03-10', '2027-03-10 06:00:00+00', null, '2027-03-10 05:55:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000005', current_setting('test.a')::uuid, 'Erken koşu', 'todo', 'low', '2027-03-10', '2027-03-10 04:15:00+00', null, '2027-03-01 10:00:00+00', 30, null, null),
  ('94000000-0000-0000-0000-000000000006', current_setting('test.a')::uuid, 'Gece yarısı', 'todo', 'medium', '2027-03-11', '2027-03-10 21:10:00+00', null, '2027-03-01 10:00:00+00', 30, null, null),
  ('94000000-0000-0000-0000-000000000016', current_setting('test.a')::uuid, 'Saati değişen', 'todo', 'medium', '2027-03-10', '2027-03-10 13:00:00+00', null, '2027-03-01 10:00:00+00', 10, null, null),
  ('94000000-0000-0000-0000-000000000017', current_setting('test.a')::uuid, 'Akşam yürüyüşü', 'todo', 'medium', '2027-03-10', '2027-03-10 15:00:00+00', null, '2027-03-01 10:00:00+00', null, '95000000-0000-0000-0000-000000000001', '2027-03-10'),
  -- D2 = 11 Mart
  ('94000000-0000-0000-0000-000000000007', current_setting('test.a')::uuid, 'Rapor', 'todo', 'medium', '2027-03-11', '2027-03-11 07:00:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000008', current_setting('test.a')::uuid, 'Okuma', 'todo', 'medium', '2027-03-11', '2027-03-11 07:00:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000010', current_setting('test.a')::uuid, 'Gece okuması', 'todo', 'low', '2027-03-11', '2027-03-11 19:30:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000011', current_setting('test.a')::uuid, 'Öğle işi', 'todo', 'medium', '2027-03-11', '2027-03-11 09:00:00+00', null, '2027-03-01 10:00:00+00', 15, null, null),
  ('94000000-0000-0000-0000-000000000018', current_setting('test.a')::uuid, 'Akşam yürüyüşü', 'todo', 'medium', '2027-03-11', '2027-03-11 15:00:00+00', null, '2027-03-01 10:00:00+00', 0, '95000000-0000-0000-0000-000000000001', '2027-03-11'),
  -- D3 = 12 Mart, D4 = 13 Mart
  ('94000000-0000-0000-0000-000000000012', current_setting('test.a')::uuid, 'Fatura', 'todo', 'medium', '2027-03-12', '2027-03-12 12:00:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000013', current_setting('test.a')::uuid, 'Kitap', 'todo', 'low', '2027-03-13', '2027-03-13 19:30:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000019', current_setting('test.a')::uuid, 'Akşam yürüyüşü', 'todo', 'medium', '2027-03-13', '2027-03-13 15:00:00+00', null, '2027-03-01 10:00:00+00', null, '95000000-0000-0000-0000-000000000001', '2027-03-13'),
  ('94000000-0000-0000-0000-000000000014', current_setting('test.a')::uuid, 'Temizlik', 'done', 'medium', '2027-03-13', null, '2027-03-13 10:00:00+00', '2027-03-01 10:00:00+00', null, null, null),
  -- RPC testleri için ileri bir gün
  ('94000000-0000-0000-0000-000000000020', current_setting('test.a')::uuid, 'Ayar denemesi', 'todo', 'medium', '2027-03-25', '2027-03-25 09:00:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  ('94000000-0000-0000-0000-000000000022', current_setting('test.a')::uuid, 'Silinmiş', 'archived', 'medium', '2027-03-25', '2027-03-25 09:00:00+00', null, '2027-03-01 10:00:00+00', null, null, null),
  -- B: varsayılan tercihlerle açık bir görev (günü kapat kapalıyken akşam bildirimi almaz)
  ('94000000-0000-0000-0000-000000000021', current_setting('test.b')::uuid, 'B işi', 'todo', 'medium', '2027-03-12', '2027-03-12 12:00:00+00', null, '2027-03-01 10:00:00+00', null, null, null);

-- Görev başına zaman RPC'leri -----------------------------------------------------------------------------------

set role authenticated;
select results_eq(
  $$ select active, default_lead, task_lead, series_lead from public.get_task_reminder_settings(p_task_id => '94000000-0000-0000-0000-000000000002') $$,
  $$ values (true, 10::smallint, 30::smallint, null::smallint) $$,
  'task form context: notifications on, general 10, own 30'
);
select results_eq(
  $$ select task_lead, series_lead from public.get_task_reminder_settings(p_task_id => '94000000-0000-0000-0000-000000000017') $$,
  $$ values (null::smallint, 60::smallint) $$,
  'a recurring instance inherits its series lead'
);
select results_eq(
  $$ select task_lead, series_lead from public.get_task_reminder_settings(p_recurrence_id => '95000000-0000-0000-0000-000000000001') $$,
  $$ values (null::smallint, 60::smallint) $$,
  'rule form context reads the series lead'
);
select lives_ok(
  $$ select public.set_task_reminder_lead('94000000-0000-0000-0000-000000000020', 5) $$,
  'A sets a task lead'
);
select is(
  (select task_lead from public.get_task_reminder_settings(p_task_id => '94000000-0000-0000-0000-000000000020')),
  5::smallint,
  'the task lead is stored'
);
select lives_ok(
  $$ select public.set_task_reminder_lead('94000000-0000-0000-0000-000000000020', null) $$,
  'A clears the task lead (follow the general setting)'
);
select is(
  (select task_lead from public.get_task_reminder_settings(p_task_id => '94000000-0000-0000-0000-000000000020')),
  null::smallint,
  'the task lead is cleared'
);
select throws_ok(
  $$ select public.set_task_reminder_lead('94000000-0000-0000-0000-000000000020', 7) $$,
  '22023', null, 'an unknown task lead is rejected'
);
select throws_ok(
  $$ select public.set_task_reminder_lead('94000000-0000-0000-0000-000000000022', 5) $$,
  'P0002', null, 'a deleted task cannot get a lead'
);
select lives_ok(
  $$ select public.set_recurrence_reminder_lead('95000000-0000-0000-0000-000000000002', 15) $$,
  'A sets a series lead'
);
select throws_ok(
  $$ select public.set_recurrence_reminder_lead('95000000-0000-0000-0000-000000000002', 45) $$,
  '22023', null, 'an unknown series lead is rejected'
);
select set_config('request.jwt.claim.sub', current_setting('test.b'), false);
select throws_ok(
  $$ select public.set_task_reminder_lead('94000000-0000-0000-0000-000000000020', 5) $$,
  'P0002', null, 'B cannot set the lead of A''s task'
);
select throws_ok(
  $$ select public.set_recurrence_reminder_lead('95000000-0000-0000-0000-000000000002', 5) $$,
  'P0002', null, 'B cannot set the lead of A''s series'
);
select results_eq(
  $$ select task_lead, series_lead from public.get_task_reminder_settings(p_task_id => '94000000-0000-0000-0000-000000000002') $$,
  $$ values (null::smallint, null::smallint) $$,
  'B does not see A''s task lead'
);
select set_config('request.jwt.claim.sub', current_setting('test.a'), false);
reset role;
update public.notification_preferences set task_reminders = false where user_id = current_setting('test.a')::uuid;
set role authenticated;
select is(
  (select active from public.get_task_reminder_settings()),
  false,
  'the task form hides the lead choice while task reminders are off'
);
reset role;
update public.notification_preferences set task_reminders = true where user_id = current_setting('test.a')::uuid;

-- D1: önceden, saatinde ve geri düşüş ---------------------------------------------------------------------------

select is(pg_temp.tick('2027-03-10 03:45:30+00'), 0, '06:45 early reminder falls into quiet hours and is not queued');
select is(pg_temp.tick('2027-03-10 04:15:30+00'), 1, '07:15 start reminder is sent instead (the early one was impossible)');
select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000005:' || floor(extract(epoch from '2027-03-10 04:15:00+00'::timestamptz))::bigint),
  'pending',
  'the fallback is the start reminder of the quiet early task'
);
select is(pg_temp.tick('2027-03-10 05:29:30+00'), 0, 'nothing before the 30 minute lead');
select is(pg_temp.tick('2027-03-10 05:30:30+00'), 1, 'the own 30 minute lead of Dişçi is queued at 08:30');
select ok(
  (
    select facts ->> 'phase' = 'early'
      and (facts ->> 'lead')::integer = 30
      and facts ->> 'time' = '09:00'
      and scheduled_for = '2027-03-10 05:30:00+00'
      and expires_at = '2027-03-10 06:00:00+00'
    from app_private.push_deliveries
    where dedupe_key like 'task_due:94000000-0000-0000-0000-000000000002:%:early'
  ),
  'an early reminder carries its phase and lead and expires at the start time'
);
select is(pg_temp.tick('2027-03-10 05:50:30+00'), 1, 'the general 10 minute lead of Spor is queued at 08:50 (late-created task gets none)');
select is(pg_temp.tick('2027-03-10 05:51:00+00'), 0, 'early reminders are queued once');
update app_private.push_deliveries set status = 'sent', sent_at = now()
where dedupe_key like 'task_due:94000000-0000-0000-0000-000000000001:%:early';
select is(pg_temp.tick('2027-03-10 06:00:30+00'), 3, 'at 09:00: own "at start", late-created task and the undelivered early one get a start reminder');
select ok(
  not exists (
    select 1 from app_private.push_deliveries
    where task_id = '94000000-0000-0000-0000-000000000001'
      and facts ->> 'phase' = 'start'
  ),
  'a task whose early reminder was delivered gets no second reminder at start'
);
select ok(
  exists (select 1 from app_private.push_deliveries where task_id = '94000000-0000-0000-0000-000000000004' and facts ->> 'phase' = 'start')
  and exists (select 1 from app_private.push_deliveries where task_id = '94000000-0000-0000-0000-000000000003' and facts ->> 'phase' = 'start')
  and exists (select 1 from app_private.push_deliveries where task_id = '94000000-0000-0000-0000-000000000002' and facts ->> 'phase' = 'start'),
  'the start reminders belong to Toplantı (own 0), Geç eklenen and Dişçi'
);
select is(pg_temp.tick('2027-03-10 12:50:30+00'), 1, 'Saati değişen gets its own 10 minute early reminder');
select is(pg_temp.tick('2027-03-10 14:00:30+00'), 1, 'a recurring instance is reminded with its series lead (60 min)');
select is(
  (select scheduled_for from app_private.push_deliveries where task_id = '94000000-0000-0000-0000-000000000017'),
  '2027-03-10 14:00:00+00'::timestamptz,
  'the series lead puts the reminder one hour before 18:00'
);

-- Gece yarısı: 00:10 görevi (11 Mart) 30 dk önce = 10 Mart 23:40.
select is(pg_temp.tick('2027-03-10 20:40:30+00'), 0, 'quiet hours suppress the 23:40 early reminder');
update public.notification_preferences set quiet_hours = false where user_id = current_setting('test.a')::uuid;
select is(pg_temp.tick('2027-03-10 20:40:30+00'), 1, 'without quiet hours the reminder crosses midnight');
select ok(
  (
    select facts ->> 'dueDate' = '2027-03-11' and facts ->> 'time' = '00:10' and scheduled_for = '2027-03-10 20:40:00+00'
    from app_private.push_deliveries
    where task_id = '94000000-0000-0000-0000-000000000006'
  ),
  'the reminder before midnight names the next day''s task and its local start time'
);
update public.notification_preferences set quiet_hours = true where user_id = current_setting('test.a')::uuid;

-- D2: bitene kadar hatırlat ------------------------------------------------------------------------------------

update public.notification_preferences
set task_repeat = true, task_repeat_minutes = 15, task_lead_minutes = 0
where user_id = current_setting('test.a')::uuid;

select is(pg_temp.tick('2027-03-11 07:00:30+00'), 2, 'at 10:00 both tasks get their start reminder');
select is(pg_temp.tick('2027-03-11 07:15:30+00'), 2, 'at 10:15 both are reminded again');
select ok(
  (
    select facts ->> 'phase' = 'repeat'
      and (facts ->> 'repeat')::integer = 1
      and scheduled_for = '2027-03-11 07:15:00+00'
      and expires_at = '2027-03-11 07:30:00+00'
    from app_private.push_deliveries
    where dedupe_key like 'task_due:94000000-0000-0000-0000-000000000008:%:r1'
  ),
  'a repeat carries its number and expires before the next one'
);
select is(pg_temp.tick('2027-03-11 07:30:30+00'), 2, 'at 10:30 the second repeat');
update public.tasks set status = 'done', completed_at = '2027-03-11 07:35:00+00' where id = '94000000-0000-0000-0000-000000000007';
select is(pg_temp.tick('2027-03-11 07:45:30+00'), 1, 'at 10:45 only the task still open gets its third repeat');
select is(pg_temp.tick('2027-03-11 08:00:30+00'), 0, 'repeats stop after three');
select is(
  (select count(*)::integer from app_private.push_deliveries where task_id = '94000000-0000-0000-0000-000000000008'),
  4,
  'an open task is reminded at most four times (start + 3)'
);
select is(pg_temp.tick('2027-03-11 08:45:30+00'), 1, 'own 15 minute lead with repeat on: early reminder');
update app_private.push_deliveries set status = 'sent', sent_at = now()
where dedupe_key like 'task_due:94000000-0000-0000-0000-000000000011:%:early';
select is(pg_temp.tick('2027-03-11 09:00:30+00'), 1, 'with "until done" on the start reminder follows a delivered early one');
select is(pg_temp.tick('2027-03-11 15:00:30+00'), 1, 'a recurring instance with its own "at start" gets no early reminder, only the start one');
select is(pg_temp.tick('2027-03-11 19:30:30+00'), 1, '22:30 start reminder');
select is(pg_temp.tick('2027-03-11 19:45:30+00'), 1, '22:45 repeat');
select is(pg_temp.tick('2027-03-11 20:00:30+00'), 0, 'the 23:00 repeat falls into quiet hours');

-- Akşam: günü kapat ve seri uyarısı tek bildirim ------------------------------------------------------------------

update public.notification_preferences
set task_repeat = false, streak_warning = true, day_close = true, weekly_review = true
where user_id = current_setting('test.a')::uuid;

select is(pg_temp.tick('2027-03-12 18:00:30+00'), 1, 'at 21:00 one evening notification');
select is(
  (select facts from app_private.push_deliveries where dedupe_key = 'day_close:2027-03-12'),
  '{"date": "2027-03-12", "open": 1, "streak": 1}'::jsonb,
  'day close counts the open task and mentions the streak at risk'
);
select ok(
  not exists (select 1 from app_private.push_deliveries where dedupe_key = 'streak_warning:2027-03-12'),
  'no separate streak warning on the same evening'
);
select is(pg_temp.tick('2027-03-12 18:10:30+00'), 0, 'the evening notification is queued once');
select is(pg_temp.tick('2027-03-13 17:00:30+00'), 0, 'no weekly review on Saturday');
select is(pg_temp.tick('2027-03-13 18:00:30+00'), 0, 'no evening notification for later-tonight, recurring or done tasks');
select ok(
  not exists (select 1 from app_private.push_deliveries where dedupe_key = 'day_close:2027-03-13'),
  'day close ignores tasks planned after the evening time and recurring ones'
);

-- Haftalık değerlendirme (pazar 20:00) ve seri uyarısının günü kapatmayı engellemesi.
select is(pg_temp.tick('2027-03-14 17:00:30+00'), 1, 'Sunday 20:00 weekly review');
select is(
  (select facts from app_private.push_deliveries where dedupe_key = 'weekly_review:2027-03-14'),
  '{"date": "2027-03-14", "weekStart": "2027-03-08", "done": 2}'::jsonb,
  'the weekly review counts the tasks done Monday to Sunday'
);
select is(pg_temp.tick('2027-03-14 18:00:30+00'), 1, 'Sunday 21:00: streak warning (no open task to close)');
select ok(
  exists (select 1 from app_private.push_deliveries where dedupe_key = 'streak_warning:2027-03-14'),
  'the evening notification is the streak warning'
);
insert into public.tasks (id, user_id, title, status, priority, due_date, start_time, created_at)
values ('94000000-0000-0000-0000-000000000015', current_setting('test.a')::uuid, 'Sonradan', 'todo', 'medium', '2027-03-14', '2027-03-14 12:00:00+00', '2027-03-01 10:00:00+00');
select is(pg_temp.tick('2027-03-14 18:10:30+00'), 0, 'a task added later does not bring a second evening notification');

-- Su -----------------------------------------------------------------------------------------------------------

-- Günü kapat açık kalır (sonraki tick'ler akşam penceresine düşmez); gönderimde yalnız açık görev kuralıyla atlanır.
update public.notification_preferences
set streak_warning = false, weekly_review = false, water_reminder = true
where user_id = current_setting('test.a')::uuid;

select is(pg_temp.tick('2027-03-15 08:00:30+00'), 1, '11:00 water reminder with nothing logged');
select is(
  (select facts from app_private.push_deliveries where dedupe_key = 'water_reminder:2027-03-15:1100'),
  '{"date": "2027-03-15", "time": "11:00", "threshold": 667}'::jsonb,
  'the first of three times expects a third of the 2000 ml default'
);
insert into public.water_logs (user_id, logged_on, amount_ml) values (current_setting('test.a')::uuid, '2027-03-16', 700);
select is(pg_temp.tick('2027-03-16 08:00:30+00'), 0, 'on pace at 11:00: silent');
select is(pg_temp.tick('2027-03-16 12:00:30+00'), 1, 'behind at 15:00: reminded');
insert into public.nutrition_profiles (user_id, sex, birth_date, height_cm, activity_level, goal, kcal_target, protein_g_target, carbs_g_target, fat_g_target, water_ml_target)
values (current_setting('test.a')::uuid, 'male', '1990-01-01', 180, 'moderate', 'maintain', 2400, 120, 280, 80, 3000);
insert into public.water_logs (user_id, logged_on, amount_ml) values (current_setting('test.a')::uuid, '2027-03-17', 1500);
select is(pg_temp.tick('2027-03-17 08:00:30+00'), 0, 'the profile target (3000 ml) sets the pace: 1500 ml is enough at 11:00');
select is(pg_temp.tick('2027-03-17 12:00:30+00'), 1, '1500 ml is behind at 15:00');
select is(
  (select (facts ->> 'threshold')::integer from app_private.push_deliveries where dedupe_key = 'water_reminder:2027-03-17:1500'),
  2000,
  'the 15:00 share of 3000 ml is 2000 ml'
);
update public.notification_preferences
set water_reminder_times = array['23:30']::time[], quiet_hours = false
where user_id = current_setting('test.a')::uuid;
select is(pg_temp.tick('2027-03-17 20:30:30+00'), 1, '23:30 water reminder');
select is(pg_temp.tick('2027-03-17 21:05:00+00'), 0, 'after midnight yesterday''s reminder is not caught up');
update public.notification_preferences
set quiet_hours = true, meal_reminder = true
where user_id = current_setting('test.a')::uuid;

-- Öğün ---------------------------------------------------------------------------------------------------------

select is(pg_temp.tick('2027-03-18 06:30:30+00'), 1, '09:30 breakfast reminder');
insert into public.meal_entries (user_id, eaten_on, meal, name, kcal, source)
values (current_setting('test.a')::uuid, '2027-03-18', 'lunch', 'Mercimek çorbası', 180, 'manual');
select is(pg_temp.tick('2027-03-18 10:00:30+00'), 0, 'lunch already logged: no reminder');
select is(pg_temp.tick('2027-03-18 16:30:30+00'), 0, 'dinner reminders are off by default');
update public.notification_preferences set meal_dinner_time = '19:30' where user_id = current_setting('test.a')::uuid;
select is(pg_temp.tick('2027-03-18 16:31:00+00'), 1, 'dinner reminder once that meal is turned on');
select is(pg_temp.tick('2027-03-19 06:30:30+00'), 1, 'next day breakfast reminder');

-- Saati değiştirilen görev: eski önceden bildirimi yerine yeni saatinki.
update public.tasks set start_time = '2027-03-10 14:00:00+00' where id = '94000000-0000-0000-0000-000000000016';
select is(pg_temp.tick('2027-03-10 13:50:30+00'), 1, 'the moved task is reminded for its new time');

select is(
  (select count(*)::integer from app_private.push_deliveries where user_id = current_setting('test.b')::uuid),
  0,
  'a user with default preferences got no new kind of notification'
);

-- Gönderici kapısı: geçerliliğini yitirenler atlanır ----------------------------------------------------------------

update public.tasks set status = 'done', completed_at = now() where id = '94000000-0000-0000-0000-000000000003';
update public.tasks set due_date = '2027-03-11', start_time = '2027-03-11 06:00:00+00' where id = '94000000-0000-0000-0000-000000000004';
update public.tasks set status = 'done', completed_at = now() where id = '94000000-0000-0000-0000-000000000012';
insert into public.water_logs (user_id, logged_on, amount_ml) values (current_setting('test.a')::uuid, '2027-03-15', 700);
insert into public.meal_entries (user_id, eaten_on, meal, name, kcal, source)
values (current_setting('test.a')::uuid, '2027-03-18', 'dinner', 'Izgara tavuk', 450, 'manual');
update public.notification_preferences set meal_breakfast_time = null where user_id = current_setting('test.a')::uuid;

select lives_ok(
  $$ select vault.create_secret(current_setting('test.secret'), 'lumimate_push_dispatch_secret', 'test') $$,
  'test dispatch secret is stored in Vault'
);
set role anon;
do $$
begin
  perform count(*) from public.claim_push_deliveries(current_setting('test.secret'), 100);
end;
$$;
reset role;

select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000003:' || floor(extract(epoch from '2027-03-10 06:00:00+00'::timestamptz))::bigint),
  'skipped',
  'a task completed meanwhile is not reminded'
);
select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000004:' || floor(extract(epoch from '2027-03-10 06:00:00+00'::timestamptz))::bigint),
  'skipped',
  'a postponed task is not reminded for its old time'
);
select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000016:' || floor(extract(epoch from '2027-03-10 13:00:00+00'::timestamptz))::bigint || ':early'),
  'skipped',
  'the early reminder of the old time is dropped when the time changes'
);
select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000016:' || floor(extract(epoch from '2027-03-10 14:00:00+00'::timestamptz))::bigint || ':early'),
  'sending',
  'the reminder of the new time is sent'
);
select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000008:' || floor(extract(epoch from '2027-03-11 07:00:00+00'::timestamptz))::bigint || ':r1'),
  'skipped',
  'pending repeats are dropped once "until done" is turned off'
);
select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000008:' || floor(extract(epoch from '2027-03-11 07:00:00+00'::timestamptz))::bigint),
  'sending',
  'the start reminder itself is still sent'
);
select is(
  pg_temp.status_of('task_due:94000000-0000-0000-0000-000000000002:' || floor(extract(epoch from '2027-03-10 06:00:00+00'::timestamptz))::bigint || ':early'),
  'sending',
  'a valid early reminder is claimed'
);
select is(pg_temp.status_of('day_close:2027-03-12'), 'skipped', 'day close is dropped when no open task is left');
select is(pg_temp.status_of('streak_warning:2027-03-14'), 'skipped', 'the streak warning is dropped once the type is off');
select is(pg_temp.status_of('weekly_review:2027-03-14'), 'skipped', 'the weekly review is dropped once the type is off');
select is(pg_temp.status_of('water_reminder:2027-03-15:1100'), 'skipped', 'the water reminder is dropped once the share is reached');
select is(pg_temp.status_of('water_reminder:2027-03-16:1500'), 'sending', 'a water reminder still behind is sent');
select is(pg_temp.status_of('meal_reminder:2027-03-18:dinner'), 'skipped', 'the meal reminder is dropped once the meal is logged');
select is(pg_temp.status_of('meal_reminder:2027-03-19:breakfast'), 'skipped', 'the meal reminder is dropped once that meal is turned off');

-- Kuyruktaki eski biçimli görev satırı (startAt'siz) da doğrulanır.
insert into app_private.push_deliveries (subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts)
values (
  '96000000-0000-0000-0000-000000000001', current_setting('test.a')::uuid, 'task_due', 'task_due:legacy-moved',
  '94000000-0000-0000-0000-000000000016', '2027-03-10 13:00:00+00', '2027-03-10 13:30:00+00',
  '{"taskId": "94000000-0000-0000-0000-000000000016", "title": "Saati değişen", "dueDate": "2027-03-10", "time": "16:00"}'::jsonb
), (
  '96000000-0000-0000-0000-000000000001', current_setting('test.a')::uuid, 'task_due', 'task_due:legacy-valid',
  '94000000-0000-0000-0000-000000000016', '2027-03-10 14:00:00+00', '2027-03-10 14:30:00+00',
  '{"taskId": "94000000-0000-0000-0000-000000000016", "title": "Saati değişen", "dueDate": "2027-03-10", "time": "17:00"}'::jsonb
);
set role anon;
do $$
begin
  perform count(*) from public.claim_push_deliveries(current_setting('test.secret'), 100);
end;
$$;
reset role;
select ok(
  pg_temp.status_of('task_due:legacy-moved') = 'skipped' and pg_temp.status_of('task_due:legacy-valid') = 'sending',
  'rows queued before the migration are checked against their scheduled start'
);

select * from finish();

rollback;
