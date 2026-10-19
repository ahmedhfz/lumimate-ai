create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(75);

-- 40000000-...-0001 sahibi (A), ...-0002 başka kullanıcı (B), ...-0003 yalnız cascade kontrolü için.
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in (
    '40000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000002',
    '40000000-0000-0000-0000-000000000003'
  );

  foreach test_user in array array[
    '40000000-0000-0000-0000-000000000001'::uuid,
    '40000000-0000-0000-0000-000000000002'::uuid,
    '40000000-0000-0000-0000-000000000003'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@nutrition.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

create temporary table nutrition_ids (
  label text primary key,
  id uuid not null
);
grant select, insert on nutrition_ids to authenticated;

-- Şema, RLS ve yetki sınırları.
select ok(
  (
    select bool_and(relrowsecurity)
    from pg_class
    where oid in (
      'public.nutrition_profiles'::regclass,
      'public.foods'::regclass,
      'public.meal_entries'::regclass,
      'public.weight_logs'::regclass,
      'public.water_logs'::regclass
    )
  ),
  'all nutrition tables have RLS enabled'
);
select is(
  (
    select count(*)::bigint
    from pg_policies
    where schemaname = 'public'
      and tablename in ('nutrition_profiles', 'foods', 'meal_entries', 'weight_logs', 'water_logs')
      and (cmd <> 'SELECT' or roles <> array['authenticated']::name[])
  ),
  0::bigint,
  'nutrition tables only have authenticated select policies'
);
select ok(
  (
    select bool_and(has_table_privilege('authenticated', table_name, 'select'))
    from unnest(array['public.nutrition_profiles', 'public.foods', 'public.meal_entries', 'public.weight_logs', 'public.water_logs']) as table_name
  ),
  'authenticated can select nutrition tables'
);
select ok(
  (
    select bool_and(
      not has_table_privilege('authenticated', table_name, 'insert')
      and not has_table_privilege('authenticated', table_name, 'update')
      and not has_table_privilege('authenticated', table_name, 'delete')
      and not has_table_privilege('authenticated', table_name, 'truncate')
    )
    from unnest(array['public.nutrition_profiles', 'public.foods', 'public.meal_entries', 'public.weight_logs', 'public.water_logs']) as table_name
  ),
  'authenticated has no direct write privilege on nutrition tables'
);
select ok(
  (
    select bool_and(
      not has_table_privilege('anon', table_name, 'select')
      and not has_table_privilege('anon', table_name, 'insert')
      and not has_table_privilege('anon', table_name, 'update')
      and not has_table_privilege('anon', table_name, 'delete')
    )
    from unnest(array['public.nutrition_profiles', 'public.foods', 'public.meal_entries', 'public.weight_logs', 'public.water_logs']) as table_name
  ),
  'anon has no privilege on nutrition tables'
);
select ok(
  (
    select bool_and(
      not has_function_privilege('anon', proc.oid, 'execute')
      and has_function_privilege('authenticated', proc.oid, 'execute')
    )
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in (
        'upsert_nutrition_profile', 'add_meal_entries', 'update_meal_entry', 'delete_meal_entry',
        'upsert_food', 'delete_food', 'add_water_log', 'delete_water_log',
        'upsert_weight_log', 'delete_weight_log'
      )
  ),
  'write RPCs are executable by authenticated only'
);
select ok(
  (
    select bool_and(
      not has_function_privilege('anon', proc.oid, 'execute')
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not proc.prosecdef
    )
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('get_nutrition_day', 'get_nutrition_week')
  ),
  'read RPCs are security invoker and authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in (
        'upsert_nutrition_profile', 'add_meal_entries', 'update_meal_entry', 'delete_meal_entry',
        'upsert_food', 'delete_food', 'add_water_log', 'delete_water_log',
        'upsert_weight_log', 'delete_weight_log'
      )
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  10::bigint,
  'private write RPCs are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in (
        'upsert_nutrition_profile', 'add_meal_entries', 'update_meal_entry', 'delete_meal_entry',
        'upsert_food', 'delete_food', 'add_water_log', 'delete_water_log',
        'upsert_weight_log', 'delete_weight_log'
      )
      and not proc.prosecdef
  ),
  10::bigint,
  'public write wrappers are security invoker'
);
select ok(
  not has_function_privilege('authenticated', 'app_private.nutrition_require_user()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.nutrition_check_day(date)', 'execute'),
  'internal nutrition helpers are not callable by authenticated'
);

