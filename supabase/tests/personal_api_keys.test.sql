-- Kişisel API anahtarları ve yakalama uçları: yetkiler, anahtar üretimi/özeti, yönetim (liste, iptal, tavanlar),
-- anahtarla görev/su ekleme, istek kimliği, hız sınırı ve son kullanım.
-- Dosya tek transaction'dır ve sonunda geri alınır; now() bütün dosyada aynıdır, hız sınırı pencereleri kaymaz.

begin;

create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(94);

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
        'authenticated', 'authenticated', test_user::text || '@api.example.invalid', '', now(),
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
  perform set_config('test.today', (now() at time zone 'Europe/Istanbul')::date::text, false);
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000001', false);
end;
$$;

-- Yetkiler ----------------------------------------------------------------------------------------------------------

select ok(
  not has_table_privilege('anon', 'app_private.personal_api_keys', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and not has_table_privilege('authenticated', 'app_private.personal_api_keys', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and not has_table_privilege('service_role', 'app_private.personal_api_keys', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and not has_table_privilege('anon', 'app_private.personal_api_rate_limits', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and not has_table_privilege('authenticated', 'app_private.personal_api_rate_limits', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and not has_table_privilege('service_role', 'app_private.personal_api_rate_limits', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'API roles have no privilege on the key and rate limit tables'
);
select ok(
  has_function_privilege('authenticated', 'public.create_personal_api_key(text)', 'execute')
  and has_function_privilege('authenticated', 'public.list_personal_api_keys()', 'execute')
  and has_function_privilege('authenticated', 'public.revoke_personal_api_key(uuid)', 'execute'),
  'authenticated can manage its keys'
);
select ok(
  not has_function_privilege('anon', 'public.create_personal_api_key(text)', 'execute')
  and not has_function_privilege('anon', 'public.list_personal_api_keys()', 'execute')
  and not has_function_privilege('anon', 'public.revoke_personal_api_key(uuid)', 'execute')
  and not has_function_privilege('anon', 'app_private.create_personal_api_key(text)', 'execute'),
  'anon cannot manage keys'
);
select ok(
  has_function_privilege('anon', 'public.personal_api_create_task(text,text,date,time,time,text)', 'execute')
  and has_function_privilege('anon', 'public.personal_api_add_water(text,integer,text)', 'execute')
  and has_function_privilege('anon', 'app_api.create_task(text,text,date,time,time,text)', 'execute')
  and has_function_privilege('anon', 'app_api.add_water(text,integer,text)', 'execute')
  and has_schema_privilege('anon', 'app_api', 'usage'),
  'anon can call the two capture functions'
);
select ok(
  not has_function_privilege('authenticated', 'public.personal_api_create_task(text,text,date,time,time,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.personal_api_add_water(text,integer,text)', 'execute')
  and not has_function_privilege('service_role', 'public.personal_api_create_task(text,text,date,time,time,text)', 'execute')
  and not has_function_privilege('service_role', 'public.personal_api_add_water(text,integer,text)', 'execute')
  and not has_schema_privilege('authenticated', 'app_api', 'usage'),
  'only anon reaches the capture functions'
);
select ok(
  not has_function_privilege('anon', 'app_private.create_task_with_id_for_user(uuid,uuid,text,text,text,text,text,date,time,time)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.create_task_with_id_for_user(uuid,uuid,text,text,text,text,text,date,time,time)', 'execute')
  and not has_function_privilege('service_role', 'app_private.create_task_with_id_for_user(uuid,uuid,text,text,text,text,text,date,time,time)', 'execute')
  and not has_function_privilege('anon', 'app_private.add_water_log_with_id_for_user(uuid,uuid,date,integer)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.add_water_log_with_id_for_user(uuid,uuid,date,integer)', 'execute')
  and not has_function_privilege('service_role', 'app_private.add_water_log_with_id_for_user(uuid,uuid,date,integer)', 'execute'),
  'user-parameter write cores are closed to every API role'
);
select ok(
  not has_function_privilege('authenticated', 'app_private.personal_api_authenticate(text)', 'execute')
  and not has_function_privilege('anon', 'app_private.personal_api_authenticate(text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.new_personal_api_key()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.personal_api_key_digest(text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.personal_api_request_id(bytea,text,text)', 'execute'),
  'key helpers are closed to API roles'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where (
        (proc.pronamespace = 'app_private'::regnamespace and proc.proname in ('create_personal_api_key', 'list_personal_api_keys', 'revoke_personal_api_key'))
        or (proc.pronamespace = 'app_api'::regnamespace and proc.proname in ('create_task', 'add_water'))
      )
      and proc.prosecdef
      and array_to_string(proc.proconfig, ',') like 'search_path=pg_catalog, public, app_private%'
  ),
  5,
  'key management and capture bodies are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('create_personal_api_key', 'list_personal_api_keys', 'revoke_personal_api_key', 'personal_api_create_task', 'personal_api_add_water')
      and not proc.prosecdef
  ),
  5,
  'public wrappers are security invoker'
);
select is(
  (
    select count(*)::integer
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('create_task_with_id_for_user', 'add_water_log_with_id_for_user', 'personal_api_authenticate')
      and not proc.prosecdef
      and proc.proconfig is not null
  ),
  3,
  'internal cores are invoker functions with a fixed search_path'
);

set role anon;
select throws_ok(
  $$ select * from app_private.personal_api_keys $$,
  '42501',
  null,
  'anon cannot read the key table'
);
select throws_ok(
  $$ select * from public.create_personal_api_key('Anon') $$,
  '42501',
  null,
  'anon cannot create a key'
);
reset role;

set role authenticated;
select throws_ok(
  $$ select * from app_private.personal_api_keys $$,
  '42501',
  null,
  'authenticated cannot read the key table directly'
);
select throws_ok(
  $$ select app_private.create_task_with_id_for_user(current_setting('test.b')::uuid, gen_random_uuid(), 'X', null, 'İş', 'blue', 'medium', current_date, null, null) $$,
  '42501',
  null,
  'authenticated cannot call the task core for another user'
);
select throws_ok(
  $$ select * from public.personal_api_add_water('lm_' || repeat('A', 43), 250) $$,
  '42501',
  null,
  'a signed-in session cannot call the capture functions'
);
reset role;

-- Anahtar üretimi ---------------------------------------------------------------------------------------------------

set role authenticated;
do $$
declare
  created record;
begin
  select * into created from public.create_personal_api_key(E'  Telefon \t kısayolu  ');
  perform set_config('test.key_a', created.key, false);
  perform set_config('test.key_a_id', created.id::text, false);
  perform set_config('test.key_a_prefix', created.key_prefix, false);
  perform set_config('test.key_a_name', created.name, false);
end;
$$;
reset role;

select matches(current_setting('test.key_a'), '^lm_[A-Za-z0-9_-]{43}$', 'the key is lm_ + 43 base64url characters (256 bits)');
select is(current_setting('test.key_a_prefix'), left(current_setting('test.key_a'), 11), 'the prefix is the first 11 characters');
select is(current_setting('test.key_a_name'), 'Telefon kısayolu', 'the name is trimmed and whitespace is collapsed');
select is(
  (select key_hash from app_private.personal_api_keys where id = current_setting('test.key_a_id')::uuid),
  sha256(convert_to(current_setting('test.key_a'), 'UTF8')),
  'only the SHA-256 digest of the key is stored'
);
select is(
  (
    select count(*)::integer
    from app_private.personal_api_keys api_key
    where row_to_json(api_key)::text like '%' || substring(current_setting('test.key_a') from 12) || '%'
  ),
  0,
  'the secret part of the key is not stored in any column'
);
select is(
  (select user_id || '|' || (last_used_at is null) || '|' || (revoked_at is null) from app_private.personal_api_keys where id = current_setting('test.key_a_id')::uuid),
  current_setting('test.a') || '|true|true',
  'the new key belongs to the caller, unused and active'
);

set role authenticated;
select isnt(
  (select key from public.create_personal_api_key('İkinci')),
  current_setting('test.key_a'),
  'a second key is different'
);
select throws_ok($$ select * from public.create_personal_api_key('   ') $$, '22023', null, 'an empty name is rejected');
select throws_ok($$ select * from public.create_personal_api_key(repeat('a', 41)) $$, '22023', null, 'a 41-character name is rejected');
select lives_ok($$ select * from public.create_personal_api_key(repeat('a', 40)) $$, 'a 40-character name is accepted');
select throws_ok($$ select * from public.create_personal_api_key(E'ad\u0001x') $$, '22023', null, 'a control character in the name is rejected');
select throws_ok($$ select * from public.create_personal_api_key(null) $$, '22023', null, 'a null name is rejected');
select lives_ok($$ select * from public.create_personal_api_key('Dördüncü') $$, 'the fourth key is created');
select lives_ok($$ select * from public.create_personal_api_key('Beşinci') $$, 'the fifth active key is created');
select throws_ok($$ select * from public.create_personal_api_key('Altıncı') $$, '54000', null, 'a sixth active key is rejected');

select is((select count(*)::integer from public.list_personal_api_keys()), 5, 'the owner lists five active keys');
reset role;

select ok(
  not exists (
    select 1
    from pg_proc proc
    cross join lateral unnest(proc.proargnames) as argument(name)
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname = 'list_personal_api_keys'
      and argument.name in ('key', 'key_hash')
  ),
  'the list returns neither the key nor its digest'
);

-- Başka kullanıcı: göremez, iptal edemez.
do $$
begin
  perform set_config('request.jwt.claim.sub', current_setting('test.b'), false);
end;
$$;
set role authenticated;
select is((select count(*)::integer from public.list_personal_api_keys()), 0, 'another user sees none of the keys');
select throws_ok(
  $$ select public.revoke_personal_api_key(current_setting('test.key_a_id')::uuid) $$,
  'P0002',
  null,
  'another user cannot revoke the key'
);
do $$
declare
  created record;
begin
  select * into created from public.create_personal_api_key('B telefonu');
  perform set_config('test.key_b', created.key, false);
end;
$$;
reset role;

select ok(
  (select revoked_at is null from app_private.personal_api_keys where id = current_setting('test.key_a_id')::uuid),
  'the owner''s key is still active after the foreign revoke attempt'
);

-- İptal ve günlük üretim tavanı.
do $$
begin
  perform set_config('request.jwt.claim.sub', current_setting('test.a'), false);
end;
$$;
set role authenticated;
do $$
declare
  key_id uuid;
begin
  -- İlk anahtar dışındaki dört etkin anahtar iptal edilir, dört yeni üretilir ve onlar da iptal edilir (9 üretim).
  for key_id in
    select listed.id from public.list_personal_api_keys() listed
    where listed.id <> current_setting('test.key_a_id')::uuid and listed.revoked_at is null
  loop
    perform public.revoke_personal_api_key(key_id);
  end loop;

  for i in 1..4 loop
    perform public.create_personal_api_key('Geçici ' || i);
  end loop;

  for key_id in
    select listed.id from public.list_personal_api_keys() listed
    where listed.id <> current_setting('test.key_a_id')::uuid and listed.revoked_at is null
  loop
    perform public.revoke_personal_api_key(key_id);
  end loop;
end;
$$;
select lives_ok($$ select * from public.create_personal_api_key('Onuncu') $$, 'the tenth key of the day is created');
select throws_ok($$ select * from public.create_personal_api_key('On birinci') $$, '54000', null, 'an eleventh key within 24 hours is rejected');
select is(
  (select count(*) || '|' || count(*) filter (where revoked_at is null) from public.list_personal_api_keys()),
  '10|2',
  'active keys are listed with the recently revoked ones'
);
select is(
  (select bool_and(revoked_at is null) from (select revoked_at from public.list_personal_api_keys() limit 2) first_rows),
  true,
  'active keys come first'
);
select throws_ok(
  $$ select public.revoke_personal_api_key('9c000000-0000-4000-8000-000000000000') $$,
  'P0002',
  null,
  'revoking an unknown key returns not found'
);
reset role;

-- Anahtarla su ------------------------------------------------------------------------------------------------------

set role anon;
select is(
  (select added_ml || '|' || water_date || '|' || day_total_ml || '|' || replayed from public.personal_api_add_water(current_setting('test.key_a'), 250)),
  '250|' || current_setting('test.today') || '|250|false',
  'a valid key adds water for today'
);
reset role;

select is(
  (select count(*)::integer from public.water_logs where user_id = current_setting('test.a')::uuid and amount_ml = 250),
  1,
  'the water log belongs to the key owner'
);
select ok(
  (select last_used_at = now() from app_private.personal_api_keys where id = current_setting('test.key_a_id')::uuid),
  'a successful call records the last use'
);

set role anon;
select lives_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 1) $$, 'one millilitre is accepted');
select lives_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 2000) $$, '2000 ml is accepted');
select throws_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 0) $$, '22023', null, 'zero ml is rejected');
select throws_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 2001) $$, '22023', null, '2001 ml is rejected');
select throws_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), null) $$, '22023', null, 'a missing amount is rejected');

