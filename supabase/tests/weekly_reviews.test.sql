-- Haftalık değerlendirme: tablo yetkileri ve RLS, RPC güvenlik biçimi, haftanın toplamları (get_weekly_review), üretim
-- hakkı sınırı (claim), metin doğrulaması ve sahiplik (save), ai_logs route_type. Tarihler bugünün haftasına göredir
-- (geçen hafta her zaman bitmiştir). Dosya tek transaction'dır ve sonunda geri alınır.

begin;

create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(56);

do $$
declare
  test_user uuid;
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  week_start date := local_today - (extract(isodow from local_today)::integer - 1) - 7;
begin
  foreach test_user in array array[
    'a7000000-0000-0000-0000-000000000001'::uuid,
    'a7000000-0000-0000-0000-000000000002'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@weekly.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('test.a', 'a7000000-0000-0000-0000-000000000001', false);
  perform set_config('test.b', 'a7000000-0000-0000-0000-000000000002', false);
  perform set_config('test.week', week_start::text, false);
  perform set_config('request.jwt.claim.sub', '', false);

  -- A'nın geçen haftası (Pazartesi = week_start) ve ondan önceki hafta. Arşivlenen görev sayılmaz, atlanan sayılır.
  insert into public.tasks (user_id, title, status, priority, due_date, completed_at)
  values
    ('a7000000-0000-0000-0000-000000000001', 'Pzt bitti', 'done', 'medium', week_start, now()),
    ('a7000000-0000-0000-0000-000000000001', 'Pzt açık', 'todo', 'medium', week_start, null),
    ('a7000000-0000-0000-0000-000000000001', 'Sal bitti', 'done', 'medium', week_start + 1, now()),
    ('a7000000-0000-0000-0000-000000000001', 'Çar arşiv', 'archived', 'medium', week_start + 2, null),
    ('a7000000-0000-0000-0000-000000000001', 'Çar atlandı', 'skipped', 'medium', week_start + 2, null),
    ('a7000000-0000-0000-0000-000000000001', 'Cmt bitti', 'done', 'medium', week_start + 5, now()),
    ('a7000000-0000-0000-0000-000000000001', 'Paz bitti', 'done', 'medium', week_start + 6, now()),
    ('a7000000-0000-0000-0000-000000000001', 'Önceki hafta', 'done', 'medium', week_start - 7, now());

  insert into public.meal_entries (user_id, eaten_on, meal, name, kcal, protein_g, source)
  values
    ('a7000000-0000-0000-0000-000000000001', week_start, 'breakfast', 'Yumurta', 500, 30, 'manual'),
    ('a7000000-0000-0000-0000-000000000001', week_start, 'lunch', 'Pilav', 700, 20.5, 'manual'),
    ('a7000000-0000-0000-0000-000000000001', week_start + 3, 'dinner', 'Köfte', 1000, 45, 'manual');

  insert into public.water_logs (user_id, logged_on, amount_ml)
  values
    ('a7000000-0000-0000-0000-000000000001', week_start, 250),
    ('a7000000-0000-0000-0000-000000000001', week_start, 500);

  insert into public.weight_logs (user_id, logged_on, weight_kg)
  values ('a7000000-0000-0000-0000-000000000001', week_start + 1, 72.4);

  insert into public.nutrition_profiles (
    user_id, sex, birth_date, height_cm, activity_level, goal,
    kcal_target, protein_g_target, carbs_g_target, fat_g_target, water_ml_target
  ) values (
    'a7000000-0000-0000-0000-000000000001', 'female', date '1995-05-05', 168, 'light', 'lose',
    1900, 120, 200, 60, 2000
  );
end;
$$;

-- Yetkiler ------------------------------------------------------------------------------------------------------

select has_table('public', 'weekly_reviews', 'weekly review table exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.weekly_reviews'::regclass),
  'weekly review table has RLS enabled'
);
select ok(
  has_table_privilege('authenticated', 'public.weekly_reviews', 'SELECT')
  and not has_table_privilege('authenticated', 'public.weekly_reviews', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'authenticated can only read the table (writes go through RPCs)'
);
select ok(
  not has_table_privilege('anon', 'public.weekly_reviews', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'anon has no privilege on the table'
);
select is(
  (select count(*)::bigint from pg_policies where schemaname = 'public' and tablename = 'weekly_reviews'),
  1::bigint,
  'only the select-own policy exists'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in ('get_weekly_review', 'claim_weekly_review_generation', 'save_weekly_review')
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  5::bigint,
  'weekly review RPCs and private bodies are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('claim_weekly_review_generation', 'save_weekly_review')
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
      and proc.proname in ('get_weekly_review', 'claim_weekly_review_generation', 'save_weekly_review')
      and not proc.prosecdef
  ),
  3::bigint,
  'public functions are security invoker'
);

-- Tablo kısıtları (sahip rolüyle doğrudan yazma) ----------------------------------------------------------------

select throws_ok(
  format($$insert into public.weekly_reviews (user_id, week_start) values (%L, %L::date + 1)$$, current_setting('test.b'), current_setting('test.week')),
  '23514', null, 'week must start on a Monday'
);
select throws_ok(
  format($$insert into public.weekly_reviews (user_id, week_start, generation_count) values (%L, %L, 4)$$, current_setting('test.b'), current_setting('test.week')),
  '23514', null, 'generation count is capped at 3'
);
select throws_ok(
  format(
    $$insert into public.weekly_reviews (user_id, week_start, generation_count, observations) values (%L, %L, 1, '[{"topic":"tasks","text":"x"}]')$$,
    current_setting('test.b'), current_setting('test.week')
  ),
  '23514', null, 'text, suggestion and hash are written together'
);

select lives_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success) values (%L, '/api/ai/weekly-review', 'weekly_review', true)$$, current_setting('test.a')),
  'ai_logs accepts the weekly_review route type'
);
select throws_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success) values (%L, '/x', 'weekly_digest', true)$$, current_setting('test.a')),
  '23514', null, 'ai_logs still rejects unknown route types'
);
select lives_ok(
  format($$insert into public.ai_logs (user_id, route, route_type, success) values (%L, '/api/ai/actions', 'ai_action', true)$$, current_setting('test.a')),
  'earlier route types are kept'
);

