create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(64);

-- Eski parametresiz RPC'ler (20261123100000'den beri varsayılan hesaba bakar; tek hesapta davranış aynı). Çok hesap:
-- google_calendar_multi_account.test.sql.
-- 90000000-...-0001 sahibi (A), ...-0002 başka kullanıcı (B), ...-0003 yalnız cascade kontrolü için (C).
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in (
    '90000000-0000-0000-0000-000000000001',
    '90000000-0000-0000-0000-000000000002',
    '90000000-0000-0000-0000-000000000003'
  );

  foreach test_user in array array[
    '90000000-0000-0000-0000-000000000001'::uuid,
    '90000000-0000-0000-0000-000000000002'::uuid,
    '90000000-0000-0000-0000-000000000003'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@google-calendar.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

-- Şema, RLS ve yetki sınırları.
select has_table('app_private', 'google_calendar_connections', 'connection table exists in the private schema');
select ok(
  (select relrowsecurity from pg_class where oid = 'app_private.google_calendar_connections'::regclass),
  'connection table has RLS enabled'
);
select is(
  (select count(*)::bigint from pg_policies where schemaname = 'app_private' and tablename = 'google_calendar_connections'),
  0::bigint,
  'connection table has no RLS policies'
);
select ok(
  not has_table_privilege('authenticated', 'app_private.google_calendar_connections', 'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('authenticated', 'app_private.google_calendar_connections', 'select,insert,update,references'),
  'authenticated has no privilege on the connection table'
);
select ok(
  not has_table_privilege('anon', 'app_private.google_calendar_connections', 'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('anon', 'app_private.google_calendar_connections', 'select,insert,update,references'),
  'anon has no privilege on the connection table'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in (
        'get_google_calendar_status', 'get_google_calendar_credentials', 'save_google_calendar_connection',
        'replace_google_calendar_token', 'mark_google_calendar_needs_reauth', 'delete_google_calendar_connection'
      )
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  12::bigint,
  'calendar RPCs and private bodies are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in (
        'get_google_calendar_status', 'get_google_calendar_credentials', 'save_google_calendar_connection',
        'replace_google_calendar_token', 'mark_google_calendar_needs_reauth', 'delete_google_calendar_connection'
      )
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  6::bigint,
  'private calendar RPCs are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in (
        'get_google_calendar_status', 'get_google_calendar_credentials', 'save_google_calendar_connection',
        'replace_google_calendar_token', 'mark_google_calendar_needs_reauth', 'delete_google_calendar_connection'
      )
      and not proc.prosecdef
  ),
  6::bigint,
  'public calendar wrappers are security invoker'
);

-- Tablo kısıtları (sahip rolüyle doğrudan yazma; RPC'ler bu kısıtlara güvenir).
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, status)
    values ('90000000-0000-0000-0000-000000000003', 'sub', 'c@example.com', '{}', 'active')$$,
  '23514', null, 'an active connection needs an encrypted token'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, refresh_token_ciphertext, key_id, status)
    values ('90000000-0000-0000-0000-000000000003', 'sub', 'c@example.com', '{}', 'cipher', 'k1', 'needs_reauth')$$,
  '23514', null, 'a needs_reauth connection cannot keep a token'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, refresh_token_ciphertext, status)
    values ('90000000-0000-0000-0000-000000000003', 'sub', 'c@example.com', '{}', 'cipher', 'active')$$,
  '23514', null, 'an encrypted token needs a key id'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, refresh_token_ciphertext, key_id, status)
    values ('90000000-0000-0000-0000-000000000003', 'sub', 'c@example.com', '{}', 'cipher', 'k1', 'revoked')$$,
  '23514', null, 'an unknown status is rejected'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, status, last_error)
    values ('90000000-0000-0000-0000-000000000003', 'sub', 'c@example.com', '{}', 'needs_reauth', 'Token has been expired or revoked.')$$,
  '23514', null, 'last_error only accepts fixed codes'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, status)
    values ('90000000-0000-0000-0000-000000000003', 'sub', 'c@example.com', array['openid', null], 'needs_reauth')$$,
  '23514', null, 'scopes cannot contain null'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, refresh_token_ciphertext, key_id, status)
    values ('90000000-0000-0000-0000-000000000003', 'sub', 'c@example.com', '{}', repeat('c', 4097), 'k1', 'active')$$,
  '23514', null, 'encrypted token above 4096 characters is rejected'
);

-- Sahip (A) bağlantı kurar.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select is(
  public.get_google_calendar_status(),
  '{"connected": false, "status": null, "email": null, "scopes": null, "last_error": null, "connected_at": null}'::jsonb,
  'status reports not connected without a row'
);
select is(
  public.get_google_calendar_credentials(),
  null::jsonb,
  'credentials are null without a row'
);
select throws_ok(
  $$select count(*) from app_private.google_calendar_connections$$,
  '42501', null, 'authenticated cannot read the connection table'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, refresh_token_ciphertext, key_id, status)
    values ('90000000-0000-0000-0000-000000000001', 'sub', 'a@example.com', '{}', 'cipher', 'k1', 'active')$$,
  '42501', null, 'authenticated cannot write the connection table'
);