select is(
  (select water_log_id from public.personal_api_add_water(current_setting('test.key_a'), 300, 'tap-0001-aaaa')),
  (select water_log_id from public.personal_api_add_water(current_setting('test.key_a'), 500, 'tap-0001-aaaa')),
  'the same idempotency key returns the same water log'
);
select is(
  (select added_ml || '|' || replayed from public.personal_api_add_water(current_setting('test.key_a'), 700, 'tap-0001-aaaa')),
  '300|true',
  'a replay keeps the first amount and reports it'
);
select throws_ok(
  $$ select * from public.personal_api_add_water(current_setting('test.key_a'), 250, 'short') $$,
  '22023',
  null,
  'a too short idempotency key is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_add_water(current_setting('test.key_a'), 250, 'boşluk var ama uzun') $$,
  '22023',
  null,
  'an idempotency key with invalid characters is rejected'
);
reset role;

select is(
  (select count(*)::integer from public.water_logs where user_id = current_setting('test.a')::uuid and amount_ml = 300),
  1,
  'three calls with one idempotency key write one log'
);
select is(
  (select sum(amount_ml)::integer from public.water_logs where user_id = current_setting('test.a')::uuid),
  250 + 1 + 2000 + 300,
  'only accepted calls are written'
);

-- Anahtarla görev ---------------------------------------------------------------------------------------------------

