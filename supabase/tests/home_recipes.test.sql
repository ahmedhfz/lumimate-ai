create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(60);

-- Ev yemeği tarifleri (foods source = 'recipe' + recipe_ingredients), kayıtlı öğünler (saved_meals + saved_meal_items)
-- ve meal_entries.fat_level. 41000000-...-0001 sahibi (A), ...-0002 başka kullanıcı (B), ...-0003 cascade kontrolü.
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in (
    '41000000-0000-0000-0000-000000000001',
    '41000000-0000-0000-0000-000000000002',
    '41000000-0000-0000-0000-000000000003'
  );

  foreach test_user in array array[
    '41000000-0000-0000-0000-000000000001'::uuid,
    '41000000-0000-0000-0000-000000000002'::uuid,
    '41000000-0000-0000-0000-000000000003'::uuid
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
        'authenticated', 'authenticated', test_user::text || '@recipes.example.invalid', '', now(),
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

create temporary table recipe_ids (
  label text primary key,
  id uuid not null
);
grant select, insert on recipe_ids to authenticated;

-- Şema, RLS ve yetki sınırları.
select ok(
  (
    select bool_and(relrowsecurity)
    from pg_class
    where oid in ('public.recipe_ingredients'::regclass, 'public.saved_meals'::regclass, 'public.saved_meal_items'::regclass)
  ),
  'recipe and saved meal tables have RLS enabled'
);
select is(
  (
    select count(*)::bigint
    from pg_policies
    where schemaname = 'public'
      and tablename in ('recipe_ingredients', 'saved_meals', 'saved_meal_items')
      and (cmd <> 'SELECT' or roles <> array['authenticated']::name[])
  ),
  0::bigint,
  'recipe and saved meal tables only have authenticated select policies'
);
select ok(
  (
    select bool_and(
      has_table_privilege('authenticated', table_name, 'select')
      and not has_table_privilege('authenticated', table_name, 'insert')
      and not has_table_privilege('authenticated', table_name, 'update')
      and not has_table_privilege('authenticated', table_name, 'delete')
      and not has_table_privilege('anon', table_name, 'select')
    )
    from unnest(array['public.recipe_ingredients', 'public.saved_meals', 'public.saved_meal_items']) as table_name
  ),
  'authenticated only selects the new tables, anon has nothing'
);
select ok(
  (
    select bool_and(
      not has_function_privilege('anon', proc.oid, 'execute')
      and has_function_privilege('authenticated', proc.oid, 'execute')
    )
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in ('save_recipe', 'save_saved_meal', 'delete_saved_meal')
  ),
  'recipe and saved meal RPCs are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('save_recipe', 'save_saved_meal', 'delete_saved_meal')
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  3::bigint,
  'private recipe and saved meal RPCs are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('save_recipe', 'save_saved_meal', 'delete_saved_meal')
      and not proc.prosecdef
  ),
  3::bigint,
  'public recipe and saved meal wrappers are security invoker'
);
select ok(
  not has_function_privilege('authenticated', 'app_private.nutrition_check_item_shape(jsonb)', 'execute'),
  'item shape helper is not callable by authenticated'
);

-- Sahip (A): tarif yazma.
do $$
begin
  perform set_config('request.jwt.claim.sub', '41000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

insert into recipe_ids (label, id)
select 'fasulye', id
from public.save_recipe(
  null, 'Kuru fasulye', 6, 'kepçe', 1800,
  '[
    {"name": "Kuru fasulye, çiğ", "grams": 500, "kcal": 1665, "protein_g": 105, "carbs_g": 300, "fat_g": 6},
    {"name": "Zeytinyağı", "quantity": 4, "unit": "yemek kaşığı", "grams": 54, "kcal": 477, "fat_g": 54},
    {"name": "Soğan", "grams": 150, "kcal": 60, "protein_g": 1.5, "carbs_g": 14, "fat_g": 0.2, "estimated": true}
  ]'::jsonb
);

