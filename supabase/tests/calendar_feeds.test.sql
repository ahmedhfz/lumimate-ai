-- Takvim adresi (gizli iCalendar beslemesi): yetkiler, belirteç üretimi/özeti, yönetim (oku, yenile, kapat), belirteçle
-- görev okuma (alanlar, aralık, sahiplik), geçersiz belirteçler, hız sınırı ve son okunma.
-- Dosya tek transaction'dır ve sonunda geri alınır; now() bütün dosyada aynıdır, hız sınırı pencereleri kaymaz.

begin;

create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(59);

do $$
declare
  test_user uuid;
begin
  foreach test_user in array array[
    '91000000-0000-0000-0000-000000000001'::uuid,
    '91000000-0000-0000-0000-000000000002'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@feed.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('test.a', '91000000-0000-0000-0000-000000000001', false);
  perform set_config('test.b', '91000000-0000-0000-0000-000000000002', false);
  perform set_config('test.today', (now() at time zone 'Europe/Istanbul')::date::text, false);
  perform set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', false);
end;
$$;

-- Yetkiler ----------------------------------------------------------------------------------------------------------

select ok(
  not has_table_privilege('anon', 'app_private.calendar_feeds', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and not has_table_privilege('authenticated', 'app_private.calendar_feeds', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and not has_table_privilege('service_role', 'app_private.calendar_feeds', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'API roles have no privilege on the feed table'
);
select ok(
  has_function_privilege('authenticated', 'public.create_calendar_feed()', 'execute')
  and has_function_privilege('authenticated', 'public.get_calendar_feed()', 'execute')
  and has_function_privilege('authenticated', 'public.delete_calendar_feed()', 'execute'),
  'authenticated can manage its feed'
);
select ok(
  not has_function_privilege('anon', 'public.create_calendar_feed()', 'execute')
  and not has_function_privilege('anon', 'public.get_calendar_feed()', 'execute')
  and not has_function_privilege('anon', 'public.delete_calendar_feed()', 'execute')
  and not has_function_privilege('anon', 'app_private.create_calendar_feed()', 'execute')
  and not has_function_privilege('service_role', 'public.create_calendar_feed()', 'execute'),
  'anon and service_role cannot manage feeds'
);
select ok(
  has_function_privilege('anon', 'public.calendar_feed_events(text)', 'execute')
  and has_function_privilege('anon', 'app_api.calendar_feed_events(text)', 'execute'),
  'anon can read a feed with a token'
);
select ok(
  not has_function_privilege('authenticated', 'public.calendar_feed_events(text)', 'execute')
  and not has_function_privilege('service_role', 'public.calendar_feed_events(text)', 'execute')
  and not has_function_privilege('authenticated', 'app_api.calendar_feed_events(text)', 'execute')
  and not has_function_privilege('service_role', 'app_api.calendar_feed_events(text)', 'execute'),
  'only anon reaches the feed function'
);
select ok(
  not has_function_privilege('anon', 'app_private.new_calendar_feed_token()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.new_calendar_feed_token()', 'execute')
  and not has_function_privilege('service_role', 'app_private.new_calendar_feed_token()', 'execute'),
  'the token generator is closed to API roles'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where (
        (proc.pronamespace = 'app_private'::regnamespace and proc.proname in ('create_calendar_feed', 'get_calendar_feed', 'delete_calendar_feed'))
        or (proc.pronamespace = 'app_api'::regnamespace and proc.proname = 'calendar_feed_events')
      )
      and proc.prosecdef
      and array_to_string(proc.proconfig, ',') like 'search_path=pg_catalog, public, app_private%'
  ),
  4,
  'feed management and read bodies are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('create_calendar_feed', 'get_calendar_feed', 'delete_calendar_feed', 'calendar_feed_events')
      and not proc.prosecdef
  ),
  4,
  'public wrappers are security invoker'
);

set role anon;
select throws_ok($$ select * from app_private.calendar_feeds $$, '42501', null, 'anon cannot read the feed table');
select throws_ok($$ select * from public.create_calendar_feed() $$, '42501', null, 'anon cannot create a feed');
reset role;

set role authenticated;
select throws_ok($$ select * from app_private.calendar_feeds $$, '42501', null, 'authenticated cannot read the feed table directly');
select throws_ok(
  $$ select * from public.calendar_feed_events('lmc_' || repeat('A', 43)) $$,
  '42501',
  null,
  'a signed-in session cannot call the feed function'
);
select is((select count(*)::integer from public.get_calendar_feed()), 0, 'a new user has no feed');
select is(public.delete_calendar_feed(), false, 'closing a missing feed is a no-op');
reset role;

-- Üretim ------------------------------------------------------------------------------------------------------------

set role authenticated;
do $$
declare
  created record;
begin
  select * into created from public.create_calendar_feed();
  perform set_config('test.token_a', created.token, false);
  perform set_config('test.token_a_prefix', created.token_prefix, false);
  perform set_config('test.token_a_replaced', created.replaced::text, false);
end;
$$;
reset role;

select matches(current_setting('test.token_a'), '^lmc_[A-Za-z0-9_-]{43}$', 'the token is lmc_ + 43 base64url characters (256 bits)');
select is(current_setting('test.token_a_prefix'), left(current_setting('test.token_a'), 12), 'the prefix is the first 12 characters');
select is(current_setting('test.token_a_replaced'), 'false', 'the first feed replaces nothing');
select is(
  (select token_hash from app_private.calendar_feeds where user_id = current_setting('test.a')::uuid),
  sha256(convert_to(current_setting('test.token_a'), 'UTF8')),
  'only the SHA-256 digest of the token is stored'
);
select is(
  (
    select count(*)::integer
    from app_private.calendar_feeds feed
    where row_to_json(feed)::text like '%' || substring(current_setting('test.token_a') from 13) || '%'
  ),
  0,
  'the secret part of the token is not stored in any column'
);

set role authenticated;
select is(
  (select token_prefix || '|' || (last_fetched_at is null) from public.get_calendar_feed()),
  current_setting('test.token_a_prefix') || '|true',
  'the owner sees the prefix and an unread feed'
);
reset role;

select ok(
  not exists (
    select 1
    from pg_proc proc
    cross join lateral unnest(proc.proargnames) as argument(name)
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname = 'get_calendar_feed'
      and argument.name in ('token', 'token_hash')
  ),
  'reading the feed returns neither the token nor its digest'
);

-- Başka kullanıcı: göremez; kendi adresi ayrıdır.
do $$
begin
  perform set_config('request.jwt.claim.sub', current_setting('test.b'), false);
end;
$$;
set role authenticated;
select is((select count(*)::integer from public.get_calendar_feed()), 0, 'another user sees no feed');
select is(public.delete_calendar_feed(), false, 'another user cannot close the feed');
do $$
begin
  perform set_config('test.token_b', (select token from public.create_calendar_feed()), false);
end;
$$;
reset role;

select ok(
  exists (select 1 from app_private.calendar_feeds where user_id = current_setting('test.a')::uuid),
  'the owner''s feed survives the foreign close attempt'
);

do $$
begin
  perform set_config('request.jwt.claim.sub', current_setting('test.a'), false);
end;
$$;

-- Görevler ----------------------------------------------------------------------------------------------------------

insert into public.tasks (id, user_id, title, description, status, priority, due_date, start_time, end_time, completed_at)
values
  ('91a00000-0000-4000-8000-000000000001', current_setting('test.a')::uuid, 'Dişçi; randevu, "özel"', 'GİZLİ AÇIKLAMA', 'todo', 'high',
    current_setting('test.today')::date + 1,
    ((current_setting('test.today')::date + 1) + time '15:00') at time zone 'Europe/Istanbul',
    ((current_setting('test.today')::date + 1) + time '16:30') at time zone 'Europe/Istanbul',
    null),
  ('91a00000-0000-4000-8000-000000000002', current_setting('test.a')::uuid, 'Saatsiz', null, 'todo', 'medium',
    current_setting('test.today')::date, null, null, null),
  ('91a00000-0000-4000-8000-000000000003', current_setting('test.a')::uuid, 'Bitti', null, 'done', 'medium',
    current_setting('test.today')::date - 1, null, null, now()),
  ('91a00000-0000-4000-8000-000000000004', current_setting('test.a')::uuid, 'Silindi', null, 'archived', 'medium',
    current_setting('test.today')::date, null, null, null),
  ('91a00000-0000-4000-8000-000000000005', current_setting('test.a')::uuid, 'Otuz gün önce', null, 'todo', 'medium',
    current_setting('test.today')::date - 30, null, null, null),
  ('91a00000-0000-4000-8000-000000000006', current_setting('test.a')::uuid, 'Otuz bir gün önce', null, 'todo', 'medium',
    current_setting('test.today')::date - 31, null, null, null),
  ('91a00000-0000-4000-8000-000000000007', current_setting('test.a')::uuid, 'Bir yıl sonra', null, 'todo', 'medium',
    current_setting('test.today')::date + 365, null, null, null),
  ('91a00000-0000-4000-8000-000000000008', current_setting('test.a')::uuid, 'Çok uzak', null, 'todo', 'medium',
    current_setting('test.today')::date + 366, null, null, null),
  ('91a00000-0000-4000-8000-000000000009', current_setting('test.a')::uuid, 'Tarihsiz', null, 'todo', 'medium',
    null, null, null, null),
  ('91a00000-0000-4000-8000-00000000000b', current_setting('test.b')::uuid, 'B görevi', null, 'todo', 'medium',
    current_setting('test.today')::date, null, null, null);

set role anon;
select is(
  (select array_agg(task_title order by task_title) from public.calendar_feed_events(current_setting('test.token_a'))),
  array['Bir yıl sonra', 'Bitti', 'Dişçi; randevu, "özel"', 'Otuz gün önce', 'Saatsiz']::text[],
  'the feed returns the owner''s non-deleted tasks from 30 days back to 365 days ahead'
);
select is(
  (
    select task_status || '|' || task_date || '|' || task_start || '|' || task_end
    from public.calendar_feed_events(current_setting('test.token_a'))
    where task_id = '91a00000-0000-4000-8000-000000000001'
  ),
  'todo|' || (current_setting('test.today')::date + 1) || '|'
    || (((current_setting('test.today')::date + 1) + time '15:00') at time zone 'Europe/Istanbul') || '|'
    || (((current_setting('test.today')::date + 1) + time '16:30') at time zone 'Europe/Istanbul'),
  'timed tasks keep their stored start and end'
);
select is(
  (
    select task_status || '|' || (task_completed_at is not null)
    from public.calendar_feed_events(current_setting('test.token_a'))
    where task_id = '91a00000-0000-4000-8000-000000000003'
  ),
  'done|true',
  'completed tasks are returned with their status'
);
select is(
  (select array_agg(task_title) from public.calendar_feed_events(current_setting('test.token_b'))),
  array['B görevi']::text[],
  'another user''s token returns only that user''s tasks'
);
reset role;

select ok(
  not exists (
    select 1
    from pg_proc proc
    cross join lateral unnest(proc.proargnames) as argument(name)
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname = 'calendar_feed_events'
      and argument.name in ('description', 'task_description', 'priority', 'task_priority', 'category', 'user_id', 'task_user_id')
  ),
  'the feed does not return the description, priority, category or owner'
);
select ok(
  (select last_fetched_at = now() from app_private.calendar_feeds where user_id = current_setting('test.a')::uuid),
  'a successful read records the last fetch'
);
select is(
  (select minute_hits || '|' || day_hits from app_private.calendar_feeds where user_id = current_setting('test.a')::uuid),
  '3|3',
  'every successful read is counted'
);

set role authenticated;
select ok(
  (select last_fetched_at is not null from public.get_calendar_feed()),
  'the owner sees the last fetch time'
);
reset role;

-- Sınırda 2000 görev: en yakın günler kalır.
insert into public.tasks (user_id, title, status, priority, due_date)
select current_setting('test.a')::uuid, 'Toplu ' || n, 'todo', 'low', current_setting('test.today')::date + 2 + (n % 360)
from generate_series(1, 2100) as n;

set role anon;
select is(
  (select count(*)::integer from public.calendar_feed_events(current_setting('test.token_a'))),
  2000,
  'the feed is capped at 2000 tasks'
);
select is(
  (
    select count(*)::integer
    from public.calendar_feed_events(current_setting('test.token_a'))
    where task_id in ('91a00000-0000-4000-8000-000000000001', '91a00000-0000-4000-8000-000000000002', '91a00000-0000-4000-8000-000000000003')
  ),
  3,
  'the cap keeps the nearest days'
);
reset role;

delete from public.tasks where user_id = current_setting('test.a')::uuid and title like 'Toplu %';
update app_private.calendar_feeds set minute_hits = 0 where user_id = current_setting('test.a')::uuid;

-- Geçersiz belirteçler -----------------------------------------------------------------------------------------------

set role anon;
select throws_ok($$ select * from public.calendar_feed_events(null) $$, '42501', null, 'a missing token is rejected');
select throws_ok($$ select * from public.calendar_feed_events('lmc_kisa') $$, '42501', null, 'a malformed token is rejected');
select throws_ok(
  $$ select * from public.calendar_feed_events('lm_' || substring(current_setting('test.token_a') from 5)) $$,
  '42501', null, 'a token with another prefix is rejected'
);
select throws_ok(
  $$ select * from public.calendar_feed_events('lmc_' || repeat('Z', 43)) $$,
  '42501', null, 'a well-formed unknown token is rejected'
);
select throws_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.token_a') || '.ics') $$,
  '42501', null, 'the database accepts the bare token only'
);
reset role;

do $$
begin
  perform set_config(
    'test.digest_token',
    'lmc_' || rtrim(translate(encode((select token_hash from app_private.calendar_feeds where user_id = current_setting('test.a')::uuid), 'base64'), '+/', '-_'), '='),
    false
  );
end;
$$;

set role anon;
select throws_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.digest_token')) $$,
  '42501', null, 'the stored digest in token form is not a credential'
);
reset role;