select lives_ok(
  $$select public.save_google_calendar_connection(
    'sub-a', ' a@example.com ',
    array['https://www.googleapis.com/auth/calendar.events', ' openid ', '', 'openid'],
    'cipher-a-1', 'k1'
  )$$,
  'owner can save a connection'
);
select is(
  public.get_google_calendar_status() - 'connected_at',
  '{"connected": true, "status": "active", "email": "a@example.com", "scopes": ["https://www.googleapis.com/auth/calendar.events", "openid"], "last_error": null}'::jsonb,
  'status reports the trimmed, deduplicated connection'
);
select ok(
  (public.get_google_calendar_status() ->> 'connected_at') is not null
  and position('cipher-a-1' in public.get_google_calendar_status()::text) = 0
  and not public.get_google_calendar_status() ?| array['ciphertext', 'refresh_token_ciphertext', 'key_id'],
  'status never returns the encrypted token'
);
select is(
  public.get_google_calendar_credentials(),
  '{"status": "active", "ciphertext": "cipher-a-1", "key_id": "k1", "google_sub": "sub-a", "scopes": ["https://www.googleapis.com/auth/calendar.events", "openid"]}'::jsonb,
  'credentials return the caller encrypted token'
);

-- Girdi doğrulaması.
select throws_ok(
  $$select public.save_google_calendar_connection('  ', 'a@example.com', array['openid'], 'cipher', 'k1')$$,
  '22023', null, 'save rejects a blank Google account id'
);
select throws_ok(
  $$select public.save_google_calendar_connection('sub-a', 'a@example.com', null, 'cipher', 'k1')$$,
  '22023', null, 'save rejects null scopes'
);
select throws_ok(
  $$select public.save_google_calendar_connection(
    'sub-a', 'a@example.com', (select array_agg('scope-' || n) from generate_series(1, 11) as n), 'cipher', 'k1'
  )$$,
  '22023', null, 'save rejects more than 10 scopes'
);
select throws_ok(
  $$select public.save_google_calendar_connection('sub-a', 'a@example.com', array[repeat('s', 256)], 'cipher', 'k1')$$,
  '22023', null, 'save rejects a scope above 255 characters'
);
select throws_ok(
  $$select public.save_google_calendar_connection('sub-a', 'a@example.com', array['openid'], null, 'k1')$$,
  '22023', null, 'save rejects a missing encrypted token'
);
select throws_ok(
  $$select public.save_google_calendar_connection('sub-a', 'a@example.com', array['openid'], 'cipher', repeat('k', 33))$$,
  '22023', null, 'save rejects a key id above 32 characters'
);
select throws_ok(
  $$select public.save_google_calendar_connection('sub-a', repeat('e', 321), array['openid'], 'cipher', 'k1')$$,
  '22023', null, 'save rejects an email above 320 characters'
);
select is(
  public.get_google_calendar_credentials() ->> 'ciphertext',
  'cipher-a-1',
  'rejected saves leave the connection unchanged'
);

-- Compare-and-swap token değişimi.
reset role;
update app_private.google_calendar_connections
set updated_at = now() - interval '1 day'
where user_id = '90000000-0000-0000-0000-000000000001';
set role authenticated;

select is(
  public.replace_google_calendar_token('cipher-a-x', 'k2', 'not-the-current-token'),
  false,
  'replace refuses when the expected token does not match'
);
select is(
  public.replace_google_calendar_token('cipher-a-x', 'k2', null),
  false,
  'replace refuses a null expected token'
);
select is(
  public.replace_google_calendar_token('cipher-a-2', 'k2', 'cipher-a-1'),
  true,
  'replace swaps the token when the expected token matches'
);
select is(
  (public.get_google_calendar_credentials() ->> 'ciphertext') || ':' || (public.get_google_calendar_credentials() ->> 'key_id'),
  'cipher-a-2:k2',
  'replace stores the new token and key id'
);
select is(
  public.replace_google_calendar_token('cipher-a-3', 'k3', 'cipher-a-1'),
  false,
  'replace refuses a stale expected token'
);
select throws_ok(
  $$select public.replace_google_calendar_token('', 'k3', 'cipher-a-2')$$,
  '22023', null, 'replace rejects a blank token'
);

reset role;
select ok(
  (
    select updated_at > now() - interval '1 hour'
    from app_private.google_calendar_connections
    where user_id = '90000000-0000-0000-0000-000000000001'
  ),
  'updates refresh updated_at'
);
set role authenticated;

