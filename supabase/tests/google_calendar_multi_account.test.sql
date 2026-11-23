create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(97);

-- Çok Google hesabı (20261123100000): hesap kimlikli RPC'ler, en çok 3 hesap, tek varsayılan ve devri, Plan/Bugün
-- seçiminde toplam 10, eski parametresiz RPC'lerin varsayılan hesaba bakması ve başka kullanıcı izolasyonu.
-- 90000000-...-0021 sahibi (A), ...-0022 başka kullanıcı (B). Hesap kimlikleri test.acct_* ayarlarında tutulur.
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in ('90000000-0000-0000-0000-000000000021', '90000000-0000-0000-0000-000000000022');

  foreach test_user in array array[
    '90000000-0000-0000-0000-000000000021'::uuid,
    '90000000-0000-0000-0000-000000000022'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@google-multi-account.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

-- Şema, kısıtlar ve yetki sınırları.
select col_is_pk('app_private', 'google_calendar_connections', 'id', 'connection rows are keyed by id');
select col_is_unique(
  'app_private', 'google_calendar_connections', array['user_id', 'google_sub']::name[],
  'a Google account is unique per user'
);
select ok(
  exists (
    select 1
    from pg_index index_row
    join pg_class index_class on index_class.oid = index_row.indexrelid
    where index_row.indrelid = 'app_private.google_calendar_connections'::regclass
      and index_class.relname = 'google_calendar_connections_one_default_idx'
      and index_row.indisunique
      and index_row.indpred is not null
  ),
  'one default account per user is a partial unique index'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in (
        'list_google_calendar_accounts', 'get_google_calendar_account_credentials', 'save_google_calendar_account',
        'replace_google_calendar_account_token', 'mark_google_calendar_account_needs_reauth',
        'delete_google_calendar_account', 'set_google_calendar_default_account',
        'set_google_calendar_account_display_calendars', 'set_google_calendar_display_selections'
      )
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  18::bigint,
  'account RPCs and private bodies are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in (
        'list_google_calendar_accounts', 'get_google_calendar_account_credentials', 'save_google_calendar_account',
        'replace_google_calendar_account_token', 'mark_google_calendar_account_needs_reauth',
        'delete_google_calendar_account', 'set_google_calendar_default_account',
        'set_google_calendar_account_display_calendars', 'set_google_calendar_display_selections'
      )
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  9::bigint,
  'private account RPCs are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in (
        'list_google_calendar_accounts', 'get_google_calendar_account_credentials', 'save_google_calendar_account',
        'replace_google_calendar_account_token', 'mark_google_calendar_account_needs_reauth',
        'delete_google_calendar_account', 'set_google_calendar_default_account',
        'set_google_calendar_account_display_calendars', 'set_google_calendar_display_selections'
      )
      and not proc.prosecdef
  ),
  9::bigint,
  'public account wrappers are security invoker'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in (
        'google_calendar_default_account_id', 'google_calendar_display_total',
        'ensure_google_calendar_default_account', 'clean_google_calendar_scopes',
        'clean_google_calendar_display_ids'
      )
      and not has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  5::bigint,
  'private account helpers are not callable by Data API roles'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, status, is_default)
    values ('90000000-0000-0000-0000-000000000021', 'sub-x', 'x@example.com', '{}', 'needs_reauth', true),
           ('90000000-0000-0000-0000-000000000021', 'sub-y', 'y@example.com', '{}', 'needs_reauth', true)$$,
  '23505', null, 'a user cannot have two default accounts'
);
select throws_ok(
  $$insert into app_private.google_calendar_connections (user_id, google_sub, google_email, scopes, status)
    values ('90000000-0000-0000-0000-000000000021', 'sub-x', 'x@example.com', '{}', 'needs_reauth'),
           ('90000000-0000-0000-0000-000000000021', 'sub-x', 'x2@example.com', '{}', 'needs_reauth')$$,
  '23505', null, 'a user cannot store the same Google account twice'
);

-- Sahip (A): hesap ekleme ve yeniden bağlama.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000021', false);
end;
$$;
set role authenticated;