-- Oturum yok ----------------------------------------------------------------------------------------------------

set role authenticated;

select throws_ok(
  format($$select public.get_weekly_review(%L)$$, current_setting('test.week')),
  '42501', null, 'reading requires a session'
);
select throws_ok(
  format($$select public.claim_weekly_review_generation(%L)$$, current_setting('test.week')),
  '42501', null, 'claiming requires a session'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, '[{"topic":"tasks","text":"x"}]', 'y', 'abcdef12')$$, current_setting('test.week')),
  '42501', null, 'saving requires a session'
);

-- Sahip (A): haftanın toplamları ---------------------------------------------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.a'), false);

select throws_ok(
  format($$select public.get_weekly_review(%L::date + 1)$$, current_setting('test.week')),
  '22023', null, 'week must start on a Monday'
);
select throws_ok(
  format($$select public.get_weekly_review(%L::date + 14)$$, current_setting('test.week')),
  '22023', null, 'future week cannot be read'
);

create temporary table review_a on commit drop as
select public.get_weekly_review(current_setting('test.week')::date) as payload;

select is((select jsonb_array_length(payload -> 'days') from review_a), 14, 'payload has 14 days (previous + this week)');
select is(
  (select payload -> 'days' -> 7 ->> 'day' from review_a),
  current_setting('test.week'),
  'eighth day is the Monday of the week'
);
select is(
  (select (payload -> 'days' -> 7 ->> 'tasks_total')::integer from review_a),
  2,
  'Monday: planned tasks'
);
select is(
  (select (payload -> 'days' -> 7 ->> 'tasks_done')::integer from review_a),
  1,
  'Monday: completed tasks'
);
select is(
  (select (payload -> 'days' -> 7 ->> 'meal_entries')::integer from review_a),
  2,
  'Monday: meal entries'
);
select is(
  (select (payload -> 'days' -> 7 ->> 'kcal')::integer from review_a),
  1200,
  'Monday: kcal sum'
);
select is(
  (select (payload -> 'days' -> 7 ->> 'protein_g')::numeric from review_a),
  50.5::numeric,
  'Monday: protein sum'
);
select is(
  (select (payload -> 'days' -> 7 ->> 'water_ml')::integer from review_a),
  750,
  'Monday: water sum'
);
select is(
  (select (payload -> 'days' -> 8 ->> 'weight_kg')::numeric from review_a),
  72.4::numeric,
  'Tuesday: weight'
);
select is(
  (select (payload -> 'days' -> 9 ->> 'tasks_total')::integer from review_a),
  1,
  'Wednesday: archived task is not counted, skipped is'
);
select is(
  (select (payload -> 'days' -> 0 ->> 'tasks_done')::integer from review_a),
  1,
  'previous week Monday is included'
);
select is(
  (select (payload ->> 'streak_days')::integer from review_a),
  2,
  'streak ends on the last day of the week (Saturday + Sunday)'
);
select is(
  (select (payload -> 'nutrition_profile' ->> 'kcal_target')::integer from review_a),
  1900,
  'current nutrition targets are included'
);
select ok((select payload -> 'review' = 'null'::jsonb from review_a), 'no stored review yet');
select is((select (payload ->> 'generation_limit')::integer from review_a), 3, 'generation limit is reported');

-- Üretim hakkı --------------------------------------------------------------------------------------------------

