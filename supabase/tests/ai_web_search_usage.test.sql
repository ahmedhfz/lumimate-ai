create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(41);

-- 31000000-...-0001 sıradan kullanıcı (standard), ...-0002 rol limitinin üstünde override (privileged, "allowlist"),
-- ...-0003 tester rolü (privileged), ...-0004 limiti düşüren override (standard).
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in (
    '31000000-0000-0000-0000-000000000001',
    '31000000-0000-0000-0000-000000000002',
    '31000000-0000-0000-0000-000000000003',
    '31000000-0000-0000-0000-000000000004'
  );

  foreach test_user in array array[
    '31000000-0000-0000-0000-000000000001'::uuid,
    '31000000-0000-0000-0000-000000000002'::uuid,
    '31000000-0000-0000-0000-000000000003'::uuid,
    '31000000-0000-0000-0000-000000000004'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@ai-web-search.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('request.jwt.claim.sub', '', false);

  insert into app_private.ai_usage_overrides (user_id, daily_limit, reason) values
    ('31000000-0000-0000-0000-000000000002', 1000, 'pgTAP web search allowlist'),
    ('31000000-0000-0000-0000-000000000004', 3, 'pgTAP lowered limit');

  update public.profiles set role = 'tester' where id = '31000000-0000-0000-0000-000000000003';
end;
$$;

create temporary table web_results (
  label text primary key,
  result jsonb not null
);
grant select, insert on web_results to authenticated;

-- Şema ve yetkiler.
select has_column('public', 'ai_usage_daily', 'web_search_count', 'ai_usage_daily has web_search_count');
select col_not_null('public', 'ai_usage_daily', 'web_search_count', 'web_search_count is not null');
select col_default_is('public', 'ai_usage_daily', 'web_search_count', '0', 'web_search_count defaults to 0');
select has_column('public', 'ai_logs', 'web_search_requests', 'ai_logs has web_search_requests');
select ok(
  (
    select bool_and(prosecdef and proconfig = array['search_path=pg_catalog, public, app_private'])
    from pg_proc
    where oid in (
      'app_private.get_ai_web_search_usage(date)'::regprocedure,
      'app_private.record_ai_web_searches(integer, date)'::regprocedure
    )
  ),
  'private web search RPCs are security definer with a fixed search_path'
);
select ok(
  (
    select bool_and(not prosecdef)
    from pg_proc
    where oid in ('public.get_ai_web_search_usage()'::regprocedure, 'public.record_ai_web_searches(integer)'::regprocedure)
  ),
  'public web search wrappers are security invoker'
);
select ok(has_function_privilege('authenticated', 'public.get_ai_web_search_usage()', 'execute'), 'authenticated can read web search usage');
select ok(has_function_privilege('authenticated', 'public.record_ai_web_searches(integer)', 'execute'), 'authenticated can record web searches');
select ok(not has_function_privilege('anon', 'public.get_ai_web_search_usage()', 'execute'), 'anon cannot read web search usage');
select ok(not has_function_privilege('anon', 'public.record_ai_web_searches(integer)', 'execute'), 'anon cannot record web searches');
select ok(not has_function_privilege('anon', 'app_private.record_ai_web_searches(integer, date)', 'execute'), 'anon cannot call the private record RPC');
select ok(not has_table_privilege('authenticated', 'public.ai_usage_daily', 'insert'), 'authenticated has no insert on ai_usage_daily');
select ok(not has_table_privilege('authenticated', 'public.ai_usage_daily', 'update'), 'authenticated has no update on ai_usage_daily');
select ok(not has_table_privilege('authenticated', 'public.ai_usage_daily', 'delete'), 'authenticated has no delete on ai_usage_daily');

-- Sıradan kullanıcı: kademe, sayaç, yalnız artış, kıstırma.
do $$
begin
  perform set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select is(public.get_ai_web_search_usage(), '{"tier": "standard", "used": 0}'::jsonb, 'plain user starts at standard tier with 0 searches');

do $$
begin
  insert into web_results (label, result) values ('consume', public.consume_ai_daily_usage());
  insert into web_results (label, result) values ('record_2', to_jsonb(public.record_ai_web_searches(2)));
  insert into web_results (label, result) values ('record_1', to_jsonb(public.record_ai_web_searches(1)));
  insert into web_results (label, result) values ('record_negative', to_jsonb(public.record_ai_web_searches(-5)));
  insert into web_results (label, result) values ('record_null', to_jsonb(public.record_ai_web_searches(null)));
  insert into web_results (label, result) values ('usage_after', public.get_ai_web_search_usage());
end;
$$;

select is((select result from web_results where label = 'record_2'), '2'::jsonb, 'record adds the billed searches and returns the new count');
select is((select result from web_results where label = 'record_1'), '3'::jsonb, 'record accumulates within the day');
select is((select result from web_results where label = 'record_negative'), '3'::jsonb, 'negative count cannot lower the counter');
select is((select result from web_results where label = 'record_null'), '3'::jsonb, 'null count is ignored');
select is((select result from web_results where label = 'usage_after'), '{"tier": "standard", "used": 3}'::jsonb, 'usage reflects recorded searches');

select throws_ok(
  $$update public.ai_usage_daily set web_search_count = 0$$,
  '42501', null, 'authenticated cannot reset its own counter directly'
);
select throws_ok(
  $$delete from public.ai_usage_daily$$,
  '42501', null, 'authenticated cannot delete its usage rows'
);
select throws_ok(
  $$insert into public.ai_usage_daily (user_id, usage_date, web_search_count) values ('31000000-0000-0000-0000-000000000001', current_date + 1, 0)$$,
  '42501', null, 'authenticated cannot insert usage rows'
);

do $$
begin
  insert into web_results (label, result) values ('record_clamped', to_jsonb(public.record_ai_web_searches(1000)));
end;
$$;

select is((select result from web_results where label = 'record_clamped'), '53'::jsonb, 'a single record is clamped to 50 searches');

-- Gözlem kolonu: kendi log satırına yazılır, negatif değer reddedilir.
select lives_ok(
  $$insert into public.ai_logs (user_id, route_type, success, web_search_requests) values ('31000000-0000-0000-0000-000000000001', 'normal_chat', true, 2)$$,
  'authenticated can log its web search count'
);
select throws_ok(
  $$insert into public.ai_logs (user_id, route_type, success, web_search_requests) values ('31000000-0000-0000-0000-000000000001', 'normal_chat', true, -1)$$,
  '23514', null, 'negative web search count is rejected in ai_logs'
);

-- Başka kullanıcılar: kademe ve sayaç izolasyonu.
do $$
begin
  perform set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000002', false);
  insert into web_results (label, result) values ('override_usage', public.get_ai_web_search_usage());
  insert into web_results (label, result) values ('override_record', to_jsonb(public.record_ai_web_searches(4)));
  perform set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000003', false);
  insert into web_results (label, result) values ('tester_usage', public.get_ai_web_search_usage());
  perform set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000004', false);
  insert into web_results (label, result) values ('lowered_usage', public.get_ai_web_search_usage());
end;
$$;

select is((select result from web_results where label = 'override_usage'), '{"tier": "privileged", "used": 0}'::jsonb, 'override above the role limit is the privileged tier; counters are per user');
select is((select result from web_results where label = 'override_record'), '4'::jsonb, 'record creates the day row when consume never ran');
select is((select result from web_results where label = 'tester_usage'), '{"tier": "privileged", "used": 0}'::jsonb, 'tester role is the privileged tier');
select is((select result from web_results where label = 'lowered_usage'), '{"tier": "standard", "used": 0}'::jsonb, 'an override that lowers the limit stays standard');

do $$
begin
  perform set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000001', false);
end;
$$;

select is(
  (select count(*)::bigint from public.ai_usage_daily),
  1::bigint,
  'authenticated sees only its own usage row'
);

-- Oturumsuz çağrı hata verir.
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select throws_ok($$select public.get_ai_web_search_usage()$$, 'P0001', null, 'reading usage requires a session');
select throws_ok($$select public.record_ai_web_searches(1)$$, 'P0001', null, 'recording searches requires a session');

reset role;

set role anon;
select throws_ok($$select public.get_ai_web_search_usage()$$, '42501', null, 'anon cannot execute the usage RPC');
select throws_ok($$select public.record_ai_web_searches(1)$$, '42501', null, 'anon cannot execute the record RPC');
reset role;

-- Sayaçların veritabanındaki hali.
select is(
  (
    select request_count || ':' || web_search_count
    from public.ai_usage_daily
    where user_id = '31000000-0000-0000-0000-000000000001'
      and usage_date = (now() at time zone 'Europe/Istanbul')::date
  ),
  '1:53',
  'recording searches does not touch the AI request counter'
);
select is(
  (
    select request_count || ':' || web_search_count
    from public.ai_usage_daily
    where user_id = '31000000-0000-0000-0000-000000000002'
      and usage_date = (now() at time zone 'Europe/Istanbul')::date
  ),
  '0:4',
  'record-created day row starts with zero AI requests'
);
select throws_ok(
  $$update public.ai_usage_daily set web_search_count = -1 where user_id = '31000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'negative web search counter is rejected'
);
do $$
begin
  perform set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000001', false);
end;
$$;

select is(
  (app_private.get_ai_web_search_usage(((now() at time zone 'Europe/Istanbul')::date) - 1) ->> 'used')::integer,
  0,
  'the counter is per Istanbul day'
);

-- get_ai_usage sözleşmesi değişmedi (yeni kolon onun sonucuna girmez).
select is(
  public.get_ai_usage() - 'role',
  '{"limit": 5, "requestCount": 1}'::jsonb,
  'get_ai_usage payload is unchanged'
);

do $$
begin
  delete from auth.users
  where id in (
    '31000000-0000-0000-0000-000000000001',
    '31000000-0000-0000-0000-000000000002',
    '31000000-0000-0000-0000-000000000003',
    '31000000-0000-0000-0000-000000000004'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select is(
  (select count(*)::bigint from app_private.ai_usage_overrides where user_id::text like '31000000-%'),
  0::bigint,
  'test overrides are cleaned up with their users'
);

select * from finish();
