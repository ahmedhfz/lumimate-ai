create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(35);

-- 30000000-...-0001 override'lı, ...-0002 override'sız, ...-0003 yalnız cascade kontrolü için.
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in (
    '30000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000002',
    '30000000-0000-0000-0000-000000000003'
  );

  foreach test_user in array array[
    '30000000-0000-0000-0000-000000000001'::uuid,
    '30000000-0000-0000-0000-000000000002'::uuid,
    '30000000-0000-0000-0000-000000000003'::uuid
  ] loop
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
        'authenticated', 'authenticated', test_user::text || '@ai-usage-overrides.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', false);
  perform public.bootstrap_user();
  perform set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000002', false);
  perform public.bootstrap_user();
  perform set_config('request.jwt.claim.sub', '', false);

  insert into app_private.ai_usage_overrides (user_id, daily_limit, reason)
  values ('30000000-0000-0000-0000-000000000001', 1000, 'pgTAP owner allowlist');
end;
$$;

create temporary table consume_results (
  label text not null,
  attempt integer not null,
  result jsonb not null,
  primary key (label, attempt)
);
grant select, insert on consume_results to authenticated;

select has_table('app_private', 'ai_usage_overrides', 'override table exists in the private schema');
select ok(
  (select relrowsecurity from pg_class where oid = 'app_private.ai_usage_overrides'::regclass),
  'override table has RLS enabled'
);
select is(
  (select count(*)::bigint from pg_policies where schemaname = 'app_private' and tablename = 'ai_usage_overrides'),
  0::bigint,
  'override table has no RLS policies'
);
select ok(not has_table_privilege('authenticated', 'app_private.ai_usage_overrides', 'select'), 'authenticated has no select on overrides');
select ok(not has_table_privilege('authenticated', 'app_private.ai_usage_overrides', 'insert'), 'authenticated has no insert on overrides');
select ok(not has_table_privilege('authenticated', 'app_private.ai_usage_overrides', 'update'), 'authenticated has no update on overrides');
select ok(not has_table_privilege('authenticated', 'app_private.ai_usage_overrides', 'delete'), 'authenticated has no delete on overrides');
select ok(not has_table_privilege('anon', 'app_private.ai_usage_overrides', 'select'), 'anon has no select on overrides');
select ok(
  (
    select prosecdef and proconfig = array['search_path=public, app_private']
    from pg_proc
    where oid = 'app_private.consume_ai_daily_usage(date)'::regprocedure
  ),
  'consume RPC stays security definer with a fixed search_path'
);
select ok(
  has_function_privilege('authenticated', 'public.consume_ai_daily_usage()', 'execute'),
  'authenticated can still execute the consume RPC'
);
select ok(not has_column_privilege('authenticated', 'public.profiles', 'role', 'update'), 'authenticated cannot update own role');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'ai_daily_limit', 'update'), 'authenticated cannot update own profile limit');

select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000002', 0, 'zero')$$,
  '23514', null, 'daily_limit below 1 is rejected'
);
select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000002', 1001, 'too high')$$,
  '23514', null, 'daily_limit above 1000 is rejected'
);
select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000002', null, 'missing limit')$$,
  '23502', null, 'null daily_limit is rejected'
);
select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000002', 10, '   ')$$,
  '23514', null, 'blank reason is rejected'
);
select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000002', 10, '')$$,
  '23514', null, 'empty reason is rejected'
);
select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000002', 10, null)$$,
  '23502', null, 'null reason is rejected'
);
select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000001', 500, 'duplicate')$$,
  '23505', null, 'a user has at most one override row'
);

-- Override'sız kullanıcı authenticated rolüyle tabloya hiçbir şekilde erişemez.
do $$
begin
  perform set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000002', false);
end;
$$;
set role authenticated;

select throws_ok(
  $$select daily_limit from app_private.ai_usage_overrides$$,
  '42501', null, 'authenticated cannot read any override row'
);
select throws_ok(
  $$insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values ('30000000-0000-0000-0000-000000000002', 1000, 'self upgrade')$$,
  '42501', null, 'authenticated cannot grant itself an override'
);
select throws_ok(
  $$update app_private.ai_usage_overrides set daily_limit = 1000$$,
  '42501', null, 'authenticated cannot update overrides'
);
select throws_ok(
  $$delete from app_private.ai_usage_overrides$$,
  '42501', null, 'authenticated cannot delete overrides'
);