select is(
  (
    select kcal || ':' || protein_g || ':' || carbs_g || ':' || fat_g || ':' || serving_description || ':' || serving_grams || ':' || source
    from public.foods
    where id = (select id from recipe_ids where label = 'fasulye')
  ),
  '367:17.8:52.3:10.0:1 kepçe:300.0:recipe',
  'recipe portion values are the ingredient totals divided by servings'
);
select is(
  (
    select string_agg(name, '|' order by position)
    from public.recipe_ingredients
    where recipe_id = (select id from recipe_ids where label = 'fasulye')
  ),
  'Kuru fasulye, çiğ|Zeytinyağı|Soğan',
  'ingredients are stored in order, oil as its own ingredient'
);
select is(
  (
    select count(*)::bigint
    from public.recipe_ingredients
    where recipe_id = (select id from recipe_ids where label = 'fasulye')
      and estimated
  ),
  1::bigint,
  'the AI estimate flag is kept per ingredient'
);
select is(
  (
    select kcal || ':' || serving_description || ':' || serving_grams || ':' || coalesce(recipe_unit, 'null')
    from public.save_recipe(
      null, 'Mercimek çorbası', null, null, 2000,
      '[{"name": "Kırmızı mercimek", "grams": 250, "kcal": 900, "protein_g": 60, "carbs_g": 150, "fat_g": 3},
        {"name": "Tereyağı", "grams": 14, "kcal": 100, "fat_g": 11.4}]'::jsonb
    )
  ),
  '50:100 g:100.0:null',
  'a weight-only recipe stores per 100 g values'
);
select throws_ok(
  $$select public.save_recipe(null, 'Boş', 4, 'porsiyon', null, '[]'::jsonb)$$,
  '22023', null, 'a recipe without ingredients is rejected'
);
select throws_ok(
  $$select public.save_recipe(null, 'Verimsiz', null, null, null, '[{"name": "Pirinç", "kcal": 100}]'::jsonb)$$,
  '22023', null, 'a recipe needs servings or a total weight'
);
select throws_ok(
  $$select public.save_recipe(null, 'Birimsiz', 4, null, null, '[{"name": "Pirinç", "kcal": 100}]'::jsonb)$$,
  '22023', null, 'servings need a unit'
);
select throws_ok(
  $$select public.save_recipe(null, 'Porsiyonsuz birim', null, 'kepçe', 1000, '[{"name": "Pirinç", "kcal": 100}]'::jsonb)$$,
  '22023', null, 'a unit without servings is rejected'
);
select throws_ok(
  $$select public.save_recipe(null, 'Bozuk', 4, 'porsiyon', null,
    '[{"name": "Pirinç", "kcal": 100}, {"name": "Eksi", "kcal": -5}]'::jsonb)$$,
  '22023', null, 'a negative ingredient rejects the whole recipe'
);
select is(
  (select count(*)::bigint from public.foods where source = 'recipe'),
  2::bigint,
  'failed recipe saves leave no partial rows'
);
select throws_ok(
  $$select public.save_recipe(null, 'Kalabalık', 4, 'porsiyon', null,
    (select jsonb_agg(jsonb_build_object('name', 'Baharat ' || n, 'kcal', 1)) from generate_series(1, 31) as n))$$,
  '22023', null, 'a recipe above 30 ingredients is rejected'
);
select throws_ok(
  $$select public.save_recipe(null, 'Adsız malzeme', 4, 'porsiyon', null, '[{"name": {"x": 1}, "kcal": 10}]'::jsonb)$$,
  '22023', null, 'a non-string ingredient name is rejected'
);
select throws_ok(
  $$select public.save_recipe(null, 'KURU FASULYE', 4, 'porsiyon', null, '[{"name": "Fasulye", "kcal": 10}]'::jsonb)$$,
  '23505', null, 'two recipes cannot share a name'
);

-- Tariften öğün kaydı; tarif sonra düzenlenir.
insert into recipe_ids (label, id)
select 'entry', id
from public.add_meal_entries(
  (now() at time zone 'Europe/Istanbul')::date,
  jsonb_build_array(jsonb_build_object(
    'meal', 'dinner', 'name', 'Kuru fasulye', 'quantity', 1, 'unit', 'kepçe', 'grams', 300,
    'kcal', 367, 'protein_g', 17.8, 'carbs_g', 52.3, 'fat_g', 10,
    'food_id', (select id from recipe_ids where label = 'fasulye'), 'source', 'library'
  ))
);