select is(
  (select count(*)::bigint from public.list_google_calendar_accounts()),
  0::bigint,
  'the account list is empty without a connection'
);
select is(
  public.get_google_calendar_account_credentials(),
  null::jsonb,
  'default credentials are null without a connection'
);
select is(
  public.save_google_calendar_account(
    'sub-a', ' a@example.com ',
    array['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'],
    'cipher-a-1', 'k1'
  ) - 'id',
  '{"created": true, "is_default": true}'::jsonb,
  'the first account is created as the default'
);
do $$
begin
  perform set_config('test.acct_a', (select id::text from public.list_google_calendar_accounts() where google_sub = 'sub-a'), false);
end;
$$;
select is(
  public.save_google_calendar_account(
    'sub-b', 'b@example.com',
    array['https://www.googleapis.com/auth/tasks', 'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'],
    'cipher-b-1', 'k1'
  ) - 'id',
  '{"created": true, "is_default": false}'::jsonb,
  'a second Google account is added without becoming the default'
);
do $$
begin
  perform set_config('test.acct_b', (select id::text from public.list_google_calendar_accounts() where google_sub = 'sub-b'), false);
end;
$$;
select is(
  public.save_google_calendar_account(
    'sub-a', 'a@example.com',
    array['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'],
    'cipher-a-2', 'k1'
  ),
  jsonb_build_object('id', current_setting('test.acct_a')::uuid, 'created', false, 'is_default', true),
  'reconnecting the same Google account updates its row'
);
select is(
  (
    select string_agg(google_email || ':' || google_sub || ':' || status || ':' || is_default::text, ',' order by created_at)
    from public.list_google_calendar_accounts()
  ),
  'a@example.com:sub-a:active:true,b@example.com:sub-b:active:false',
  'the account list shows each account with its default flag'
);
select is(
  (select array_agg(id::text) from public.list_google_calendar_accounts()),
  array[current_setting('test.acct_a'), current_setting('test.acct_b')],
  'accounts are listed oldest first'
);
select ok(
  position('cipher-' in (select string_agg(account::text, ',') from public.list_google_calendar_accounts() as account)) = 0,
  'the account list never returns encrypted tokens'
);
select is(
  public.get_google_calendar_account_credentials(current_setting('test.acct_b')::uuid) - 'id',
  '{"status": "active", "ciphertext": "cipher-b-1", "key_id": "k1", "google_sub": "sub-b", "google_email": "b@example.com", "is_default": false, "scopes": ["https://www.googleapis.com/auth/calendar.calendarlist.readonly", "https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/tasks"]}'::jsonb,
  'credentials by id return that account'
);
select is(
  public.get_google_calendar_account_credentials() ->> 'id',
  current_setting('test.acct_a'),
  'credentials without an id resolve to the default account'
);
select is(
  public.get_google_calendar_status() ->> 'email',
  'a@example.com',
  'legacy status reads the default account'
);
select is(
  public.get_google_calendar_credentials() ->> 'ciphertext',
  'cipher-a-2',
  'legacy credentials read the default account'
);

-- En çok 3 hesap.
select is(
  public.save_google_calendar_account(
    'sub-c', 'c@example.com', array['https://www.googleapis.com/auth/calendar.events'], 'cipher-c-1', 'k1'
  ) - 'id',
  '{"created": true, "is_default": false}'::jsonb,
  'a third Google account is added'
);
do $$
begin
  perform set_config('test.acct_c', (select id::text from public.list_google_calendar_accounts() where google_sub = 'sub-c'), false);
end;
$$;
select throws_ok(
  $$select public.save_google_calendar_account('sub-d', 'd@example.com', array['openid'], 'cipher-d-1', 'k1')$$,
  '54000', null, 'a fourth Google account is rejected with the limit code'
);
select lives_ok(
  $$select public.save_google_calendar_account('sub-b', 'b@example.com', array['https://www.googleapis.com/auth/calendar.events'], 'cipher-b-2', 'k1')$$,
  'an existing account can be reconnected at the limit'
);
select is(
  (select count(*)::bigint from public.list_google_calendar_accounts()),
  3::bigint,
  'the limit keeps three accounts'
);