-- Bir kişisel API anahtarı takvim belirteci yerine geçmez (ayrı biçim, ayrı tablo).
set role authenticated;
do $$
begin
  perform set_config('test.api_key', (select key from public.create_personal_api_key('Takvim testi')), false);
end;
$$;
reset role;

set role anon;
select throws_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.api_key')) $$,
  '42501', null, 'a personal API key is not a feed token'
);
reset role;

-- Hız sınırı --------------------------------------------------------------------------------------------------------

update app_private.calendar_feeds set minute_hits = 9 where user_id = current_setting('test.a')::uuid;

set role anon;
select lives_ok($$ select * from public.calendar_feed_events(current_setting('test.token_a')) $$, 'the tenth read in a minute is accepted');
select throws_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.token_a')) $$,
  '54000', null, 'the eleventh read in a minute is rate limited'
);
select lives_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.token_b')) $$,
  'another user''s feed is not affected by the limit'
);
reset role;

select is(
  (select minute_hits from app_private.calendar_feeds where user_id = current_setting('test.a')::uuid),
  10,
  'rejected reads are not counted'
);

update app_private.calendar_feeds
set minute_window_start = minute_window_start - interval '1 minute', day_hits = 999
where user_id = current_setting('test.a')::uuid;

set role anon;
select lives_ok($$ select * from public.calendar_feed_events(current_setting('test.token_a')) $$, 'a new minute window accepts reads (1000th of the day)');
select throws_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.token_a')) $$,
  '54000', null, 'the 1001st read of the day is rate limited'
);
reset role;