-- Yeniden yetkilendirme işareti.
select throws_ok(
  $$select public.mark_google_calendar_needs_reauth('token revoked by user')$$,
  '22023', null, 'mark rejects an unknown reason'
);
select lives_ok(
  $$select public.mark_google_calendar_needs_reauth('invalid_grant', 'cipher-a-1')$$,
  'mark with a stale expected token runs'
);
select is(
  public.get_google_calendar_status() ->> 'status',
  'active',
  'mark with a stale expected token leaves a newer token alone'
);
select lives_ok(
  $$select public.mark_google_calendar_needs_reauth('invalid_grant')$$,
  'owner can mark the connection as needing reauth'
);
select is(
  public.get_google_calendar_status() - 'connected_at',
  '{"connected": true, "status": "needs_reauth", "email": "a@example.com", "scopes": ["https://www.googleapis.com/auth/calendar.events", "openid"], "last_error": "invalid_grant"}'::jsonb,
  'needs_reauth keeps email and scopes and reports the reason'
);
select is(
  public.get_google_calendar_credentials(),
  '{"status": "needs_reauth", "ciphertext": null, "key_id": null, "google_sub": "sub-a", "scopes": ["https://www.googleapis.com/auth/calendar.events", "openid"]}'::jsonb,
  'needs_reauth drops the encrypted token'
);
select is(
  public.replace_google_calendar_token('cipher-a-4', 'k4', 'cipher-a-2'),
  false,
  'replace cannot revive a needs_reauth connection'
);
select lives_ok(
  $$select public.save_google_calendar_connection('sub-a', 'a@example.com', array['openid'], 'cipher-a-5', 'k5')$$,
  'owner can reconnect'
);
select is(
  (public.get_google_calendar_status() - 'connected_at') || jsonb_build_object('ciphertext', public.get_google_calendar_credentials() ->> 'ciphertext'),
  '{"connected": true, "status": "active", "email": "a@example.com", "scopes": ["openid"], "last_error": null, "ciphertext": "cipher-a-5"}'::jsonb,
  'reconnecting restores an active connection and clears the error'
);

-- Başka kullanıcı (B) A'nın bağlantısını göremez ve değiştiremez.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000002', false);
end;
$$;

select is(
  public.get_google_calendar_status() ->> 'connected',
  'false',
  'another user does not see the owner connection'
);
select is(
  public.get_google_calendar_credentials(),
  null::jsonb,
  'another user cannot read the owner encrypted token'
);
select is(
  public.replace_google_calendar_token('stolen', 'kx', 'cipher-a-5'),
  false,
  'another user cannot replace the owner token'
);
select lives_ok(
  $$select public.mark_google_calendar_needs_reauth('invalid_grant')$$,
  'another user marking reauth has nothing to mark'
);
select is(
  public.delete_google_calendar_connection(),
  false,
  'another user deleting finds nothing to delete'
);
select lives_ok(
  $$select public.save_google_calendar_connection('sub-b', 'b@example.com', array['openid'], 'cipher-b-1', 'k1')$$,
  'another user can save an own connection'
);

reset role;

select is(
  (
    select string_agg(user_id::text || '=' || google_sub || ':' || status || ':' || refresh_token_ciphertext, ',' order by user_id)
    from app_private.google_calendar_connections
    where user_id in ('90000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002')
  ),
  '90000000-0000-0000-0000-000000000001=sub-a:active:cipher-a-5,90000000-0000-0000-0000-000000000002=sub-b:active:cipher-b-1',
  'owner connection is unchanged after another user acts'
);

-- Silme.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select is(
  public.delete_google_calendar_connection(),
  true,
  'owner can delete the connection'
);
select is(
  public.get_google_calendar_status() ->> 'connected',
  'false',
  'status reports not connected after deletion'
);
select is(
  public.delete_google_calendar_connection(),
  false,
  'deleting again finds nothing'
);

-- Oturumsuz çağrılar ve anon rolü.
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select throws_ok(
  $$select public.get_google_calendar_status()$$,
  '42501', null, 'calendar RPCs require an authenticated user'
);
select throws_ok(
  $$select public.save_google_calendar_connection('sub', 'x@example.com', array['openid'], 'cipher', 'k1')$$,
  '42501', null, 'calendar writes require an authenticated user'
);

reset role;
set role anon;

select throws_ok(
  $$select public.get_google_calendar_status()$$,
  '42501', null, 'anon cannot execute calendar RPCs'
);
select throws_ok(
  $$select public.get_google_calendar_credentials()$$,
  '42501', null, 'anon cannot read calendar credentials'
);
select throws_ok(
  $$select count(*) from app_private.google_calendar_connections$$,
  '42501', null, 'anon cannot read the connection table'
);

reset role;

-- Kullanıcı silinince bağlantı silinir.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000003', false);
  perform public.save_google_calendar_connection('sub-c', 'c@example.com', array['openid'], 'cipher-c-1', 'k1');
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select is(
  (select count(*)::bigint from app_private.google_calendar_connections where user_id = '90000000-0000-0000-0000-000000000003'),
  1::bigint,
  'cascade user has a connection before deletion'
);

delete from auth.users
where id = '90000000-0000-0000-0000-000000000003';

select is(
  (select count(*)::bigint from app_private.google_calendar_connections where user_id = '90000000-0000-0000-0000-000000000003'),
  0::bigint,
  'deleting the auth user deletes the connection'
);

do $$
begin
  delete from auth.users
  where id in (
    '90000000-0000-0000-0000-000000000001',
    '90000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