select throws_ok(
  format($$select public.claim_weekly_review_generation(%L::date + 14)$$, current_setting('test.week')),
  '22023', null, 'a week that has not reached its Sunday cannot be claimed'
);
select throws_ok(
  format($$select public.claim_weekly_review_generation(%L::date - 84)$$, current_setting('test.week')),
  '22023', null, 'weeks older than the 12-week window cannot be claimed'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, '[{"topic":"tasks","text":"x"}]', 'y', 'abcdef12')$$, current_setting('test.week')),
  'P0002', null, 'saving needs a claimed generation'
);

select is(
  public.claim_weekly_review_generation(current_setting('test.week')::date),
  '{"allowed": true, "generation_count": 1, "generation_limit": 3}'::jsonb,
  'first claim is allowed'
);
select is(
  (public.claim_weekly_review_generation(current_setting('test.week')::date) ->> 'generation_count')::integer,
  2,
  'second claim counts up'
);
select is(
  (public.claim_weekly_review_generation(current_setting('test.week')::date) ->> 'generation_count')::integer,
  3,
  'third claim reaches the limit'
);
select is(
  public.claim_weekly_review_generation(current_setting('test.week')::date),
  '{"allowed": false, "generation_count": 3, "generation_limit": 3}'::jsonb,
  'fourth claim is refused'
);

-- Metin doğrulaması ---------------------------------------------------------------------------------------------

select throws_ok(
  format(
    $$select public.save_weekly_review(%L, '[{"topic":"tasks","text":"a"},{"topic":"tasks","text":"b"},{"topic":"tasks","text":"c"},{"topic":"tasks","text":"d"}]', 'y', 'abcdef12')$$,
    current_setting('test.week')
  ),
  '22023', null, 'more than three observations are rejected'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, '[{"topic":"mood","text":"a"}]', 'y', 'abcdef12')$$, current_setting('test.week')),
  '22023', null, 'unknown topic is rejected'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, jsonb_build_array(jsonb_build_object('topic', 'tasks', 'text', e'iki\nsatır')), 'y', 'abcdef12')$$, current_setting('test.week')),
  '22023', null, 'multi-line observation is rejected'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, '[{"topic":"tasks","text":"a","extra":1}]', 'y', 'abcdef12')$$, current_setting('test.week')),
  '22023', null, 'extra observation fields are rejected'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, '[{"topic":"tasks","text":"a"}]', '   ', 'abcdef12')$$, current_setting('test.week')),
  '22023', null, 'blank suggestion is rejected'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, '[{"topic":"tasks","text":"a"}]', 'y', 'XYZ')$$, current_setting('test.week')),
  '22023', null, 'malformed input hash is rejected'
);

select ok(
  public.save_weekly_review(
    current_setting('test.week')::date,
    '[{"topic":"tasks","text":"Görev tamamlanan gün 4."},{"topic":"nutrition","text":"Öğün kaydı 2 günde var."}]',
    'Gelecek hafta öğünlerini her gün kaydetmeyi dene.',
    '0123456789abcdef',
    'claude-haiku-5-5',
    'weekly-review-v1'
  ) is not null,
  'owner saves the generated review'
);
select is(
  public.get_weekly_review(current_setting('test.week')::date) -> 'review' ->> 'suggestion',
  'Gelecek hafta öğünlerini her gün kaydetmeyi dene.',
  'saved review is returned with the week'
);
select is(
  (public.get_weekly_review(current_setting('test.week')::date) -> 'review' ->> 'generation_count')::integer,
  3,
  'generation count is kept with the review'
);
select throws_ok(
  format($$insert into public.weekly_reviews (user_id, week_start) values (%L, %L::date - 7)$$, current_setting('test.a'), current_setting('test.week')),
  '42501', null, 'authenticated cannot insert directly'
);
select throws_ok(
  $$update public.weekly_reviews set generation_count = 0$$,
  '42501', null, 'authenticated cannot reset the counter directly'
);

-- Başka kullanıcı (B) A'nın değerlendirmesini ve sayılarını göremez ---------------------------------------------

select set_config('request.jwt.claim.sub', current_setting('test.b'), false);

select is((select count(*)::bigint from public.weekly_reviews), 0::bigint, 'another user cannot read the owner review');
select ok(
  public.get_weekly_review(current_setting('test.week')::date) -> 'review' = 'null'::jsonb
  and (public.get_weekly_review(current_setting('test.week')::date) -> 'days' -> 7 ->> 'tasks_total')::integer = 0,
  'another user sees only their own (empty) week'
);
select throws_ok(
  format($$select public.save_weekly_review(%L, '[{"topic":"tasks","text":"x"}]', 'y', 'abcdef12')$$, current_setting('test.week')),
  'P0002', null, 'another user cannot write into the owner review'
);
select is(
  (public.claim_weekly_review_generation(current_setting('test.week')::date) ->> 'generation_count')::integer,
  1,
  'each user has their own counter'
);

reset role;

select * from finish();

rollback;
