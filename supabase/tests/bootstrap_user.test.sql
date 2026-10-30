create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(16);

-- 50000000-...-0001 yalnız bootstrap_user davranışı için kullanılır.
create temporary table bootstrap_calls (
  label text primary key,
  returned_id uuid,
  returned_display_name text,
  row_ctid text not null,
  row_updated_at timestamptz not null
);

do $$
declare
  test_user constant uuid := '50000000-0000-0000-0000-000000000001';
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
      'authenticated', 'authenticated', 'bootstrap-user@example.invalid', '', now(),
      '{}'::jsonb, '{}'::jsonb, now(), now()
    );
  else
    insert into auth.users (id) values (test_user);
  end if;

  perform set_config('request.jwt.claim.sub', test_user::text, false);
  perform set_config('request.jwt.claims', '', false);
end;
$$;

-- Her çağrı ayrı bir statement'ta yapılır; satır yeniden yazılırsa ctid değişir.
create function pg_temp.record_bootstrap_call(p_label text)
returns void
language plpgsql
as $$
declare
  returned public.profiles;
begin
  returned := public.bootstrap_user();

  insert into bootstrap_calls (label, returned_id, returned_display_name, row_ctid, row_updated_at)
  select p_label, returned.id, returned.display_name, profile.ctid::text, profile.updated_at
  from public.profiles profile
  where profile.id = '50000000-0000-0000-0000-000000000001';
end;
$$;

do $$ begin perform pg_temp.record_bootstrap_call('first'); end; $$;

select is(
  (select returned_id from bootstrap_calls where label = 'first'),
  '50000000-0000-0000-0000-000000000001'::uuid,
  'first call creates and returns the profile'
);
select is(
  (select count(*)::bigint from public.user_settings where user_id = '50000000-0000-0000-0000-000000000001'),
  1::bigint,
  'first call creates user settings'
);
select is(
  (select count(*)::bigint from public.streaks where user_id = '50000000-0000-0000-0000-000000000001' and habit_id is null),
  3::bigint,
  'first call creates the default streak rows'
);
select is(
  (select count(*)::bigint from public.task_labels where user_id = '50000000-0000-0000-0000-000000000001'),
  6::bigint,
  'first call seeds the default task labels'
);
select ok(
  (select current_rank_id is not null from public.profiles where id = '50000000-0000-0000-0000-000000000001'),
  'first call assigns the starting rank'
);

do $$ begin perform pg_temp.record_bootstrap_call('second'); end; $$;

select is(
  (select returned_id from bootstrap_calls where label = 'second'),
  '50000000-0000-0000-0000-000000000001'::uuid,
  'repeat call still returns the profile'
);
select is(
  (select row_ctid from bootstrap_calls where label = 'second'),
  (select row_ctid from bootstrap_calls where label = 'first'),
  'repeat call does not rewrite the profile row'
);
select is(
  (select row_updated_at from bootstrap_calls where label = 'second'),
  (select row_updated_at from bootstrap_calls where label = 'first'),
  'repeat call keeps profiles.updated_at'
);

-- Kullanıcının sildiği varsayılan etiket sonraki açılışta geri gelmez.
delete from public.task_labels
where user_id = '50000000-0000-0000-0000-000000000001'
  and name = 'Ev';

do $$ begin perform pg_temp.record_bootstrap_call('after_label_delete'); end; $$;

select is(
  (select count(*)::bigint from public.task_labels where user_id = '50000000-0000-0000-0000-000000000001' and name = 'Ev'),
  0::bigint,
  'deleted default label is not re-seeded for an existing profile'
);

-- Eksik ad JWT'den doldurulur; dolduktan sonra tekrar yazılmaz.
update public.profiles
set display_name = null
where id = '50000000-0000-0000-0000-000000000001';

do $$
begin
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'sub', '50000000-0000-0000-0000-000000000001',
      'user_metadata', jsonb_build_object('full_name', 'Bootstrap Ad')
    )::text,
    false
  );
end;
$$;

do $$ begin perform pg_temp.record_bootstrap_call('fill_name'); end; $$;

select is(
  (select returned_display_name from bootstrap_calls where label = 'fill_name'),
  'Bootstrap Ad',
  'missing display name is filled from the JWT and returned'
);
select is(
  (select display_name from public.profiles where id = '50000000-0000-0000-0000-000000000001'),
  'Bootstrap Ad',
  'filled display name is stored'
);

do $$ begin perform pg_temp.record_bootstrap_call('after_fill'); end; $$;

select is(
  (select row_ctid from bootstrap_calls where label = 'after_fill'),
  (select row_ctid from bootstrap_calls where label = 'fill_name'),
  'call after the fill does not rewrite the profile row'
);

-- Eksik rank başlangıç rank'ıyla doldurulur.
update public.profiles
set current_rank_id = null
where id = '50000000-0000-0000-0000-000000000001';

do $$ begin perform pg_temp.record_bootstrap_call('fill_rank'); end; $$;

select is(
  (select current_rank_id from public.profiles where id = '50000000-0000-0000-0000-000000000001'),
  (select id from public.ranks where level = 1),
  'missing rank is filled with the starting rank'
);

do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('request.jwt.claims', '', false);
end;
$$;

select throws_ok(
  $$select public.bootstrap_user()$$,
  'P0001',
  'bootstrap_user requires an authenticated user',
  'bootstrap_user requires an authenticated user'
);
select ok(
  has_function_privilege('authenticated', 'app_private.bootstrap_user()', 'execute')
  and has_function_privilege('authenticated', 'public.bootstrap_user()', 'execute'),
  'authenticated can execute bootstrap_user'
);
select ok(
  not has_function_privilege('anon', 'app_private.bootstrap_user()', 'execute'),
  'anon cannot execute the private bootstrap implementation'
);

do $$
begin
  delete from auth.users where id = '50000000-0000-0000-0000-000000000001';
end;
$$;

select * from finish();