-- Varsayılan hesap.
select is(
  public.set_google_calendar_default_account(current_setting('test.acct_b')::uuid),
  true,
  'owner can change the default account'
);
select is(
  (select string_agg(google_email, ',') from public.list_google_calendar_accounts() where is_default),
  'b@example.com',
  'exactly one account is the default'
);
select is(
  (public.get_google_calendar_status() ->> 'email') || ':' || (public.get_google_calendar_credentials() ->> 'ciphertext'),
  'b@example.com:cipher-b-2',
  'legacy RPCs follow the new default account'
);
select is(
  public.set_google_calendar_default_account(current_setting('test.acct_b')::uuid),
  true,
  'setting the same default again is harmless'
);
select is(
  public.set_google_calendar_default_account('00000000-0000-4000-8000-000000000000'),
  false,
  'an unknown account cannot become the default'
);

-- Plan/Bugün seçimi: bütün hesaplarda toplam en çok 10 (null = birincil takvim = 1).
select is(
  public.set_google_calendar_account_display_calendars(
    current_setting('test.acct_a')::uuid, array[' a@example.com ', 'team@group.calendar.google.com', 'a@example.com']
  ),
  true,
  'owner can choose calendars of one account'
);
select is(
  (select calendar_ids from public.list_google_calendar_accounts() where google_sub = 'sub-a'),
  array['a@example.com', 'team@group.calendar.google.com'],
  'ids are trimmed and deduplicated per account'
);
select throws_ok(
  $$select public.set_google_calendar_account_display_calendars(
    current_setting('test.acct_b')::uuid, (select array_agg('b-' || n) from generate_series(1, 8) as n)
  )$$,
  '54000', null, 'a selection above 10 calendars in total is rejected'
);
select is(
  public.set_google_calendar_account_display_calendars(
    current_setting('test.acct_b')::uuid, (select array_agg('b-' || n) from generate_series(1, 7) as n)
  ),
  true,
  'a selection of exactly 10 calendars in total is accepted'
);
select is(
  public.set_google_calendar_account_display_calendars(current_setting('test.acct_c')::uuid, array['c@example.com']),
  true,
  'replacing a default selection with one calendar keeps the total'
);
select throws_ok(
  $$select public.set_google_calendar_account_display_calendars(current_setting('test.acct_c')::uuid, array['c@example.com', 'c-2'])$$,
  '54000', null, 'growing another account above the total is rejected'
);
select is(
  public.set_google_calendar_account_display_calendars(current_setting('test.acct_c')::uuid, '{}'),
  true,
  'owner can hide every calendar of one account'
);
select throws_ok(
  $$select public.set_google_calendar_account_display_calendars(
    current_setting('test.acct_c')::uuid, (select array_agg('c-' || n) from generate_series(1, 11) as n)
  )$$,
  '22023', null, 'more than 10 calendars in one call are invalid'
);
select throws_ok(
  $$select public.set_google_calendar_account_display_calendars(current_setting('test.acct_c')::uuid, array['two words'])$$,
  '22023', null, 'an id with whitespace is invalid'
);
select is(
  public.set_google_calendar_account_display_calendars('00000000-0000-4000-8000-000000000000', array['x']),
  false,
  'an unknown account has no selection to change'
);

