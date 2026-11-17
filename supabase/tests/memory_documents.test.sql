-- Lumi bellek belgesi: tablo yetkileri ve RLS, RPC güvenlik biçimi, sürüm denetimli yazma (save_memory_document),
-- eski kayıtların taşınma sırası, uzunluk ve kaynak kuralları, kapalı bellek, son 30 sürüm, günlük revizyon hakkı,
-- eski user_memories tablosunun salt okunur olması ve ai_logs alanları. Dosya tek transaction'dır ve sonunda geri alınır.
--
-- Kullanıcılar: A (...0001, eski kaydı var), B (...0002, eski kaydı yok), C (...0003, başka kullanıcının mesajı).

begin;

create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(55);

do $$
declare
  test_user uuid;
begin
  foreach test_user in array array[
    'a8000000-0000-0000-0000-000000000001'::uuid,
    'a8000000-0000-0000-0000-000000000002'::uuid,
    'a8000000-0000-0000-0000-000000000003'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@memory.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('test.a', 'a8000000-0000-0000-0000-000000000001', false);
  perform set_config('test.b', 'a8000000-0000-0000-0000-000000000002', false);
  perform set_config('request.jwt.claim.sub', '', false);

  -- A'nın eski (satır satır) belleği: biri aktif, biri silinmiş.
  insert into public.user_memories (user_id, type, content, importance, source, deleted_at) values
    ('a8000000-0000-0000-0000-000000000001', 'communication_style', 'Kısa cevap seviyorum', 5, 'explicit_user', null),
    ('a8000000-0000-0000-0000-000000000001', 'preference', 'Eski silinmiş not', 3, 'explicit_user', now());

  insert into public.ai_threads (id, user_id, title) values
    ('a8000000-0000-0000-0000-000000000a01', 'a8000000-0000-0000-0000-000000000001', 'A sohbet'),
    ('a8000000-0000-0000-0000-000000000c01', 'a8000000-0000-0000-0000-000000000003', 'C sohbet');

  insert into public.ai_messages (id, thread_id, user_id, role, content) values
    ('a8000000-0000-0000-0000-000000001101', 'a8000000-0000-0000-0000-000000000a01', 'a8000000-0000-0000-0000-000000000001', 'user', 'kısa cevap seviyorum'),
    ('a8000000-0000-0000-0000-000000001102', 'a8000000-0000-0000-0000-000000000a01', 'a8000000-0000-0000-0000-000000000001', 'assistant', 'not aldım'),
    ('a8000000-0000-0000-0000-000000003101', 'a8000000-0000-0000-0000-000000000c01', 'a8000000-0000-0000-0000-000000000003', 'user', 'C mesajı');
end;
$$;

-- Yetkiler -------------------------------------------------------------------------------------------------------

select has_table('public', 'user_memory_documents', 'memory document table exists');
select has_table('public', 'user_memory_revisions', 'memory revision table exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.user_memory_documents'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.user_memory_revisions'::regclass),
  'both tables have RLS enabled'
);
select ok(
  has_table_privilege('authenticated', 'public.user_memory_documents', 'SELECT')
  and not has_table_privilege('authenticated', 'public.user_memory_documents', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  and has_table_privilege('authenticated', 'public.user_memory_revisions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.user_memory_revisions', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'authenticated can only read (writes go through RPCs)'
);
select ok(
  not has_table_privilege('anon', 'public.user_memory_documents', 'SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('anon', 'public.user_memory_revisions', 'SELECT,INSERT,UPDATE,DELETE'),
  'anon has no privilege on the memory tables'
);
select is(
  (select count(*)::bigint from pg_policies where schemaname = 'public' and tablename in ('user_memory_documents', 'user_memory_revisions')),
  2::bigint,
  'only the two select-own policies exist'
);
select ok(
  has_table_privilege('authenticated', 'public.user_memories', 'SELECT')
  and not has_table_privilege('authenticated', 'public.user_memories', 'INSERT')
  and not has_table_privilege('authenticated', 'public.user_memories', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.user_memories', 'DELETE'),
  'legacy user_memories is read-only for authenticated'
);
select is(
  (select count(*)::bigint from pg_policies where schemaname = 'public' and tablename = 'user_memories'),
  1::bigint,
  'legacy user_memories keeps only the select policy'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in ('save_memory_document', 'set_memory_enabled', 'claim_memory_revision')
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  6::bigint,
  'memory RPCs and private bodies are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('save_memory_document', 'set_memory_enabled', 'claim_memory_revision')
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  3::bigint,
  'private bodies are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('save_memory_document', 'set_memory_enabled', 'claim_memory_revision')
      and not proc.prosecdef
  ),
  3::bigint,
  'public wrappers are security invoker'
);

-- ai_logs --------------------------------------------------------------------------------------------------------

select lives_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success, memory_adds, memory_replaces, memory_deletes) values (%L, '/api/ai/chat', 'memory_revision', true, 1, 0, 2)$$, current_setting('test.a')),
  'ai_logs accepts memory_revision with op counts'
);
select lives_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success) values (%L, '/api/ai/memory', 'memory_migration', true)$$, current_setting('test.a')),
  'ai_logs accepts memory_migration'
);
select lives_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success) values (%L, '/api/ai/weekly-review', 'weekly_review', true), (%L, '/api/ai/actions', 'ai_action', true), (%L, '/api/ai/chat', 'memory_remember', true)$$, current_setting('test.a'), current_setting('test.a'), current_setting('test.a')),
  'earlier route types are kept'
);
select throws_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success) values (%L, '/x', 'memory_dump', true)$$, current_setting('test.a')),
  '23514', null, 'ai_logs still rejects unknown route types'
);
select throws_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success, memory_deletes) values (%L, '/x', 'memory_revision', true, -1)$$, current_setting('test.a')),
  '23514', null, 'memory op counts cannot be negative'
);