select is(
  (
    select id
    from public.save_recipe(
      (select id from recipe_ids where label = 'fasulye'), 'Kuru fasulye', 4, 'kase', null,
      '[{"name": "Kuru fasulye, çiğ", "grams": 500, "kcal": 1665, "protein_g": 105, "carbs_g": 300, "fat_g": 6},
        {"name": "Zeytinyağı", "grams": 54, "kcal": 477, "fat_g": 54}]'::jsonb
    )
  ),
  (select id from recipe_ids where label = 'fasulye'),
  'editing a recipe keeps its id'
);
select is(
  (
    select kcal || ':' || serving_description || ':' || coalesce(serving_grams::text, 'null') || ':' || recipe_servings
    from public.foods
    where id = (select id from recipe_ids where label = 'fasulye')
  ),
  '536:1 kase:null:4.0',
  'editing recomputes the portion from the new ingredients and yield'
);
select is(
  (select count(*)::bigint from public.recipe_ingredients where recipe_id = (select id from recipe_ids where label = 'fasulye')),
  2::bigint,
  'editing replaces the ingredient list'
);
select is(
  (
    select kcal || ':' || (food_id = (select id from recipe_ids where label = 'fasulye'))
    from public.meal_entries
    where id = (select id from recipe_ids where label = 'entry')
  ),
  '367:true',
  'editing a recipe does not change past meal entries'
);
select throws_ok(
  $$select public.save_recipe('41000000-0000-4000-8000-00000000dead', 'Yok', 4, 'porsiyon', null, '[{"name": "Pirinç", "kcal": 100}]'::jsonb)$$,
  'P0002', null, 'editing an unknown recipe is not found'
);

-- upsert_food tarifleri ezmez.
select throws_ok(
  $$select public.upsert_food(null, 'Sahte tarif', null, null, '1 porsiyon', null, 100, 0, 0, 0, 'recipe')$$,
  '22023', null, 'upsert_food cannot write a recipe'
);
select throws_ok(
  $$select public.upsert_food((select id from recipe_ids where label = 'fasulye'), 'Kuru fasulye', null, null, '100 g', 100, 10, 0, 0, 0, 'manual')$$,
  'P0002', null, 'upsert_food cannot target a recipe by id'
);
select lives_ok(
  $$select public.upsert_food(null, 'kuru fasulye', null, null, '100 g', 100, 127, 8.7, 22.8, 0.5, 'manual')$$,
  'a product may share a name with a recipe'
);
select is(
  (
    select (select kcal from public.foods where id = (select id from recipe_ids where label = 'fasulye'))
      || ':' || (select count(*) from public.foods where lower(name) = 'kuru fasulye')
  ),
  '536:2',
  'the same-named product is a separate row, the recipe is untouched'
);
select throws_ok(
  $$insert into public.recipe_ingredients (recipe_id, user_id, position, name, kcal)
    values ((select id from recipe_ids where label = 'fasulye'), '41000000-0000-0000-0000-000000000001', 9, 'Direkt', 1)$$,
  '42501', null, 'owner cannot insert ingredients directly'
);
select throws_ok(
  $$insert into public.saved_meals (user_id, name) values ('41000000-0000-0000-0000-000000000001', 'Direkt')$$,
  '42501', null, 'owner cannot insert saved meals directly'
);

-- Kayıtlı öğünler.
insert into recipe_ids (label, id)
select 'breakfast', id
from public.save_saved_meal(
  null, 'Kahvaltı tabağım',
  jsonb_build_array(
    jsonb_build_object('name', 'Menemen', 'grams', 220, 'kcal', 265, 'protein_g', 14, 'carbs_g', 9, 'fat_g', 19),
    jsonb_build_object('name', 'Ekmek', 'quantity', 2, 'unit', 'dilim', 'grams', 50, 'kcal', 130, 'food_id', '41000000-0000-4000-8000-00000000beef'),
    jsonb_build_object('name', 'Kuru fasulye', 'quantity', 1, 'unit', 'kase', 'kcal', 536, 'food_id', (select id from recipe_ids where label = 'fasulye'))
  )
);