delete from app_private.personal_api_rate_limits where user_id = current_setting('test.a')::uuid;

-- Kullanıcının "İş" etiketi yeşil: API görevi rengi korur.
set role authenticated;
select lives_ok(
  $$ select public.create_task_with_label('Etiket', null, 'İş', 'green', 'medium', current_date, null, null) $$,
  'the owner has a green İş label'
);
reset role;

set role anon;
select is(
  (
    select task_title || '|' || task_date || '|' || task_start || '|' || task_end || '|' || replayed
    from public.personal_api_create_task(current_setting('test.key_a'), '  Dişçi   randevusu ', current_setting('test.today')::date + 1, '15:00', '16:00')
  ),
  'Dişçi randevusu|' || (current_setting('test.today')::date + 1) || '|15:00|16:00|false',
  'a valid key creates a task'
);
reset role;

select is(
  (
    select task.user_id || '|' || task.status || '|' || task.priority || '|' || task.source || '|' || label.name || '|' || label.color
    from public.tasks task
    join public.task_label_links link on link.task_id = task.id and link.user_id = task.user_id
    join public.task_labels label on label.id = link.label_id and label.user_id = link.user_id
    where task.title = 'Dişçi randevusu'
  ),
  current_setting('test.a') || '|todo|medium|manual|İş|green',
  'the task belongs to the owner, uses the default category and keeps the label colour'
);
select is(
  (select start_time from public.tasks where title = 'Dişçi randevusu'),
  ((current_setting('test.today')::date + 1) + time '15:00') at time zone 'Europe/Istanbul',
  'the start time is stored in Istanbul time like the app'
);