-- Birden çok hesabın seçimi tek işlemde: yalnız sonuç toplamı denetlenir.
-- Durum: A 2 takvim, B 7, C hiçbiri (toplam 9).
select is(
  public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'), 'calendar_ids', jsonb_build_array('a@example.com')),
    jsonb_build_object('account_id', current_setting('test.acct_b'), 'calendar_ids',
      (select jsonb_agg('b-' || n) from generate_series(1, 9) as n))
  )),
  true,
  'moving a calendar between accounts is saved at once when the final total fits'
);
select is(
  (
    select string_agg(google_sub || '=' || coalesce(cardinality(calendar_ids)::text, 'null'), ',' order by created_at)
    from public.list_google_calendar_accounts()
  ),
  'sub-a=1,sub-b=9,sub-c=0',
  'the batch writes every listed account'
);
select throws_ok(
  $$select public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'), 'calendar_ids', jsonb_build_array('a@example.com', 'a-2'))
  ))$$,
  '54000', null, 'a batch is rejected when unlisted accounts push the total above 10'
);
select is(
  public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'), 'calendar_ids', null),
    jsonb_build_object('account_id', '00000000-0000-4000-8000-000000000000', 'calendar_ids', null)
  )),
  false,
  'a batch with an unknown account changes nothing'
);
select is(
  (select cardinality(calendar_ids) from public.list_google_calendar_accounts() where google_sub = 'sub-a'),
  1,
  'rejected batches leave the selection unchanged'
);
select throws_ok(
  $$select public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'), 'calendar_ids', null),
    jsonb_build_object('account_id', current_setting('test.acct_a'), 'calendar_ids', '[]'::jsonb)
  ))$$,
  '22023', null, 'a batch cannot list the same account twice'
);
select throws_ok(
  $$select public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'), 'calendar_ids', jsonb_build_array('a@example.com', 7))
  ))$$,
  '22023', null, 'a batch rejects a non-string calendar id'
);
select throws_ok(
  $$select public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'))
  ))$$,
  '22023', null, 'a batch item needs the calendar_ids key'
);
select throws_ok(
  $$select public.set_google_calendar_display_selections('[]'::jsonb)$$,
  '22023', null, 'an empty batch is invalid'
);
select is(
  public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'),
      'calendar_ids', jsonb_build_array(' a@example.com ', 'team@group.calendar.google.com')),
    jsonb_build_object('account_id', current_setting('test.acct_b'), 'calendar_ids',
      (select jsonb_agg('b-' || n) from generate_series(1, 7) as n))
  )),
  true,
  'owner can save several accounts back in one batch'
);
select is(
  (select calendar_ids from public.list_google_calendar_accounts() where google_sub = 'sub-a'),
  array['a@example.com', 'team@group.calendar.google.com'],
  'batch ids are trimmed and keep their order'
);

-- Toplam doluyken eklenen hesap hiçbir takvimini göstermeden başlar.
select is(
  public.delete_google_calendar_account(current_setting('test.acct_c')::uuid),
  true,
  'owner can delete a non-default account'
);
select is(
  public.set_google_calendar_account_display_calendars(
    current_setting('test.acct_b')::uuid, (select array_agg('b-' || n) from generate_series(1, 8) as n)
  ),
  true,
  'the freed slot can be used by another account'
);
select is(
  public.save_google_calendar_account(
    'sub-c', 'c@example.com', array['https://www.googleapis.com/auth/calendar.events'], 'cipher-c-2', 'k1'
  ) - 'id',
  '{"created": true, "is_default": false}'::jsonb,
  'a removed account can be added again'
);
do $$
begin
  perform set_config('test.acct_c', (select id::text from public.list_google_calendar_accounts() where google_sub = 'sub-c'), false);
end;
$$;
select is(
  (select calendar_ids from public.list_google_calendar_accounts() where google_sub = 'sub-c'),
  '{}'::text[],
  'a new account shows no calendar when the total is already 10'
);

-- Hesap kimlikli compare-and-swap.
select is(
  public.replace_google_calendar_account_token(current_setting('test.acct_b')::uuid, 'cipher-b-3', 'k2', 'not-the-current-token'),
  false,
  'replace refuses when the expected token does not match'
);
select is(
  public.replace_google_calendar_account_token(current_setting('test.acct_b')::uuid, 'cipher-b-3', 'k2', null),
  false,
  'replace refuses a null expected token'
);
select is(
  public.replace_google_calendar_account_token(current_setting('test.acct_b')::uuid, 'cipher-b-3', 'k2', 'cipher-b-2'),
  true,
  'replace swaps the token of the given account'
);
select is(
  (public.get_google_calendar_account_credentials(current_setting('test.acct_b')::uuid) ->> 'ciphertext')
    || ':' || (public.get_google_calendar_account_credentials(current_setting('test.acct_b')::uuid) ->> 'key_id')
    || ':' || (public.get_google_calendar_account_credentials(current_setting('test.acct_a')::uuid) ->> 'ciphertext'),
  'cipher-b-3:k2:cipher-a-2',
  'replace changes only the given account'
);

