create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(37);

-- 90000000-...-0011 sahibi (A), ...-0012 başka kullanıcı (B).
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in ('90000000-0000-0000-0000-000000000011', '90000000-0000-0000-0000-000000000012');

  foreach test_user in array array[
    '90000000-0000-0000-0000-000000000011'::uuid,
    '90000000-0000-0000-0000-000000000012'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@calendar-display.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

-- Şema ve yetki sınırları.
select has_column('app_private', 'google_calendar_connections', 'display_calendar_ids', 'connection table has a display selection column');
select ok(
  not has_table_privilege('authenticated', 'app_private.google_calendar_connections', 'select,insert,update,delete')
  and not has_any_column_privilege('authenticated', 'app_private.google_calendar_connections', 'select,insert,update'),
  'authenticated still has no privilege on the connection table'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in ('get_google_calendar_display_settings', 'set_google_calendar_display_calendars')
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  4::bigint,
  'display RPCs and private bodies are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('get_google_calendar_display_settings', 'set_google_calendar_display_calendars')
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  2::bigint,
  'private display RPCs are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('get_google_calendar_display_settings', 'set_google_calendar_display_calendars')
      and not proc.prosecdef
  ),
  2::bigint,
  'public display wrappers are security invoker'
);
-- 20261123100000 (çok hesap): her Google hesabı kendi satırıdır, google_sub değişmez; sıfırlama tetikleyicisi kalktı.
select ok(
  to_regprocedure('app_private.reset_google_calendar_display_on_account_change()') is null
  and not exists (
    select 1 from pg_trigger
    where tgrelid = 'app_private.google_calendar_connections'::regclass
      and tgname = 'reset_google_calendar_display_on_account_change'
  ),
  'the account change reset trigger and its function are gone'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, status, display_calendar_ids)
    values ('90000000-0000-0000-0000-000000000012', 'sub', 'b@example.com', '{}', 'needs_reauth',
      (select array_agg('cal-' || n) from generate_series(1, 11) as n))$$,
  '23514', null, 'the table rejects more than 10 display calendars'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, status, display_calendar_ids)
    values ('90000000-0000-0000-0000-000000000012', 'sub', 'b@example.com', '{}', 'needs_reauth', array['a', null])$$,
  '23514', null, 'the table rejects a null display calendar'
);

-- Sahip (A): bağlantı yokken.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000011', false);
end;
$$;
set role authenticated;

select is(
  public.get_google_calendar_display_settings(),
  '{"connected": false, "status": null, "calendar_ids": null}'::jsonb,
  'settings report not connected without a row'
);
select is(
  public.set_google_calendar_display_calendars(array['primary']),
  false,
  'setting a selection without a connection changes nothing'
);

-- Bağlantı kurulunca varsayılan (null) seçim.
select lives_ok(
  $$select public.save_google_calendar_connection('sub-a', 'a@example.com', array['openid'], 'cipher-a-1', 'k1')$$,
  'owner connects'
);
select is(
  public.get_google_calendar_display_settings(),
  '{"connected": true, "status": "active", "calendar_ids": null}'::jsonb,
  'a new connection uses the default selection'
);
select ok(
  position('cipher-a-1' in public.get_google_calendar_display_settings()::text) = 0
  and position('a@example.com' in public.get_google_calendar_display_settings()::text) = 0,
  'display settings never return the encrypted token or the email'
);

-- Seçim yazma: kırpma, tekrar atma (ilk sıra korunur), boş dizi, varsayılana dönüş.
select is(
  public.set_google_calendar_display_calendars(array[' a@example.com ', 'work#group@group.calendar.google.com', 'a@example.com']),
  true,
  'owner can choose calendars'
);
select is(
  public.get_google_calendar_display_settings() -> 'calendar_ids',
  '["a@example.com", "work#group@group.calendar.google.com"]'::jsonb,
  'ids are trimmed and deduplicated in their first order'
);
select is(
  public.set_google_calendar_display_calendars('{}'),
  true,
  'owner can hide every calendar'
);
select is(
  public.get_google_calendar_display_settings() -> 'calendar_ids',
  '[]'::jsonb,
  'an empty selection is kept as an empty array'
);
select is(
  public.set_google_calendar_display_calendars(null),
  true,
  'owner can return to the default'
);
select is(
  public.get_google_calendar_display_settings() -> 'calendar_ids',
  'null'::jsonb,
  'null returns to the default selection'
);