-- Oturum yok -----------------------------------------------------------------------------------------------------

set role authenticated;

select throws_ok($$select public.save_memory_document(0, '', '[]', 'settings')$$, '42501', null, 'saving requires a session');
select throws_ok($$select public.set_memory_enabled(false)$$, '42501', null, 'switching requires a session');
select throws_ok($$select public.claim_memory_revision()$$, '42501', null, 'claiming requires a session');

-- A: eski kayıtlar taşınmadan yazılamaz -------------------------------------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.a'), false);

select throws_ok(
  $$insert into public.user_memories (user_id, type, content) values (auth.uid(), 'preference', 'yeni')$$,
  '42501', null, 'legacy table no longer accepts inserts'
);
select is(
  (select count(*)::bigint from public.user_memories where deleted_at is null),
  1::bigint,
  'legacy rows stay readable'
);
select throws_ok(
  $$select public.save_memory_document(0, E'## Tercihler\n- Çay seviyor.', '[]', 'chat')$$,
  '55000', null, 'a chat write before migrating legacy memories is rejected'
);
select throws_ok(
  $$select public.save_memory_document(0, E'## Tercihler\n- Çay seviyor.', '[]', 'nonsense')$$,
  '22023', null, 'unknown sources are rejected'
);
select throws_ok(
  $$select public.save_memory_document(0, E'## Tercihler\n- Çay\tseviyor.', '[]', 'migration')$$,
  '22023', null, 'control characters other than newlines are rejected'
);
select throws_ok(
  $$select public.save_memory_document(0, repeat('a', 16001), '[]', 'migration')$$,
  '22023', null, 'even a migration cannot exceed 16000 characters'
);
select throws_ok(
  $$select public.save_memory_document(0, 'x', '{"op":"add"}', 'migration')$$,
  '22023', null, 'ops must be an array'
);

select is(
  (public.save_memory_document(0, E'## İletişim\n- Kısa cevap istiyor.', '[]', 'migration') ->> 'version')::integer,
  1,
  'migration writes version 1'
);
select ok(
  (select legacy_migrated_at is not null and content = E'## İletişim\n- Kısa cevap istiyor.' and enabled from public.user_memory_documents),
  'migration marks the legacy memories as migrated'
);
select throws_ok(
  $$select public.save_memory_document(1, E'## İletişim\n- Kısa cevap istiyor.', '[]', 'migration')$$,
  '55000', null, 'a second migration is rejected'
);

-- Sürüm denetimi ve kayıt ---------------------------------------------------------------------------------------