-- Hesap kimlikli yeniden yetkilendirme işareti.
select is(
  public.mark_google_calendar_account_needs_reauth(current_setting('test.acct_a')::uuid, 'invalid_grant', 'stale-token'),
  false,
  'mark with a stale expected token changes nothing'
);
select is(
  public.mark_google_calendar_account_needs_reauth(current_setting('test.acct_a')::uuid, 'invalid_grant'),
  true,
  'owner can mark one account as needing reauth'
);
select is(
  (
    select string_agg(google_email || ':' || status || ':' || coalesce(last_error, '-'), ',' order by created_at)
    from public.list_google_calendar_accounts()
  ),
  'a@example.com:needs_reauth:invalid_grant,b@example.com:active:-,c@example.com:active:-',
  'only the marked account needs reauth'
);
select is(
  (select cardinality(calendar_ids) from public.list_google_calendar_accounts() where google_sub = 'sub-a'),
  2,
  'needs_reauth keeps the account selection'
);
select is(
  public.replace_google_calendar_account_token(current_setting('test.acct_a')::uuid, 'cipher-a-x', 'k2', 'cipher-a-2'),
  false,
  'replace cannot revive a needs_reauth account'
);
select throws_ok(
  $$select public.mark_google_calendar_account_needs_reauth(current_setting('test.acct_a')::uuid, 'token revoked')$$,
  '22023', null, 'mark rejects an unknown reason'
);

-- Varsayılan hesap silinince kalan en eski hesap varsayılan olur.
select is(
  public.delete_google_calendar_account(current_setting('test.acct_b')::uuid),
  true,
  'owner can delete the default account'
);
select is(
  (select string_agg(google_email, ',') from public.list_google_calendar_accounts() where is_default),
  'a@example.com',
  'the oldest remaining account becomes the default'
);
select is(
  public.get_google_calendar_display_settings() ->> 'status',
  'needs_reauth',
  'legacy display settings follow the new default account'
);
select is(
  public.delete_google_calendar_account(current_setting('test.acct_b')::uuid),
  false,
  'deleting again finds nothing'
);

-- Eski parametresiz yazmalar (yayın penceresi ya da geri dönüş): varsayılan hesap.
select lives_ok(
  $$select public.save_google_calendar_connection('sub-c', 'c@example.com', array['openid'], 'cipher-c-3', 'k1')$$,
  'legacy save of an existing account runs'
);
select is(
  (select string_agg(google_email || ':' || is_default::text, ',' order by created_at) from public.list_google_calendar_accounts()),
  'a@example.com:false,c@example.com:true',
  'legacy save makes the reconnected account the default'
);
select lives_ok(
  $$select public.save_google_calendar_connection('sub-z', 'z@example.com', array['openid'], 'cipher-z-1', 'k1')$$,
  'legacy save of another Google account runs'
);
select is(
  (
    select string_agg(
      google_email || ':' || is_default::text || ':' || coalesce(array_to_string(calendar_ids, '|'), 'null'), ',' order by created_at
    )
    from public.list_google_calendar_accounts()
  ),
  'a@example.com:false:a@example.com|team@group.calendar.google.com,z@example.com:true:null',
  'legacy save replaces the default account in place and resets its selection'
);
select is(
  (select id::text from public.list_google_calendar_accounts() where google_sub = 'sub-z'),
  current_setting('test.acct_c'),
  'legacy account replacement keeps the row and its id'
);
select lives_ok(
  $$select public.save_google_calendar_account('sub-a', 'a@example.com', array['https://www.googleapis.com/auth/calendar.events'], 'cipher-a-3', 'k1')$$,
  'owner reconnects the non-default account'
);
select lives_ok(
  $$select public.mark_google_calendar_needs_reauth('invalid_grant')$$,
  'legacy mark without an expected token runs'
);
select is(
  (select string_agg(google_email || ':' || status, ',' order by created_at) from public.list_google_calendar_accounts()),
  'a@example.com:active,z@example.com:needs_reauth',
  'legacy mark without an expected token marks only the default account'
);
select lives_ok(
  $$select public.mark_google_calendar_needs_reauth('decrypt_failed', 'cipher-a-3')$$,
  'legacy mark with an expected token runs'
);
select is(
  (select status || ':' || last_error from public.list_google_calendar_accounts() where google_sub = 'sub-a'),
  'needs_reauth:decrypt_failed',
  'legacy mark with an expected token marks the account holding that token'
);
select is(
  public.delete_google_calendar_connection(),
  true,
  'legacy delete removes the default account'
);
select is(
  (select string_agg(google_email || ':' || is_default::text, ',') from public.list_google_calendar_accounts()),
  'a@example.com:true',
  'legacy delete leaves the other account as the default'
);
select is(
  public.set_google_calendar_display_calendars(array['a@example.com']),
  true,
  'legacy selection write targets the default account'
);