-- Sahip (A) olarak yazma akışları.
do $$
begin
  perform set_config('request.jwt.claim.sub', '40000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select lives_ok(
  $$select public.upsert_nutrition_profile('male', date '1990-10-20', 180, 'moderate', 'lose', 2220, 144, 272, 62, false, 2500)$$,
  'owner can create a nutrition profile'
);
select is(
  (select kcal_target || ':' || water_ml_target from public.upsert_nutrition_profile('male', date '1990-10-20', 180, 'moderate', 'lose', 2000, 144, 230, 62, true, 2500)),
  '2000:2500',
  'profile upsert updates the existing row'
);
select is(
  (select count(*)::bigint from public.nutrition_profiles),
  1::bigint,
  'profile upsert keeps one row per user'
);
select throws_ok(
  $$select public.upsert_nutrition_profile('male', date '1990-10-20', 180, 'moderate', 'lose', 100, 144, 272, 62, false, 2500)$$,
  '22023', null, 'profile rejects a kcal target below 800'
);
select throws_ok(
  $$select public.upsert_nutrition_profile('other', date '1990-10-20', 180, 'moderate', 'lose', 2220, 144, 272, 62, false, 2500)$$,
  '22023', null, 'profile rejects an unknown sex'
);
select throws_ok(
  $$select public.upsert_nutrition_profile('male', (now() at time zone 'Europe/Istanbul')::date - 365 * 5, 180, 'moderate', 'lose', 2220, 144, 272, 62, false, 2500)$$,
  '22023', null, 'profile rejects an age below 13'
);

insert into nutrition_ids (label, id)
select 'entry_' || name, id
from public.add_meal_entries(
  (now() at time zone 'Europe/Istanbul')::date,
  '[
    {"meal": "breakfast", "name": "Yumurta", "quantity": 2, "unit": "adet", "grams": 100, "kcal": 155, "protein_g": 13, "carbs_g": 1.1, "fat_g": 11, "source": "ai"},
    {"meal": "lunch", "name": "Lahmacun", "quantity": 2, "unit": "adet", "kcal": 600.4, "protein_g": 24, "carbs_g": 80, "fat_g": 20, "source": "ai"},
    {"meal": "lunch", "name": "Ayran", "kcal": 75, "protein_g": 4, "carbs_g": 5.5, "fat_g": 4, "source": "manual"}
  ]'::jsonb,
  'sabah 2 yumurta öğlen 2 lahmacun 1 ayran'
);

select is(
  (select count(*)::bigint from public.meal_entries),
  3::bigint,
  'bulk insert writes every confirmed item'
);
select is(
  (select kcal from public.meal_entries where name = 'Lahmacun'),
  600,
  'kcal is rounded to an integer'
);
select is(
  (select count(distinct raw_input)::bigint from public.meal_entries where raw_input = 'sabah 2 yumurta öğlen 2 lahmacun 1 ayran'),
  1::bigint,
  'raw input is stored on the inserted items'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '[
    {"meal": "dinner", "name": "Pilav", "kcal": 350, "source": "ai"},
    {"meal": "dinner", "name": "Bozuk", "kcal": -5, "source": "ai"}
  ]'::jsonb)$$,
  '22023', null, 'a negative kcal item rejects the whole batch'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '[
    {"meal": "dinner", "name": "Pilav", "kcal": 350, "source": "ai"},
    {"meal": "brunch", "name": "Bozuk", "kcal": 100, "source": "ai"}
  ]'::jsonb)$$,
  '22023', null, 'an unknown meal rejects the whole batch'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '[
    {"meal": "dinner", "name": "Pilav", "kcal": 350, "source": "ai"},
    {"meal": "dinner", "name": "Bozuk", "kcal": "çok", "source": "ai"}
  ]'::jsonb)$$,
  '22023', null, 'a non-numeric kcal rejects the whole batch'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '[
    {"meal": "dinner", "name": "Pilav", "kcal": 350, "source": "ai"},
    {"meal": "dinner", "name": "Bozuk", "kcal": 100, "protein_g": 2000, "source": "ai"}
  ]'::jsonb)$$,
  '22023', null, 'an out-of-range macro rejects the whole batch'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '[
    {"meal": "dinner", "name": "Pilav", "kcal": 350, "source": "ai"},
    {"meal": "dinner", "name": {"x": 1}, "kcal": 100, "source": "ai"}
  ]'::jsonb)$$,
  '22023', null, 'a non-string name rejects the whole batch'
);
select is(
  (select count(*)::bigint from public.meal_entries where name in ('Pilav', 'Bozuk')),
  0::bigint,
  'failed batches leave no partial rows'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '[]'::jsonb)$$,
  '22023', null, 'an empty batch is rejected'
);
select throws_ok(
  $$select * from public.add_meal_entries(
    (now() at time zone 'Europe/Istanbul')::date,
    (select jsonb_agg(jsonb_build_object('meal', 'snack', 'name', 'Fındık ' || n, 'kcal', 10, 'source', 'manual')) from generate_series(1, 31) as n)
  )$$,
  '22023', null, 'a batch above 30 items is rejected'
);
select is(
  (
    select count(*)::bigint
    from public.add_meal_entries(
      (now() at time zone 'Europe/Istanbul')::date - 1,
      (select jsonb_agg(jsonb_build_object('meal', 'snack', 'name', 'Fındık ' || n, 'kcal', 10, 'protein_g', 0.5, 'source', 'manual')) from generate_series(1, 30) as n)
    )
  ),
  30::bigint,
  'a batch of exactly 30 items is accepted'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date + 2, '[{"meal": "lunch", "name": "Gelecek", "kcal": 100, "source": "ai"}]'::jsonb)$$,
  '22023', null, 'future dates beyond tomorrow are rejected'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '{"meal": "lunch"}'::jsonb)$$,
  '22023', null, 'a non-array payload is rejected'
);