-- Girdi doğrulaması.
select throws_ok(
  $$select public.set_google_calendar_display_calendars((select array_agg('cal-' || n) from generate_series(1, 11) as n))$$,
  '22023', null, 'more than 10 calendars are rejected'
);
select throws_ok(
  $$select public.set_google_calendar_display_calendars(array['two words'])$$,
  '22023', null, 'an id with whitespace is rejected'
);
select throws_ok(
  $$select public.set_google_calendar_display_calendars(array['   '])$$,
  '22023', null, 'a blank id is rejected'
);
select throws_ok(
  $$select public.set_google_calendar_display_calendars(array['a', null])$$,
  '22023', null, 'a null id is rejected'
);
select throws_ok(
  $$select public.set_google_calendar_display_calendars(array[repeat('c', 1025)])$$,
  '22023', null, 'an id above 1024 characters is rejected'
);

-- Yeniden yetkilendirme ve yeniden bağlanma.
select lives_ok(
  $$select public.set_google_calendar_display_calendars(array['a@example.com', 'family@group.calendar.google.com'])$$,
  'owner chooses two calendars'
);
select lives_ok(
  $$select public.mark_google_calendar_needs_reauth('invalid_grant')$$,
  'connection needs reauth'
);
select is(
  public.get_google_calendar_display_settings(),
  '{"connected": true, "status": "needs_reauth", "calendar_ids": ["a@example.com", "family@group.calendar.google.com"]}'::jsonb,
  'needs_reauth reports the status and keeps the selection'
);
select lives_ok(
  $$select public.save_google_calendar_connection('sub-a', 'a@example.com', array['openid'], 'cipher-a-2', 'k1')$$,
  'owner reconnects the same Google account'
);
select is(
  public.get_google_calendar_display_settings() -> 'calendar_ids',
  '["a@example.com", "family@group.calendar.google.com"]'::jsonb,
  'reconnecting the same account keeps the selection'
);
-- Eski (tek hesap) save: farklı Google hesabı varsayılan hesabın yerine geçer ve seçim varsayılana döner
-- (20261123100000; yeni kod save_google_calendar_account ile ayrı hesap ekler).
select lives_ok(
  $$select public.save_google_calendar_connection('sub-other', 'other@example.com', array['openid'], 'cipher-a-3', 'k1')$$,
  'owner connects a different Google account'
);
select is(
  public.get_google_calendar_display_settings(),
  '{"connected": true, "status": "active", "calendar_ids": null}'::jsonb,
  'switching Google accounts resets the selection to the default'
);
select lives_ok(
  $$select public.set_google_calendar_display_calendars(array['other@example.com'])$$,
  'owner chooses a calendar of the new account'
);

-- Başka kullanıcı (B) A'nın seçimini göremez ve değiştiremez.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000012', false);
end;
$$;

select is(
  public.set_google_calendar_display_calendars(array['stolen']),
  false,
  'another user has nothing to change'
);

reset role;
select is(
  (
    select array_to_string(display_calendar_ids, ',')
    from app_private.google_calendar_connections
    where user_id = '90000000-0000-0000-0000-000000000011'
  ),
  'other@example.com',
  'owner selection is unchanged after another user acts'
);

-- Bağlantı silinince seçim de gider.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000011', false);
end;
$$;
set role authenticated;

select lives_ok($$select public.delete_google_calendar_connection()$$, 'owner disconnects');
select is(
  public.get_google_calendar_display_settings(),
  '{"connected": false, "status": null, "calendar_ids": null}'::jsonb,
  'disconnecting removes the selection with the connection'
);

-- Oturumsuz çağrılar ve anon rolü.
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select throws_ok(
  $$select public.get_google_calendar_display_settings()$$,
  '42501', null, 'display settings require an authenticated user'
);

reset role;

do $$
begin
  delete from auth.users
  where id in ('90000000-0000-0000-0000-000000000011', '90000000-0000-0000-0000-000000000012');
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