set role anon;
select is(
  (select task_start is null and task_end is null from public.personal_api_create_task(current_setting('test.key_a'), 'Süt al', current_setting('test.today')::date)),
  true,
  'a task without time is created without times'
);
select is(
  (select task_id from public.personal_api_create_task(current_setting('test.key_a'), 'Fatura', current_setting('test.today')::date, null, null, 'task-req-0001')),
  (select task_id from public.personal_api_create_task(current_setting('test.key_a'), 'Fatura', current_setting('test.today')::date, null, null, 'task-req-0001')),
  'the same idempotency key returns the same task'
);
select is(
  (select replayed from public.personal_api_create_task(current_setting('test.key_a'), 'Başka', current_setting('test.today')::date, null, null, 'task-req-0001')),
  true,
  'a task replay is reported'
);
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), '   ', current_date) $$,
  '22023', null, 'an empty title is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), repeat('a', 201), current_date) $$,
  '22023', null, 'a 201-character title is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), 'Saat', current_date, null, '10:00') $$,
  '22023', null, 'an end time without a start time is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), 'Saat', current_date, '10:00', '10:00') $$,
  '22023', null, 'an end time equal to the start time is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), 'Uzak', current_date + 4000) $$,
  '22023', null, 'a date too far in the future is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), 'Tarihsiz', null) $$,
  '22023', null, 'a missing date is rejected'
);
reset role;