select throws_ok(
  $$insert into public.meal_entries (user_id, eaten_on, meal, name, kcal, source)
    values ('40000000-0000-0000-0000-000000000001', current_date, 'lunch', 'Direkt', 100, 'manual')$$,
  '42501', null, 'owner cannot insert meal entries directly'
);
select throws_ok(
  $$update public.meal_entries set kcal = 0$$,
  '42501', null, 'owner cannot update meal entries directly'
);
select throws_ok(
  $$delete from public.foods$$,
  '42501', null, 'owner cannot delete foods directly'
);
select throws_ok(
  $$insert into public.water_logs (user_id, logged_on, amount_ml) values ('40000000-0000-0000-0000-000000000001', current_date, 100)$$,
  '42501', null, 'owner cannot insert water logs directly'
);

select is(
  (
    select kcal || ':' || meal || ':' || coalesce(unit, 'null')
    from public.update_meal_entry(
      (select id from nutrition_ids where label = 'entry_Ayran'),
      (now() at time zone 'Europe/Istanbul')::date,
      'lunch', 'Ayran', 1, ' ', 200, 80, 4, 5.5, 4
    )
  ),
  '80:lunch:null',
  'owner can update a meal entry'
);
select throws_ok(
  $$select public.update_meal_entry(
    (select id from nutrition_ids where label = 'entry_Ayran'),
    (now() at time zone 'Europe/Istanbul')::date,
    'lunch', 'Ayran', 1, null, 200, 80, -1, 5.5, 4
  )$$,
  '22023', null, 'update rejects negative macros'
);
select throws_ok(
  $$select public.update_meal_entry(
    (select id from nutrition_ids where label = 'entry_Ayran'),
    (now() at time zone 'Europe/Istanbul')::date,
    'lunch', 'Ayran', 1, null, 200, 'NaN'::numeric, 1, 5.5, 4
  )$$,
  '22023', null, 'update rejects a NaN kcal'
);
select throws_ok(
  $$select public.update_meal_entry(
    (select id from nutrition_ids where label = 'entry_Ayran'),
    (now() at time zone 'Europe/Istanbul')::date,
    'lunch', '   ', 1, null, 200, 80, 1, 5.5, 4
  )$$,
  '22023', null, 'update rejects a blank name'
);

insert into nutrition_ids (label, id)
select 'barcode_food', id
from public.upsert_food(null, 'Süzme Yoğurt', array['yoğurt', ' yoğurt ', ''], '8690000000017', '100 g', 100, 98, 9, 4, 5, 'open_food_facts');