do $$
begin
  for attempt in 1..6 loop
    insert into consume_results (label, attempt, result)
    values ('plain', attempt, public.consume_ai_daily_usage());
  end loop;

  perform set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', false);

  for attempt in 1..6 loop
    insert into consume_results (label, attempt, result)
    values ('override', attempt, public.consume_ai_daily_usage());
  end loop;
end;
$$;

reset role;

select is(
  (select string_agg(result ->> 'allowed', ',' order by attempt) from consume_results where label = 'plain'),
  'true,true,true,true,true,false',
  'user without override is blocked after the role limit'
);
select is(
  (select (result ->> 'limit')::integer from consume_results where label = 'plain' and attempt = 6),
  5,
  'user without override reports the role limit'
);
select is(
  (select request_count from public.ai_usage_daily where user_id = '30000000-0000-0000-0000-000000000002' and usage_date = (now() at time zone 'Europe/Istanbul')::date),
  5,
  'blocked attempt does not increment the counter'
);
select is(
  (select string_agg(result ->> 'allowed', ',' order by attempt) from consume_results where label = 'override'),
  'true,true,true,true,true,true',
  'override user consumes beyond the role limit'
);
select is(
  (select array_agg(distinct (result ->> 'limit')::integer) from consume_results where label = 'override'),
  array[1000],
  'override user reports the override limit'
);
select is(
  (select request_count from public.ai_usage_daily where user_id = '30000000-0000-0000-0000-000000000001' and usage_date = (now() at time zone 'Europe/Istanbul')::date),
  6,
  'override user counter tracks every allowed request'
);

update public.ai_usage_daily
set request_count = 999
where user_id = '30000000-0000-0000-0000-000000000001'
  and usage_date = (now() at time zone 'Europe/Istanbul')::date;

set role authenticated;

do $$
begin
  for attempt in 1..2 loop
    insert into consume_results (label, attempt, result)
    values ('boundary', attempt, public.consume_ai_daily_usage());
  end loop;
end;
$$;

reset role;

select is(
  (select result - 'role' from consume_results where label = 'boundary' and attempt = 1),
  '{"allowed": true, "limit": 1000, "requestCount": 1000}'::jsonb,
  'override user can use the 1000th request'
);
select is(
  (select result - 'role' from consume_results where label = 'boundary' and attempt = 2),
  '{"allowed": false, "limit": 1000, "requestCount": 1000}'::jsonb,
  'override user is blocked after the override limit'
);

-- Dokümandaki admin upsert'i mevcut satırı günceller; daha düşük override da rol limitinin yerine geçer.
insert into app_private.ai_usage_overrides (user_id, daily_limit, reason)
values ('30000000-0000-0000-0000-000000000001', 3, 'pgTAP lowered override')
on conflict (user_id) do update
set daily_limit = excluded.daily_limit,
    reason = excluded.reason;

select is(
  (select daily_limit || ':' || reason from app_private.ai_usage_overrides where user_id = '30000000-0000-0000-0000-000000000001'),
  '3:pgTAP lowered override',
  'admin upsert updates the existing override'
);

set role authenticated;

do $$
begin
  insert into consume_results (label, attempt, result)
  values ('lowered', 1, public.consume_ai_daily_usage());
end;
$$;

reset role;

select is(
  (select (result ->> 'limit')::integer from consume_results where label = 'lowered'),
  3,
  'override replaces the role limit even when lower'
);

delete from app_private.ai_usage_overrides
where user_id = '30000000-0000-0000-0000-000000000001';

set role authenticated;

do $$
begin
  insert into consume_results (label, attempt, result)
  values ('removed', 1, public.consume_ai_daily_usage());
end;
$$;

reset role;

select is(
  (select result - 'requestCount' from consume_results where label = 'removed'),
  '{"allowed": false, "role": "user", "limit": 5}'::jsonb,
  'removing the override falls back to the role limit'
);

insert into app_private.ai_usage_overrides (user_id, daily_limit, reason)
values ('30000000-0000-0000-0000-000000000003', 1000, 'pgTAP cascade');

delete from auth.users
where id = '30000000-0000-0000-0000-000000000003';

select is(
  (select count(*)::bigint from app_private.ai_usage_overrides where user_id = '30000000-0000-0000-0000-000000000003'),
  0::bigint,
  'deleting the auth user cascades to the override'
);

do $$
begin
  delete from auth.users
  where id in (
    '30000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