select throws_ok(
  $$select public.save_memory_document(0, E'## Tercihler\n- Çay seviyor.', '[]', 'chat')$$,
  '40001', null, 'a stale expected version is a conflict'
);
select is(
  (
    public.save_memory_document(
      1,
      E'## İletişim\n- Kısa cevap istiyor.\n\n## Tercihler\n- Çay seviyor.',
      '[{"kind":"add","section":"Tercihler","after":"Çay seviyor."}]',
      'chat',
      'a8000000-0000-0000-0000-000000001101'
    ) ->> 'version'
  )::integer,
  2,
  'a chat write with the current version succeeds'
);
select ok(
  (
    select source = 'chat'
      and user_message_id = 'a8000000-0000-0000-0000-000000001101'
      and ops -> 0 ->> 'kind' = 'add'
    from public.user_memory_revisions
    where version = 2
  ),
  'the revision keeps the snapshot, ops, source and user message'
);
select throws_ok(
  $$select public.save_memory_document(2, 'x', '[]', 'chat', 'a8000000-0000-0000-0000-000000001102')$$,
  '22023', null, 'the linked message must be a user message'
);
select throws_ok(
  $$select public.save_memory_document(2, 'x', '[]', 'chat', 'a8000000-0000-0000-0000-000000003101')$$,
  '22023', null, 'the linked message must belong to the caller'
);
select throws_ok(
  $$select public.save_memory_document(2, repeat('a', 6001), '[]', 'settings')$$,
  '22023', null, 'documents are capped at 6000 characters'
);
select throws_ok(
  $$update public.user_memory_documents set content = 'hack' where user_id = auth.uid()$$,
  '42501', null, 'the document cannot be updated directly'
);
select throws_ok(
  $$insert into public.user_memory_revisions (user_id, version, content, source) values (auth.uid(), 99, 'x', 'settings')$$,
  '42501', null, 'revisions cannot be inserted directly'
);

-- Kapalı bellek -------------------------------------------------------------------------------------------------

select is(public.set_memory_enabled(false), false, 'memory can be switched off');
select throws_ok(
  $$select public.save_memory_document(2, 'x', '[]', 'chat')$$,
  '55000', null, 'chat cannot write while memory is off'
);
select throws_ok(
  $$select public.save_memory_document(2, 'x', '[]', 'explicit_command')$$,
  '55000', null, 'explicit commands cannot write while memory is off'
);
select is(
  (public.save_memory_document(2, E'## Tercihler\n- Çay seviyor.', '[]', 'settings') ->> 'version')::integer,
  3,
  'the user can still edit the document in settings while memory is off'
);
select is(public.set_memory_enabled(true), true, 'memory can be switched back on');

-- Son 30 sürüm --------------------------------------------------------------------------------------------------

do $$
declare
  current_version integer;
begin
  for step in 1..35 loop
    select version into current_version from public.user_memory_documents;
    perform public.save_memory_document(current_version, format(E'## Tercihler\n- Not %s.', step), '[]', 'settings');
  end loop;
end;
$$;

select is((select version from public.user_memory_documents), 38, 'every write increments the version');
select is((select count(*)::bigint from public.user_memory_revisions), 30::bigint, 'only the last 30 revisions are kept');
select is((select min(version) from public.user_memory_revisions), 9, 'the oldest kept revision is version 9');

-- Uzun belge yalnız kısalabilir ---------------------------------------------------------------------------------

reset role;
update public.user_memory_documents set content = repeat('a', 7000) where user_id = current_setting('test.a')::uuid;
set role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.a'), false);

select is(
  (public.save_memory_document(38, repeat('a', 6500), '[]', 'chat') ->> 'version')::integer,
  39,
  'an over-long (migrated) document can be shortened'
);
select throws_ok(
  $$select public.save_memory_document(39, repeat('a', 6600), '[]', 'chat')$$,
  '22023', null, 'an over-long document cannot grow'
);

-- Günlük revizyon hakkı -----------------------------------------------------------------------------------------

select is((public.claim_memory_revision() ->> 'count')::integer, 1, 'the first claim of the day counts 1');

do $$
begin
  for step in 2..30 loop
    perform public.claim_memory_revision();
  end loop;
end;
$$;

select ok(
  (select (result ->> 'allowed')::boolean = false and (result ->> 'count')::integer = 30 from (select public.claim_memory_revision() as result) claim),
  'the 31st claim of the day is refused'
);
select throws_ok(
  $$update public.ai_usage_daily set memory_revision_count = 0 where user_id = auth.uid()$$,
  '42501', null, 'the counter cannot be reset by the user'
);

-- B: başka kullanıcı --------------------------------------------------------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.b'), false);

select is((select count(*)::bigint from public.user_memory_documents), 0::bigint, 'another user cannot read the owner document');
select is((select count(*)::bigint from public.user_memory_revisions), 0::bigint, 'another user cannot read the owner revisions');
select is(
  (public.save_memory_document(0, E'## Hedefler\n- Haftada 3 gün spor.', '[]', 'chat') ->> 'version')::integer,
  1,
  'a user without legacy memories writes without a migration'
);
select ok(
  (select legacy_migrated_at is not null from public.user_memory_documents),
  'the first write marks a user without legacy memories as migrated'
);
select is((public.claim_memory_revision() ->> 'count')::integer, 1, 'each user has their own revision counter');

reset role;

select * from finish();

rollback;