select is(
  (select aliases from public.foods where barcode = '8690000000017'),
  array['yoğurt'],
  'food aliases are trimmed and deduplicated'
);
select is(
  (select id from public.upsert_food(null, 'Süzme Yoğurt %10', null, '8690000000017', '100 g', 100, 110, 9, 4, 6, 'label_photo')),
  (select id from nutrition_ids where label = 'barcode_food'),
  'food upsert with a known barcode updates the same row'
);

insert into nutrition_ids (label, id)
select 'named_food', id
from public.upsert_food(null, 'Ev Mercimek Çorbası', null, null, '1 kase', 250, 180, 9, 25, 5, 'ai_correction');

select is(
  (select id from public.upsert_food(null, 'ev mercimek çorbası', null, null, '1 kase', 250, 200, 9, 26, 6, 'ai_correction')),
  (select id from nutrition_ids where label = 'named_food'),
  'food upsert without barcode reuses the same-named row'
);
select is(
  (select count(*)::bigint from public.foods),
  2::bigint,
  'food upserts do not duplicate the library'
);
select throws_ok(
  $$select public.upsert_food(null, 'Bozuk Barkod', null, 'abc', null, null, 100, 0, 0, 0, 'manual')$$,
  '22023', null, 'food rejects a malformed barcode'
);
select throws_ok(
  $$select public.upsert_food(null, 'Bozuk Kaynak', null, null, null, null, 100, 0, 0, 0, 'ai')$$,
  '22023', null, 'food rejects an unknown source'
);
select throws_ok(
  $$select public.upsert_food(null, 'Bozuk Porsiyon', null, null, null, 0, 100, 0, 0, 0, 'manual')$$,
  '22023', null, 'food rejects a zero serving size'
);

insert into nutrition_ids (label, id)
select 'library_entry', id
from public.add_meal_entries(
  (now() at time zone 'Europe/Istanbul')::date,
  jsonb_build_array(jsonb_build_object(
    'meal', 'dinner', 'name', 'Ev Mercimek Çorbası', 'kcal', 200, 'protein_g', 9, 'carbs_g', 26, 'fat_g', 6,
    'food_id', (select id from nutrition_ids where label = 'named_food'), 'source', 'library'
  ))
);

select lives_ok(
  $$select public.delete_food((select id from nutrition_ids where label = 'named_food'))$$,
  'owner can delete a food'
);
select is(
  (
    select food_id is null and kcal = 200
    from public.meal_entries
    where id = (select id from nutrition_ids where label = 'library_entry')
  ),
  true,
  'deleting a food keeps the meal entry and clears food_id'
);

insert into nutrition_ids (label, id)
select 'water_1', id from public.add_water_log((now() at time zone 'Europe/Istanbul')::date, 250);
insert into nutrition_ids (label, id)
select 'water_2', id from public.add_water_log((now() at time zone 'Europe/Istanbul')::date, 500);
do $$
begin
  perform public.add_water_log((now() at time zone 'Europe/Istanbul')::date - 1, 1000);
end;
$$;

select throws_ok(
  $$select public.add_water_log((now() at time zone 'Europe/Istanbul')::date, 0)$$,
  '22023', null, 'water rejects a zero amount'
);
select throws_ok(
  $$select public.add_water_log((now() at time zone 'Europe/Istanbul')::date, 5001)$$,
  '22023', null, 'water rejects an amount above 5000 ml'
);

do $$
begin
  perform public.upsert_weight_log((now() at time zone 'Europe/Istanbul')::date - 3, 81.2);
  perform public.upsert_weight_log((now() at time zone 'Europe/Istanbul')::date, 80.46);
end;
$$;
select is(
  (select weight_kg from public.upsert_weight_log((now() at time zone 'Europe/Istanbul')::date, 80.04)),
  80.0::numeric,
  'weight upsert replaces the same-day value and rounds to one decimal'
);
select is(
  (select count(*)::bigint from public.weight_logs),
  2::bigint,
  'weight logs keep one row per day'
);
select throws_ok(
  $$select public.upsert_weight_log((now() at time zone 'Europe/Istanbul')::date, 10)$$,
  '22023', null, 'weight rejects values below 20 kg'
);