select is(
  (select count(*)::integer from public.tasks where user_id = current_setting('test.a')::uuid and title = 'Fatura'),
  1,
  'three task calls with one idempotency key write one task'
);
select is(
  (select count(*)::integer from public.tasks where user_id = current_setting('test.a')::uuid and title = repeat('a', 200)),
  0,
  'rejected tasks are not written'
);

-- Geçersiz anahtarlar ------------------------------------------------------------------------------------------------

set role anon;
select throws_ok($$ select * from public.personal_api_add_water(null, 250) $$, '42501', null, 'a missing key is rejected');
select throws_ok($$ select * from public.personal_api_add_water('lm_kisa', 250) $$, '42501', null, 'a malformed key is rejected');
select throws_ok(
  $$ select * from public.personal_api_add_water('xx_' || substring(current_setting('test.key_a') from 4), 250) $$,
  '42501', null, 'a key with a different prefix is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_add_water('lm_' || repeat('Z', 43), 250) $$,
  '42501', null, 'a well-formed unknown key is rejected'
);
select throws_ok(
  $$ select * from public.personal_api_add_water(current_setting('test.key_a') || ' ', 250) $$,
  '42501', null, 'a key with trailing whitespace is rejected'
);
reset role;

do $$
begin
  perform set_config(
    'test.digest_hex',
    (select encode(key_hash, 'hex') from app_private.personal_api_keys where id = current_setting('test.key_a_id')::uuid),
    false
  );
  perform set_config(
    'test.digest_key',
    'lm_' || rtrim(translate(encode((select key_hash from app_private.personal_api_keys where id = current_setting('test.key_a_id')::uuid), 'base64'), '+/', '-_'), '='),
    false
  );
end;
$$;

set role anon;
select throws_ok(
  $$ select * from public.personal_api_add_water(current_setting('test.digest_hex'), 250) $$,
  '42501', null, 'the stored digest (hex) is not a credential'
);
select throws_ok(
  $$ select * from public.personal_api_add_water(current_setting('test.digest_key'), 250) $$,
  '42501', null, 'the stored digest in key form is not a credential'
);
reset role;

-- Hız sınırı (kullanıcı başına) -------------------------------------------------------------------------------------