-- Başka kullanıcı (B) A'nın hesaplarına kimlikle de erişemez.
do $$
begin
  perform set_config('request.jwt.claim.sub', '90000000-0000-0000-0000-000000000022', false);
end;
$$;

select is(
  (select count(*)::bigint from public.list_google_calendar_accounts()),
  0::bigint,
  'another user does not see the owner accounts'
);
select is(
  public.get_google_calendar_account_credentials(current_setting('test.acct_a')::uuid),
  null::jsonb,
  'another user cannot read the owner encrypted token by id'
);
select is(
  public.replace_google_calendar_account_token(current_setting('test.acct_a')::uuid, 'stolen', 'kx', 'cipher-a-3'),
  false,
  'another user cannot replace the owner token by id'
);
select is(
  public.mark_google_calendar_account_needs_reauth(current_setting('test.acct_a')::uuid, 'invalid_grant'),
  false,
  'another user cannot mark the owner account'
);
select is(
  public.set_google_calendar_default_account(current_setting('test.acct_a')::uuid),
  false,
  'another user cannot make the owner account a default'
);
select is(
  public.set_google_calendar_account_display_calendars(current_setting('test.acct_a')::uuid, array['stolen']),
  false,
  'another user cannot change the owner selection'
);
select is(
  public.set_google_calendar_display_selections(jsonb_build_array(
    jsonb_build_object('account_id', current_setting('test.acct_a'), 'calendar_ids', jsonb_build_array('stolen'))
  )),
  false,
  'another user cannot change the owner selection in a batch'
);
select is(
  public.delete_google_calendar_account(current_setting('test.acct_a')::uuid),
  false,
  'another user cannot delete the owner account'
);
select is(
  public.save_google_calendar_account('sub-a', 'a@example.com', array['openid'], 'cipher-other-1', 'k1') - 'id',
  '{"created": true, "is_default": true}'::jsonb,
  'another user can connect the same Google account to their own LumiMate account'
);

reset role;
select is(
  (
    select string_agg(google_sub || ':' || status || ':' || array_to_string(display_calendar_ids, '|'), ',')
    from app_private.google_calendar_connections
    where user_id = '90000000-0000-0000-0000-000000000021'
  ),
  'sub-a:needs_reauth:a@example.com',
  'owner accounts are unchanged after another user acts'
);

-- Oturumsuz çağrılar ve anon rolü.
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;
set role authenticated;

select throws_ok(
  $$select count(*) from public.list_google_calendar_accounts()$$,
  '42501', null, 'account reads require an authenticated user'
);
select throws_ok(
  $$select public.save_google_calendar_account('sub', 'x@example.com', array['openid'], 'cipher', 'k1')$$,
  '42501', null, 'account writes require an authenticated user'
);

reset role;
set role anon;

select throws_ok(
  $$select count(*) from public.list_google_calendar_accounts()$$,
  '42501', null, 'anon cannot list accounts'
);
select throws_ok(
  $$select public.get_google_calendar_account_credentials()$$,
  '42501', null, 'anon cannot read account credentials'
);

reset role;

-- Kullanıcı silinince bütün hesapları silinir.
delete from auth.users
where id = '90000000-0000-0000-0000-000000000021';

select is(
  (select count(*)::bigint from app_private.google_calendar_connections where user_id = '90000000-0000-0000-0000-000000000021'),
  0::bigint,
  'deleting the auth user deletes every account'
);

do $$
begin
  delete from auth.users
  where id in ('90000000-0000-0000-0000-000000000021', '90000000-0000-0000-0000-000000000022');
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
