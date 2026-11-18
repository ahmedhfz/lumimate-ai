create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(14);

-- anon public tablolarda tablo ya da kolon düzeyinde hiçbir yetkiye sahip değil.
select is_empty(
  $$
    select relation.relname
    from pg_class relation
    where relation.relnamespace = 'public'::regnamespace
      and relation.relkind in ('r', 'p', 'v', 'm', 'f')
      and (
        has_table_privilege('anon', relation.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        or has_any_column_privilege('anon', relation.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
      )
  $$,
  'anon has no privilege on any public table'
);

select is_empty(
  $$
    select relation.relname
    from pg_class relation
    where relation.relnamespace = 'public'::regnamespace
      and relation.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege('authenticated', relation.oid, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  $$,
  'authenticated has no truncate, references, trigger or maintain privilege on public tables'
);

-- Görev, etiket, progress ve eski planlama tablolarına yazma yalnız RPC'lerden geçer.
select is_empty(
  $$
    select table_name
    from unnest(array[
      'public.goals', 'public.habits', 'public.habit_logs', 'public.daily_checkins',
      'public.daily_plans', 'public.daily_plan_blocks', 'public.task_labels', 'public.task_label_links',
      'public.user_settings', 'public.tasks', 'public.profiles', 'public.xp_events', 'public.streaks',
      'public.ranks'
    ]) as table_name
    where has_table_privilege('authenticated', table_name, 'INSERT,UPDATE,DELETE')
  $$,
  'authenticated has no direct table-level write privilege on RPC-owned tables'
);

select ok(
  (
    select bool_and(has_table_privilege('authenticated', table_name, 'SELECT'))
    from unnest(array[
      'public.goals', 'public.habits', 'public.habit_logs', 'public.daily_checkins',
      'public.daily_plans', 'public.daily_plan_blocks', 'public.task_labels', 'public.task_label_links',
      'public.user_settings', 'public.tasks', 'public.profiles', 'public.xp_events', 'public.streaks',
      'public.ranks'
    ]) as table_name
  ),
  'authenticated keeps select on RPC-owned tables'
);

select ok(
  has_column_privilege('authenticated', 'public.profiles', 'display_name', 'UPDATE')
  and has_column_privilege('authenticated', 'public.profiles', 'onboarding_completed', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.profiles', 'total_xp', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.profiles', 'current_rank_id', 'UPDATE'),
  'profile column-level update grant is unchanged'
);

select ok(
  has_table_privilege('authenticated', 'public.ai_threads', 'INSERT')
  and has_column_privilege('authenticated', 'public.ai_messages', 'content', 'INSERT')
  and has_table_privilege('authenticated', 'public.ai_logs', 'INSERT')
  -- Eski kayıt tablosu 20261118100000'den beri salt okunurdur (bellek tek belgeye taşındı; yazma RPC ile).
  and not has_table_privilege('authenticated', 'public.user_memories', 'INSERT')
  and not has_table_privilege('authenticated', 'public.user_memories', 'UPDATE'),
  'explicit AI write grants used by the app are unchanged; legacy user_memories is read-only'
);

-- Migration'la açılan yeni tablolar anon/authenticated için hiçbir yetkiyle doğmaz.
select is_empty(
  $$
    select pg_get_userbyid(default_acl.defaclrole), privilege.privilege_type, pg_get_userbyid(privilege.grantee)
    from pg_default_acl default_acl
    cross join lateral aclexplode(default_acl.defaclacl) as privilege
    where default_acl.defaclrole = 'postgres'::regrole
      and default_acl.defaclobjtype = 'r'
      and default_acl.defaclnamespace in (0::oid, 'public'::regnamespace::oid)
      and privilege.grantee in ('anon'::regrole::oid, 'authenticated'::regrole::oid)
  $$,
  'postgres default table privileges grant nothing to anon or authenticated in public'
);

select ok(
  (
    select convalidated
    from pg_constraint
    where conrelid = 'public.ai_messages'::regclass
      and conname = 'ai_messages_role_check'
  ),
  'ai_messages role check is validated for existing rows'
);

select ok(
  has_column_privilege('authenticated', 'public.ai_messages', 'thread_id', 'INSERT')
  and has_column_privilege('authenticated', 'public.ai_messages', 'user_id', 'INSERT')
  and has_column_privilege('authenticated', 'public.ai_messages', 'role', 'INSERT')
  and has_column_privilege('authenticated', 'public.ai_messages', 'content', 'INSERT')
  and has_column_privilege('authenticated', 'public.ai_messages', 'model', 'INSERT')
  and has_column_privilege('authenticated', 'public.ai_messages', 'token_count', 'INSERT')
  and has_column_privilege('authenticated', 'public.ai_messages', 'metadata', 'INSERT')
  and not has_table_privilege('authenticated', 'public.ai_messages', 'INSERT')
  and not has_column_privilege('authenticated', 'public.ai_messages', 'id', 'INSERT')
  and not has_column_privilege('authenticated', 'public.ai_messages', 'created_at', 'INSERT'),
  'authenticated inserts ai_messages only through the chat route columns'
);

select ok(
  (
    select convalidated
    from pg_constraint
    where conrelid = 'public.ai_messages'::regclass
      and conname = 'ai_messages_content_length_check'
  ),
  'ai_messages content length check is validated for existing rows'
);

-- Oturum sahibi kendi thread'ine doğrudan (Data API gibi) yazarken de sınırlar geçerli.
do $$
declare
  test_user uuid := '70000000-0000-0000-0000-000000000001';
begin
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
      'authenticated', 'authenticated', test_user::text || '@hardening.example.invalid', '', now(),
      '{}'::jsonb, '{}'::jsonb, now(), now()
    );
  else
    insert into auth.users (id) values (test_user);
  end if;

  perform set_config('request.jwt.claim.sub', test_user::text, false);
  perform public.bootstrap_user();

  insert into public.ai_threads (id, user_id, title)
  values ('70000000-0000-0000-0000-0000000000a1', test_user, 'hardening');
end;
$$;

set role authenticated;

select lives_ok(
  $$
    insert into public.ai_messages (thread_id, user_id, role, content)
    values ('70000000-0000-0000-0000-0000000000a1', '70000000-0000-0000-0000-000000000001', 'user', repeat('a', 1200))
  $$,
  'owner can insert a user message at the 1200 character limit'
);

select throws_ok(
  $$
    insert into public.ai_messages (thread_id, user_id, role, content)
    values ('70000000-0000-0000-0000-0000000000a1', '70000000-0000-0000-0000-000000000001', 'user', repeat('a', 1201))
  $$,
  '23514', null, 'a direct user message over 1200 characters is rejected'
);

select lives_ok(
  $$
    insert into public.ai_messages (thread_id, user_id, role, content, model, token_count, metadata)
    values (
      '70000000-0000-0000-0000-0000000000a1', '70000000-0000-0000-0000-000000000001', 'assistant',
      repeat('b', 5000), 'test-model', 10, '{"source":"today"}'::jsonb
    )
  $$,
  'assistant messages keep the larger limit'
);

select throws_ok(
  $$
    insert into public.ai_messages (thread_id, user_id, role, content, created_at)
    values ('70000000-0000-0000-0000-0000000000a1', '70000000-0000-0000-0000-000000000001', 'user', 'eski', now() - interval '1 year')
  $$,
  '42501', null, 'authenticated cannot set created_at directly'
);

reset role;

do $$
begin
  delete from auth.users where id = '70000000-0000-0000-0000-000000000001';
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