-- Günlük özet: kahvaltı 155, öğle 600 + 80, akşam 200 = 1035 kcal; su 750 ml.
select is(
  (select (public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date)) -> 'totals'),
  '{"entry_count": 4, "kcal": 1035, "protein_g": 50.0, "carbs_g": 112.6, "fat_g": 41.0}'::jsonb,
  'daily summary totals every entry'
);
select is(
  (
    select jsonb_agg(meal_total ->> 'meal' || '=' || (meal_total ->> 'kcal') || '/' || (meal_total ->> 'entry_count'))
    from jsonb_array_elements(public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date) -> 'meals') as meal_total
  ),
  '["breakfast=155/1", "lunch=680/2", "dinner=200/1", "snack=0/0"]'::jsonb,
  'daily summary groups totals by meal in a fixed order'
);
select is(
  (
    select jsonb_build_object(
      'water_ml', summary -> 'water_ml',
      'water_logs', jsonb_array_length(summary -> 'water_logs'),
      'weight_kg', summary -> 'weight_kg',
      'kcal_target', summary -> 'profile' -> 'kcal_target',
      'has_user_id', (summary -> 'profile') ? 'user_id' or (summary -> 'entries' -> 0) ? 'user_id'
    )
    from public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date) as summary
  ),
  '{"water_ml": 750, "water_logs": 2, "weight_kg": 80.0, "kcal_target": 2000, "has_user_id": false}'::jsonb,
  'daily summary includes water, weight and targets without user ids'
);
select is(
  (
    select (summary -> 'latest_weight' ->> 'weight_kg')::numeric || ':' || (summary -> 'weight_kg')
    from public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date - 2) as summary
  ),
  '81.2:null',
  'daily summary returns the latest earlier weight for days without a log'
);
select is(
  (
    select array_agg(day order by day)
    from public.get_nutrition_week((now() at time zone 'Europe/Istanbul')::date)
  ),
  (
    select array_agg(day::date order by day)
    from generate_series(
      (now() at time zone 'Europe/Istanbul')::date - 6,
      (now() at time zone 'Europe/Istanbul')::date,
      interval '1 day'
    ) as day
  ),
  'weekly summary returns seven consecutive days'
);
select is(
  (
    select jsonb_agg(jsonb_build_object('kcal', kcal, 'entries', entry_count, 'protein_g', protein_g, 'water_ml', water_ml, 'weight_kg', weight_kg) order by day desc)
    from public.get_nutrition_week((now() at time zone 'Europe/Istanbul')::date)
    where day >= (now() at time zone 'Europe/Istanbul')::date - 3
  ),
  '[
    {"kcal": 1035, "entries": 4, "protein_g": 50.0, "water_ml": 750, "weight_kg": 80.0},
    {"kcal": 300, "entries": 30, "protein_g": 15.0, "water_ml": 1000, "weight_kg": null},
    {"kcal": 0, "entries": 0, "protein_g": 0, "water_ml": 0, "weight_kg": null},
    {"kcal": 0, "entries": 0, "protein_g": 0, "water_ml": 0, "weight_kg": 81.2}
  ]'::jsonb,
  'weekly summary totals kcal, macros, water and weight per day'
);

-- Başka kullanıcı (B) A'nın satırlarını göremez ve değiştiremez.
do $$
begin
  perform set_config('request.jwt.claim.sub', '40000000-0000-0000-0000-000000000002', false);
end;
$$;

