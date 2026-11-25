create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(24);

-- 7a000000-...-0001 işaretli (ajan test hesabı), ...-0002 işaretsiz, ...-0003 yalnız cascade kontrolü için.
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in (
    '7a000000-0000-0000-0000-000000000001',
    '7a000000-0000-0000-0000-000000000002',
    '7a000000-0000-0000-0000-000000000003'
  );

  foreach test_user in array array[
    '7a000000-0000-0000-0000-000000000001'::uuid,
    '7a000000-0000-0000-0000-000000000002'::uuid,
    '7a000000-0000-0000-0000-000000000003'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@agent-test-accounts.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;
  end loop;

  insert into app_private.agent_test_accounts (user_id, note)
  values ('7a000000-0000-0000-0000-000000000001', 'pgTAP ajan test hesabı');

  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

create temporary table agent_check_results (
  label text primary key,
  result boolean
);
grant select, insert on agent_check_results to authenticated;

-- Şema ve yetkiler ------------------------------------------------------------------------------------------------

select has_table('app_private', 'agent_test_accounts', 'agent test account table exists in the private schema');
select ok(
  (select relrowsecurity from pg_class where oid = 'app_private.agent_test_accounts'::regclass),
  'agent test account table has RLS enabled'
);
select is(
  (select count(*)::bigint from pg_policies where schemaname = 'app_private' and tablename = 'agent_test_accounts'),
  0::bigint,
  'agent test account table has no RLS policies'
);
select ok(not has_table_privilege('authenticated', 'app_private.agent_test_accounts', 'select'), 'authenticated has no select on the flag table');
select ok(not has_table_privilege('authenticated', 'app_private.agent_test_accounts', 'insert'), 'authenticated has no insert on the flag table');
select ok(not has_table_privilege('authenticated', 'app_private.agent_test_accounts', 'update'), 'authenticated has no update on the flag table');
select ok(not has_table_privilege('authenticated', 'app_private.agent_test_accounts', 'delete'), 'authenticated has no delete on the flag table');
select ok(not has_table_privilege('anon', 'app_private.agent_test_accounts', 'select'), 'anon has no select on the flag table');
select ok(not has_table_privilege('anon', 'app_private.agent_test_accounts', 'insert'), 'anon has no insert on the flag table');
select ok(
  (
    select prosecdef and provolatile = 's' and proconfig = array['search_path=pg_catalog, app_private']
    from pg_proc
    where oid = 'app_private.is_agent_test_account()'::regprocedure
  ),
  'private check is a stable security definer with a fixed search_path'
);
select ok(
  (select not prosecdef from pg_proc where oid = 'public.is_agent_test_account()'::regprocedure),
  'public wrapper is security invoker'
);
select ok(not has_function_privilege('anon', 'public.is_agent_test_account()', 'execute'), 'anon cannot execute the public check');
select ok(not has_function_privilege('anon', 'app_private.is_agent_test_account()', 'execute'), 'anon cannot execute the private check');
select ok(
  not exists (
    select 1
    from pg_proc proc
    cross join lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) acl
    where proc.oid in ('public.is_agent_test_account()'::regprocedure, 'app_private.is_agent_test_account()'::regprocedure)
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ),
  'PUBLIC has no execute on either check'
);
select ok(has_function_privilege('authenticated', 'public.is_agent_test_account()', 'execute'), 'authenticated can execute the public check');

-- anon çağıramaz --------------------------------------------------------------------------------------------------

set role anon;

select throws_ok(
  $$select public.is_agent_test_account()$$,
  '42501', null, 'anon cannot call the check'
);
select throws_ok(
  $$select user_id from app_private.agent_test_accounts$$,
  '42501', null, 'anon cannot read the flag table'
);

reset role;

-- authenticated: yalnız kendi cevabı; tabloya erişim yok ------------------------------------------------------------

do $$
begin
  perform set_config('request.jwt.claim.sub', '7a000000-0000-0000-0000-000000000002', false);
end;
$$;
set role authenticated;

do $$
begin
  insert into agent_check_results (label, result) values ('unflagged', public.is_agent_test_account());
end;
$$;

select throws_ok(
  $$select user_id from app_private.agent_test_accounts$$,
  '42501', null, 'authenticated cannot read the flag table'
);
select throws_ok(
  $$insert into app_private.agent_test_accounts (user_id) values ('7a000000-0000-0000-0000-000000000002')$$,
  '42501', null, 'authenticated cannot flag itself'
);
select throws_ok(
  $$delete from app_private.agent_test_accounts$$,
  '42501', null, 'authenticated cannot remove flags'
);

do $$
begin
  perform set_config('request.jwt.claim.sub', '7a000000-0000-0000-0000-000000000001', false);
  insert into agent_check_results (label, result) values ('flagged', public.is_agent_test_account());
  perform set_config('request.jwt.claim.sub', '', false);
  insert into agent_check_results (label, result) values ('no-subject', public.is_agent_test_account());
end;
$$;

reset role;

select is((select result from agent_check_results where label = 'unflagged'), false, 'user without a flag row gets false');
select is((select result from agent_check_results where label = 'flagged'), true, 'user with a flag row gets true');
select is((select result from agent_check_results where label = 'no-subject'), false, 'missing auth.uid() gets false');

-- Hesap silinince işaret de gider ---------------------------------------------------------------------------------

insert into app_private.agent_test_accounts (user_id) values ('7a000000-0000-0000-0000-000000000003');

delete from auth.users
where id = '7a000000-0000-0000-0000-000000000003';

select is(
  (select count(*)::bigint from app_private.agent_test_accounts where user_id = '7a000000-0000-0000-0000-000000000003'),
  0::bigint,
  'deleting the auth user cascades to the flag'
);

do $$
begin
  delete from auth.users
  where id in (
    '7a000000-0000-0000-0000-000000000001',
    '7a000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