select is(
  (
    select string_agg(name || ':' || coalesce(food_id::text, 'null'), '|' order by position)
    from public.saved_meal_items
    where saved_meal_id = (select id from recipe_ids where label = 'breakfast')
  ),
  'Menemen:null|Ekmek:null|Kuru fasulye:' || (select id from recipe_ids where label = 'fasulye'),
  'saved meal items keep their order; an unknown food link is dropped'
);
select throws_ok(
  $$select public.save_saved_meal(null, 'Boş öğün', '[]'::jsonb)$$,
  '22023', null, 'a saved meal needs items'
);
select throws_ok(
  $$select public.save_saved_meal(null, '   ', '[{"name": "Elma", "kcal": 80}]'::jsonb)$$,
  '22023', null, 'a saved meal needs a name'
);
select throws_ok(
  $$select public.save_saved_meal(null, repeat('a', 61), '[{"name": "Elma", "kcal": 80}]'::jsonb)$$,
  '22023', null, 'a saved meal name is at most 60 characters'
);
select throws_ok(
  $$select public.save_saved_meal(null, 'Kahvaltı Tabağım', '[{"name": "Elma", "kcal": 80}]'::jsonb)$$,
  '23505', null, 'two saved meals cannot share a name'
);
select throws_ok(
  $$select public.save_saved_meal(null, 'Bozuk kalem', '[{"name": "Elma", "kcal": 80, "grams": 0}]'::jsonb)$$,
  '22023', null, 'a saved meal item is checked like a meal entry'
);
select is(
  (
    select id
    from public.save_saved_meal(
      (select id from recipe_ids where label = 'breakfast'), 'Pazar kahvaltısı',
      jsonb_build_array(
        jsonb_build_object('name', 'Menemen', 'grams', 220, 'kcal', 265),
        jsonb_build_object('name', 'Kuru fasulye', 'quantity', 1, 'unit', 'kase', 'kcal', 536, 'food_id', (select id from recipe_ids where label = 'fasulye'))
      )
    )
  ),
  (select id from recipe_ids where label = 'breakfast'),
  'a saved meal can be renamed and its items replaced'
);
select is(
  (select count(*)::bigint from public.saved_meal_items where saved_meal_id = (select id from recipe_ids where label = 'breakfast')),
  2::bigint,
  'replacing a saved meal leaves only the new items'
);

-- Yağ seçimi.
select is(
  (
    select fat_level
    from public.add_meal_entries(
      (now() at time zone 'Europe/Istanbul')::date,
      '[{"meal": "lunch", "name": "Patates kızartması", "grams": 150, "kcal": 470, "fat_g": 31, "source": "ai", "fat_level": "more"}]'::jsonb
    )
  ),
  'more',
  'the chosen fat level is stored with the meal entry'
);
select is(
  (
    select coalesce(fat_level, 'null')
    from public.add_meal_entries(
      (now() at time zone 'Europe/Istanbul')::date,
      '[{"meal": "lunch", "name": "Ayran", "kcal": 75, "source": "manual"}]'::jsonb
    )
  ),
  'null',
  'entries without a fat question keep a null fat level'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date,
    '[{"meal": "lunch", "name": "Pilav", "kcal": 300, "source": "ai", "fat_level": "extra"}]'::jsonb)$$,
  '22023', null, 'an unknown fat level is rejected'
);
select throws_ok(
  $$select * from public.add_meal_entries((now() at time zone 'Europe/Istanbul')::date,
    '[{"meal": "lunch", "name": "Pilav", "kcal": 300, "source": "ai", "fat_level": 2}]'::jsonb)$$,
  '22023', null, 'a non-string fat level is rejected'
);

-- Başka kullanıcı (B).
reset role;
do $$
begin
  perform set_config('request.jwt.claim.sub', '41000000-0000-0000-0000-000000000002', false);
end;
$$;
set role authenticated;

select is(
  (
    select (select count(*) from public.foods where source = 'recipe')
      + (select count(*) from public.recipe_ingredients)
      + (select count(*) from public.saved_meals)
      + (select count(*) from public.saved_meal_items)
  )::bigint,
  0::bigint,
  'another user sees no recipes, ingredients or saved meals'
);
select throws_ok(
  $$select public.save_recipe((select id from recipe_ids where label = 'fasulye'), 'Ele geçirildi', 2, 'porsiyon', null, '[{"name": "Su", "kcal": 0}]'::jsonb)$$,
  'P0002', null, 'another user cannot edit the owner recipe'
);
select throws_ok(
  $$select public.delete_food((select id from recipe_ids where label = 'fasulye'))$$,
  'P0002', null, 'another user cannot delete the owner recipe'
);
select throws_ok(
  $$select public.delete_saved_meal((select id from recipe_ids where label = 'breakfast'))$$,
  'P0002', null, 'another user cannot delete the owner saved meal'
);
select throws_ok(
  $$select public.save_saved_meal((select id from recipe_ids where label = 'breakfast'), 'Ele geçirildi', '[{"name": "Su", "kcal": 0}]'::jsonb)$$,
  'P0002', null, 'another user cannot overwrite the owner saved meal'
);
-- Fonksiyonun yazdığı satırlar aynı ifadenin anlık görüntüsünde görünmez: kimlik önce saklanır, sonra okunur.
insert into recipe_ids (label, id)
select 'other_saved', id
from public.save_saved_meal(
  null, 'Benim öğünüm',
  jsonb_build_array(jsonb_build_object('name', 'Fasulye', 'kcal', 300, 'food_id', (select id from recipe_ids where label = 'fasulye')))
);
insert into recipe_ids (label, id)
select 'other_recipe', id
from public.save_recipe(
  null, 'Kopya fasulye', 2, 'porsiyon', null,
  jsonb_build_array(jsonb_build_object('name', 'Fasulye', 'kcal', 300, 'food_id', (select id from recipe_ids where label = 'fasulye')))
);