select is(
  (
    select (select count(*) from public.nutrition_profiles)
      + (select count(*) from public.foods)
      + (select count(*) from public.meal_entries)
      + (select count(*) from public.weight_logs)
      + (select count(*) from public.water_logs)
  )::bigint,
  0::bigint,
  'another user sees no nutrition rows'
);
select is(
  (
    select jsonb_build_object('profile', summary -> 'profile', 'kcal', summary -> 'totals' -> 'kcal', 'water_ml', summary -> 'water_ml', 'latest_weight', summary -> 'latest_weight')
    from public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date) as summary
  ),
  '{"profile": null, "kcal": 0, "water_ml": 0, "latest_weight": null}'::jsonb,
  'another user gets an empty daily summary'
);
select is(
  (select sum(kcal)::integer + sum(water_ml)::integer from public.get_nutrition_week((now() at time zone 'Europe/Istanbul')::date)),
  0,
  'another user gets an empty weekly summary'
);
select throws_ok(
  $$select public.update_meal_entry(
    (select id from nutrition_ids where label = 'entry_Yumurta'),
    (now() at time zone 'Europe/Istanbul')::date,
    'breakfast', 'Ele geçirildi', 1, null, null, 1, 0, 0, 0
  )$$,
  'P0002', null, 'another user cannot update the owner entry'
);
select throws_ok(
  $$select public.delete_meal_entry((select id from nutrition_ids where label = 'entry_Yumurta'))$$,
  'P0002', null, 'another user cannot delete the owner entry'
);
select throws_ok(
  $$select public.upsert_food((select id from nutrition_ids where label = 'barcode_food'), 'Ele geçirildi', null, null, null, null, 1, 0, 0, 0, 'manual')$$,
  'P0002', null, 'another user cannot update the owner food'
);
select throws_ok(
  $$select public.delete_food((select id from nutrition_ids where label = 'barcode_food'))$$,
  'P0002', null, 'another user cannot delete the owner food'
);
select throws_ok(
  $$select public.delete_water_log((select id from nutrition_ids where label = 'water_1'))$$,
  'P0002', null, 'another user cannot delete the owner water log'
);
select throws_ok(
  $$select * from public.add_meal_entries(
    (now() at time zone 'Europe/Istanbul')::date,
    jsonb_build_array(jsonb_build_object('meal', 'lunch', 'name', 'Yabancı', 'kcal', 100, 'food_id', (select id from nutrition_ids where label = 'barcode_food'), 'source', 'library'))
  )$$,
  'P0002', null, 'another user cannot link the owner food to an entry'
);
select lives_ok(
  $$select public.upsert_food(null, 'Kendi Yoğurdum', null, '8690000000017', '100 g', 100, 60, 3, 4, 3, 'open_food_facts')$$,
  'barcode uniqueness is scoped per user'
);

reset role;

select is(
  (
    select sum(kcal)::integer
    from public.meal_entries
    where user_id = '40000000-0000-0000-0000-000000000001'
      and eaten_on = (now() at time zone 'Europe/Istanbul')::date
  ),
  1035,
  'owner data is unchanged after another user attempts writes'
);

-- Oturumsuz çağrılar ve anon rolü.
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;
set role authenticated;

select throws_ok(
  $$select public.add_water_log((now() at time zone 'Europe/Istanbul')::date, 100)$$,
  '42501', null, 'write RPCs require an authenticated user'
);
select throws_ok(
  $$select public.get_nutrition_day((now() at time zone 'Europe/Istanbul')::date)$$,
  '42501', null, 'read RPCs require an authenticated user'
);

reset role;
set role anon;

select throws_ok(
  $$select public.add_water_log((now() at time zone 'Europe/Istanbul')::date, 100)$$,
  '42501', null, 'anon cannot execute nutrition RPCs'
);
select throws_ok(
  $$select count(*) from public.meal_entries$$,
  '42501', null, 'anon cannot read nutrition tables'
);

reset role;

-- Kullanıcı silinince bütün beslenme verisi silinir.
do $$
begin
  perform set_config('request.jwt.claim.sub', '40000000-0000-0000-0000-000000000003', false);
  perform public.upsert_nutrition_profile('female', date '1996-01-01', 165, 'light', 'gain', 2115, 108, 288, 59, false, 2000);
  perform public.upsert_food(null, 'Cascade Elma', null, '8690000000024', '1 adet', 150, 80, 0.4, 21, 0.3, 'manual');
  perform public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date, '[{"meal": "snack", "name": "Elma", "kcal": 80, "source": "manual"}]'::jsonb);
  perform public.add_water_log((now() at time zone 'Europe/Istanbul')::date, 300);
  perform public.upsert_weight_log((now() at time zone 'Europe/Istanbul')::date, 60);
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select is(
  (
    select (select count(*) from public.nutrition_profiles where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.foods where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.meal_entries where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.water_logs where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.weight_logs where user_id = '40000000-0000-0000-0000-000000000003')
  )::bigint,
  5::bigint,
  'cascade user has nutrition rows before deletion'
);

delete from auth.users
where id = '40000000-0000-0000-0000-000000000003';

select is(
  (
    select (select count(*) from public.nutrition_profiles where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.foods where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.meal_entries where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.water_logs where user_id = '40000000-0000-0000-0000-000000000003')
      + (select count(*) from public.weight_logs where user_id = '40000000-0000-0000-0000-000000000003')
  )::bigint,
  0::bigint,
  'deleting the auth user cascades to every nutrition table'
);

do $$
begin
  delete from auth.users
  where id in (
    '40000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
