-- Hava durumu şehri: tablo yetkileri ve RLS, RPC sahiplik sınırları, temizlik/yuvarlama ve kısıtlar.
-- Dosya tek transaction'dır ve sonunda geri alınır.

begin;

create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(31);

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
        'authenticated', 'authenticated', test_user::text || '@weather.example.invalid', '', now(),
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
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

-- Yetkiler ------------------------------------------------------------------------------------------------------

select has_table('public', 'weather_locations', 'weather location table exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.weather_locations'::regclass),
  'weather location table has RLS enabled'
);
select ok(
  has_table_privilege('authenticated', 'public.weather_locations', 'SELECT')
  and not has_table_privilege('authenticated', 'public.weather_locations', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'authenticated can only read the table (writes go through RPCs)'
);
select ok(
  not has_table_privilege('anon', 'public.weather_locations', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'anon has no privilege on the table'
);
select is(
  (select count(*)::bigint from pg_policies where schemaname = 'public' and tablename = 'weather_locations'),
  1::bigint,
  'only the select-own policy exists'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in ('save_weather_location', 'delete_weather_location')
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  4::bigint,
  'weather RPCs and private bodies are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('save_weather_location', 'delete_weather_location')
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  2::bigint,
  'private bodies are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('save_weather_location', 'delete_weather_location')
      and not proc.prosecdef
  ),
  2::bigint,
  'public wrappers are security invoker'
);

-- Tablo kısıtları (sahip rolüyle doğrudan yazma) ----------------------------------------------------------------

select throws_ok(
  format($$insert into public.weather_locations (user_id, place_id, name, latitude, longitude)
    values (%L, 1, 'İzmir', 91, 27)$$, current_setting('test.b')),
  '23514', null, 'latitude must be within -90..90'
);
select throws_ok(
  format($$insert into public.weather_locations (user_id, place_id, name, latitude, longitude)
    values (%L, 1, e'İzmir\nsil', 38.41, 27.14)$$, current_setting('test.b')),
  '23514', null, 'name cannot contain control characters'
);
select throws_ok(
  format($$insert into public.weather_locations (user_id, place_id, name, country_code, latitude, longitude)
    values (%L, 1, 'İzmir', 'tr', 38.41, 27.14)$$, current_setting('test.b')),
  '23514', null, 'country code must be two upper-case letters'
);
select throws_ok(
  format($$insert into public.weather_locations (user_id, place_id, name, latitude, longitude)
    values (%L, 1, repeat('a', 61), 38.41, 27.14)$$, current_setting('test.b')),
  '23514', null, 'name above 60 characters is rejected'
);
select throws_ok(
  format($$insert into public.weather_locations (user_id, place_id, name, latitude, longitude)
    values (%L, 0, 'İzmir', 38.41, 27.14)$$, current_setting('test.b')),
  '23514', null, 'place id must be positive'
);

-- Oturum yok ----------------------------------------------------------------------------------------------------

set role authenticated;

select throws_ok(
  $$select public.save_weather_location(311046, 'İzmir', 38.41, 27.14, 'İzmir', 'TR')$$,
  '42501', null, 'saving requires a session'
);
select throws_ok(
  $$select public.delete_weather_location()$$,
  '42501', null, 'deleting requires a session'
);

-- Sahip (A) ------------------------------------------------------------------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.a'), false);

select is(
  (select count(*)::bigint from public.weather_locations),
  0::bigint,
  'owner starts without a city'
);
select throws_ok(
  format($$insert into public.weather_locations (user_id, place_id, name, latitude, longitude)
    values (%L, 1, 'İzmir', 38.41, 27.14)$$, current_setting('test.a')),
  '42501', null, 'authenticated cannot insert directly'
);

select lives_ok(
  $$select public.save_weather_location(311046, '  İzmir ', 38.41273, 27.13838, ' İzmir ', ' tr ')$$,
  'owner can save a city'
);
select results_eq(
  $$select place_id, name, region, country_code, latitude, longitude from public.weather_locations$$,
  $$values (311046::bigint, 'İzmir'::text, 'İzmir'::text, 'TR'::text, 38.41::numeric(4, 2), 27.14::numeric(5, 2))$$,
  'name and region are trimmed, country code upper-cased, coordinates rounded to city level'
);

select lives_ok(
  $$select public.save_weather_location(308220, 'Kemer', 36.59778, 30.56056)$$,
  'saving again replaces the city (region and country are optional)'
);
select results_eq(
  $$select place_id, name, region, country_code, latitude from public.weather_locations$$,
  $$values (308220::bigint, 'Kemer'::text, null::text, null::text, 36.60::numeric(4, 2))$$,
  'there is a single row per user and it holds the new city'
);
select lives_ok(
  $$select public.save_weather_location(308220, 'Kemer', 36.6, 30.56, '', '')$$,
  'empty region and country become null'
);

select throws_ok(
  $$select public.save_weather_location(1, '   ', 38.41, 27.14)$$,
  '22023', null, 'blank name is rejected'
);
select throws_ok(
  $$select public.save_weather_location(1, 'İzmir', 123.4, 27.14)$$,
  '22023', null, 'out-of-range latitude is rejected with 22023'
);
select throws_ok(
  $$select public.save_weather_location(1, 'İzmir', 38.41, 27.14, null, 'TUR')$$,
  '22023', null, 'invalid country code is rejected with 22023'
);
select throws_ok(
  $$update public.weather_locations set name = 'Ankara'$$,
  '42501', null, 'authenticated cannot update directly'
);

-- Başka kullanıcı (B) A'nın şehrini göremez ve silemez -----------------------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.b'), false);

select is(
  (select count(*)::bigint from public.weather_locations),
  0::bigint,
  'another user cannot read the owner city'
);
select is(public.delete_weather_location(), false, 'another user deleting only touches their own (missing) row');

reset role;
select is(
  (select count(*)::bigint from public.weather_locations where user_id = current_setting('test.a')::uuid),
  1::bigint,
  'owner city survives the other user'
);
set role authenticated;

-- Sahip siler ----------------------------------------------------------------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.a'), false);
select is(public.delete_weather_location(), true, 'owner can delete the city');
select is(public.delete_weather_location(), false, 'deleting again reports nothing deleted');

reset role;

select * from finish();

rollback;