select is(
  (select minute_hits from app_private.calendar_feeds where user_id = current_setting('test.a')::uuid),
  1,
  'the minute counter restarted in the new window'
);

update app_private.calendar_feeds
set day_window_start = day_window_start - interval '1 day'
where user_id = current_setting('test.a')::uuid;

set role anon;
select lives_ok($$ select * from public.calendar_feed_events(current_setting('test.token_a')) $$, 'a new day window accepts reads');
reset role;

-- Yenileme: eski belirteç hemen çalışmaz ---------------------------------------------------------------------------

set role authenticated;
do $$
declare
  created record;
begin
  select * into created from public.create_calendar_feed();
  perform set_config('test.token_a2', created.token, false);
  perform set_config('test.token_a2_replaced', created.replaced::text, false);
end;
$$;
select is((select count(*)::integer from public.get_calendar_feed()), 1, 'the user still has one feed after renewing');
select ok(
  (select last_fetched_at is null and token_prefix = left(current_setting('test.token_a2'), 12) from public.get_calendar_feed()),
  'renewing resets the last fetch and shows the new prefix'
);
reset role;

select isnt(current_setting('test.token_a2'), current_setting('test.token_a'), 'renewing creates a different token');
select is(current_setting('test.token_a2_replaced'), 'true', 'renewing reports the replaced feed');

set role anon;
select throws_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.token_a')) $$,
  '42501', null, 'the old token stops working after renewing'
);
select lives_ok($$ select * from public.calendar_feed_events(current_setting('test.token_a2')) $$, 'the new token works');
reset role;

-- Kapatma -----------------------------------------------------------------------------------------------------------

set role authenticated;
select is(public.delete_calendar_feed(), true, 'the owner closes the feed');
select is((select count(*)::integer from public.get_calendar_feed()), 0, 'a closed feed is gone');
reset role;

set role anon;
select throws_ok(
  $$ select * from public.calendar_feed_events(current_setting('test.token_a2')) $$,
  '42501', null, 'a closed feed cannot be read'
);
reset role;

-- Silinen kullanıcının adresi gider.
delete from auth.users where id = current_setting('test.b')::uuid;
select ok(
  not exists (select 1 from app_private.calendar_feeds where user_id = current_setting('test.b')::uuid),
  'deleting the user removes its feed'
);

select * from finish();

rollback;