select is(
  (
    select coalesce(food_id::text, 'null')
    from public.saved_meal_items
    where saved_meal_id = (select id from recipe_ids where label = 'other_saved')
  ),
  'null',
  'another user cannot link the owner recipe into a saved meal'
);
select is(
  (
    select coalesce(food_id::text, 'null')
    from public.recipe_ingredients
    where recipe_id = (select id from recipe_ids where label = 'other_recipe')
  ),
  'null',
  'another user cannot link the owner recipe as an ingredient'
);

-- Sahip (A): silme.
reset role;
do $$
begin
  perform set_config('request.jwt.claim.sub', '41000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select lives_ok(
  $$select public.delete_food((select id from recipe_ids where label = 'fasulye'))$$,
  'owner can delete a recipe with delete_food'
);
select is(
  (select count(*)::bigint from public.recipe_ingredients where recipe_id = (select id from recipe_ids where label = 'fasulye')),
  0::bigint,
  'deleting a recipe removes its ingredients'
);
select is(
  (
    select kcal || ':' || coalesce(food_id::text, 'null')
    from public.meal_entries
    where id = (select id from recipe_ids where label = 'entry')
  ),
  '367:null',
  'deleting a recipe keeps past meal entries and drops their link'
);
select is(
  (
    select count(*)::bigint
    from public.saved_meal_items
    where saved_meal_id = (select id from recipe_ids where label = 'breakfast')
      and food_id is null
  ),
  2::bigint,
  'deleting a recipe drops its link from saved meal items'
);
select lives_ok(
  $$select public.delete_saved_meal((select id from recipe_ids where label = 'breakfast'))$$,
  'owner can delete a saved meal'
);
select is(
  (select count(*)::bigint from public.saved_meal_items where saved_meal_id = (select id from recipe_ids where label = 'breakfast')),
  0::bigint,
  'deleting a saved meal removes its items'
);
select throws_ok(
  $$select public.delete_saved_meal((select id from recipe_ids where label = 'breakfast'))$$,
  'P0002', null, 'deleting a missing saved meal is not found'
);

-- Oturumsuz çağrı ve anon.
reset role;
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;
set role authenticated;

select throws_ok(
  $$select public.save_saved_meal(null, 'Oturumsuz', '[{"name": "Elma", "kcal": 80}]'::jsonb)$$,
  '42501', null, 'saved meal RPCs require an authenticated user'
);

reset role;
set role anon;

select throws_ok(
  $$select public.save_recipe(null, 'Anon', 1, 'porsiyon', null, '[{"name": "Elma", "kcal": 80}]'::jsonb)$$,
  '42501', null, 'anon cannot execute recipe RPCs'
);

reset role;

-- Kullanıcı silinince tarifler ve kayıtlı öğünler de silinir.
do $$
begin
  perform set_config('request.jwt.claim.sub', '41000000-0000-0000-0000-000000000003', false);
  perform public.save_recipe(null, 'Cascade pilav', 4, 'porsiyon', null, '[{"name": "Pirinç", "grams": 200, "kcal": 730}]'::jsonb);
  perform public.save_saved_meal(null, 'Cascade öğün', '[{"name": "Elma", "kcal": 80}]'::jsonb);
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

delete from auth.users
where id = '41000000-0000-0000-0000-000000000003';

select is(
  (
    select (select count(*) from public.foods where user_id = '41000000-0000-0000-0000-000000000003')
      + (select count(*) from public.recipe_ingredients where user_id = '41000000-0000-0000-0000-000000000003')
      + (select count(*) from public.saved_meals where user_id = '41000000-0000-0000-0000-000000000003')
      + (select count(*) from public.saved_meal_items where user_id = '41000000-0000-0000-0000-000000000003')
  )::bigint,
  0::bigint,
  'deleting the auth user cascades to recipes and saved meals'
);

do $$
begin
  delete from auth.users
  where id in (
    '41000000-0000-0000-0000-000000000001',
    '41000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