update app_private.personal_api_rate_limits
set hits = 9
where user_id = current_setting('test.a')::uuid and window_kind = 'minute';

set role anon;
select lives_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 100) $$, 'the tenth call in a minute is accepted');
select throws_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 100) $$, '54000', null, 'the eleventh call in a minute is rate limited');
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), 'Sınırda', current_date) $$,
  '54000', null, 'the minute limit covers task creation too'
);
select lives_ok(
  $$ select * from public.personal_api_add_water(current_setting('test.key_b'), 100) $$,
  'another user''s key is not affected by the limit'
);
reset role;

select is(
  (select hits from app_private.personal_api_rate_limits where user_id = current_setting('test.a')::uuid and window_kind = 'minute'),
  10,
  'rejected calls are not counted'
);
select is(
  (select count(*)::integer from public.water_logs where user_id = current_setting('test.a')::uuid and amount_ml = 100),
  1,
  'a rate-limited call writes nothing'
);

-- Dakika penceresi geçince yeniden açılır; gün sınırı 200.
update app_private.personal_api_rate_limits
set window_start = window_start - interval '1 minute'
where user_id = current_setting('test.a')::uuid and window_kind = 'minute';
update app_private.personal_api_rate_limits
set hits = 199
where user_id = current_setting('test.a')::uuid and window_kind = 'day';

set role anon;
select lives_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 100) $$, 'a new minute window accepts calls (200th of the day)');
select throws_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 100) $$, '54000', null, 'the 201st call of the day is rate limited');
reset role;

select is(
  (select hits from app_private.personal_api_rate_limits where user_id = current_setting('test.a')::uuid and window_kind = 'minute'),
  1,
  'the minute counter restarted in the new window'
);

update app_private.personal_api_rate_limits
set window_start = window_start - interval '1 day'
where user_id = current_setting('test.a')::uuid and window_kind = 'day';

set role anon;
select lives_ok($$ select * from public.personal_api_add_water(current_setting('test.key_a'), 100) $$, 'a new day window accepts calls');
reset role;

-- İptal edilen anahtar çalışmaz -------------------------------------------------------------------------------------

set role authenticated;
select is(public.revoke_personal_api_key(current_setting('test.key_a_id')::uuid), true, 'the owner revokes the key');
select is(public.revoke_personal_api_key(current_setting('test.key_a_id')::uuid), false, 'revoking again is a no-op');
reset role;

set role anon;
select throws_ok(
  $$ select * from public.personal_api_add_water(current_setting('test.key_a'), 250) $$,
  '42501', null, 'a revoked key cannot add water'
);
select throws_ok(
  $$ select * from public.personal_api_create_task(current_setting('test.key_a'), 'İptal sonrası', current_date) $$,
  '42501', null, 'a revoked key cannot create tasks'
);
reset role;

select is(
  (select revoked_at is not null from app_private.personal_api_keys where id = current_setting('test.key_a_id')::uuid),
  true,
  'the revoked key stays listed with its revoke time'
);

-- Mevcut idempotent RPC'ler çekirdeğe taşındıktan sonra da oturum ister (sahip rolüyle, oturumsuz çağrı).
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;
select throws_ok(
  $$ select app_private.create_task_with_id(gen_random_uuid(), 'Oturumsuz', null, 'İş', 'blue', 'medium', current_date, null, null) $$,
  '42501', null, 'the idempotent task RPC still requires a session'
);
select throws_ok(
  $$ select app_private.add_water_log_with_id(gen_random_uuid(), current_date, 250) $$,
  '42501', null, 'the idempotent water RPC still requires a session'
);

-- Silinen kullanıcının anahtarları ve sayaçları gider.
delete from auth.users where id = current_setting('test.b')::uuid;
select ok(
  not exists (select 1 from app_private.personal_api_keys where user_id = current_setting('test.b')::uuid)
  and not exists (select 1 from app_private.personal_api_rate_limits where user_id = current_setting('test.b')::uuid),
  'deleting the user removes its keys and counters'
);

select * from finish();

rollback;
