-- Ev yemeği tarifleri, kayıtlı öğünler ve yağ seçimi.
--
-- 1. Tarif (tencere yemeği): kişisel kütüphanede (foods) source = 'recipe' satırıdır. Malzemeler recipe_ingredients'ta
--    tutulur; satırın porsiyon değerleri malzemelerin toplamından RPC içinde hesaplanır (istemcinin gönderdiği toplam
--    kullanılmaz). Verim porsiyon sayısıdır (recipe_servings + kullanıcının birimi: "kepçe", "kase"...) ya da pişmiş
--    toplam ağırlıktır (recipe_total_grams); ikisi birlikte de verilebilir. Tarif kütüphanede olduğu için aramada ve
--    öğün metni ayrıştırmasının kütüphane bağlamında da görünür. Düzenleme geçmiş öğün kayıtlarını değiştirmez:
--    meal_entries değerleri kayıt anında yazılır, yalnız food_id bağı kalır.
-- 2. Kayıtlı öğün: adlandırılmış kalem listesi (saved_meals + saved_meal_items). Eklenirken kalemler öğün taslağına
--    aynı miktarlarla kopyalanır; kayıt add_meal_entries ile yapılır.
-- 3. meal_entries.fat_level: öğün ayrıştırmasından sonra sorulan "yağ: az / normal / bol" seçiminin kayıt anındaki
--    değeri (sorulmayan kalemde null). Değerler kalemin kcal/makrolarına zaten uygulanmış gelir; sütun geçmiş seçimi
--    bir sonraki ayrıştırmada varsayılan yapmak içindir.
--
-- Sağlık verisidir: yeni tablolar yalnız sahibine RLS ile okunur; authenticated'a yalnız select verilir. Yazmalar
-- app_private security definer RPC'leri ve aynı adlı public security invoker wrapper'larıyla yapılır. Hata kodları
-- beslenme şemasıyla aynıdır: doğrulama 22023, bulunamayan/başkasına ait satır P0002, oturum yok 42501, aynı adlı
-- başka tarif ya da kayıtlı öğün 23505.
-- Geriye uyumludur: yeni sütunlar null olabilir, mevcut RPC imzaları değişmez.

create schema if not exists app_private;

-- ---------- 1. Tarifler ----------

alter table public.foods
  add column if not exists recipe_servings numeric(4,1),
  add column if not exists recipe_unit text,
  add column if not exists recipe_total_grams numeric(7,1);

alter table public.foods drop constraint if exists foods_source_check;
alter table public.foods
  add constraint foods_source_check
  check (source in ('manual', 'ai_correction', 'open_food_facts', 'label_photo', 'recipe'));

alter table public.foods drop constraint if exists foods_recipe_servings_check;
alter table public.foods
  add constraint foods_recipe_servings_check
  check (recipe_servings is null or (recipe_servings > 0 and recipe_servings <= 100));

alter table public.foods drop constraint if exists foods_recipe_unit_check;
alter table public.foods
  add constraint foods_recipe_unit_check
  check (recipe_unit is null or (char_length(recipe_unit) between 1 and 20 and recipe_unit = btrim(recipe_unit)));

alter table public.foods drop constraint if exists foods_recipe_total_grams_check;
alter table public.foods
  add constraint foods_recipe_total_grams_check
  check (recipe_total_grams is null or (recipe_total_grams > 0 and recipe_total_grams <= 50000));

-- Tarif satırı: barkodu yok; verimi porsiyon (birimiyle) ya da pişmiş ağırlık. Diğer satırlarda tarif alanları boş.
alter table public.foods drop constraint if exists foods_recipe_shape_check;
alter table public.foods
  add constraint foods_recipe_shape_check
  check (
    case
      when source = 'recipe' then
        barcode is null
        and (recipe_servings is not null or recipe_total_grams is not null)
        and (recipe_servings is null) = (recipe_unit is null)
      else recipe_servings is null and recipe_unit is null and recipe_total_grams is null
    end
  );

-- Aynı adlı iki tarif olmaz (aramada ve AI bağlamında hangisinin kastedildiği belirsiz kalırdı). Ürünlerle ad çakışması
-- serbesttir; upsert_food ad eşleşmesinde tarifleri atlar.
create unique index if not exists foods_recipe_name_key
  on public.foods (user_id, lower(name))
  where source = 'recipe';

create table if not exists public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null,
  user_id uuid not null,
  position smallint not null check (position between 0 and 29),
  name text not null check (char_length(btrim(name)) between 1 and 120 and name = btrim(name)),
  quantity numeric(7,2) check (quantity is null or (quantity > 0 and quantity <= 10000)),
  unit text check (unit is null or char_length(btrim(unit)) between 1 and 30),
  grams numeric(6,1) check (grams is null or (grams > 0 and grams <= 5000)),
  kcal integer not null check (kcal between 0 and 10000),
  protein_g numeric(5,1) not null default 0 check (protein_g between 0 and 1000),
  carbs_g numeric(5,1) not null default 0 check (carbs_g between 0 and 1000),
  fat_g numeric(5,1) not null default 0 check (fat_g between 0 and 1000),
  -- Malzeme kütüphanedeki bir ürün ya da başka bir tarifse bağ; silinirse malzeme kalır, bağ kopar.
  food_id uuid,
  -- Değer AI tahmini (besin referansına bağlanamadı): düzenlemede "tahmini" işareti korunur.
  estimated boolean not null default false,
  created_at timestamptz not null default now(),
  unique (recipe_id, user_id, position),
  check (food_id is null or food_id <> recipe_id),
  foreign key (recipe_id, user_id) references public.foods(id, user_id) on delete cascade,
  foreign key (food_id, user_id) references public.foods(id, user_id) on delete set null (food_id)
);

create index if not exists recipe_ingredients_food_idx
  on public.recipe_ingredients (food_id, user_id)
  where food_id is not null;

-- ---------- 2. Kayıtlı öğünler ----------

create table if not exists public.saved_meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60 and name = btrim(name)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create unique index if not exists saved_meals_user_name_key
  on public.saved_meals (user_id, lower(name));

create table if not exists public.saved_meal_items (
  id uuid primary key default gen_random_uuid(),
  saved_meal_id uuid not null,
  user_id uuid not null,
  position smallint not null check (position between 0 and 29),
  name text not null check (char_length(btrim(name)) between 1 and 120 and name = btrim(name)),
  quantity numeric(7,2) check (quantity is null or (quantity > 0 and quantity <= 10000)),
  unit text check (unit is null or char_length(btrim(unit)) between 1 and 30),
  grams numeric(6,1) check (grams is null or (grams > 0 and grams <= 5000)),
  kcal integer not null check (kcal between 0 and 10000),
  protein_g numeric(5,1) not null default 0 check (protein_g between 0 and 1000),
  carbs_g numeric(5,1) not null default 0 check (carbs_g between 0 and 1000),
  fat_g numeric(5,1) not null default 0 check (fat_g between 0 and 1000),
  food_id uuid,
  created_at timestamptz not null default now(),
  unique (saved_meal_id, user_id, position),
  foreign key (saved_meal_id, user_id) references public.saved_meals(id, user_id) on delete cascade,
  foreign key (food_id, user_id) references public.foods(id, user_id) on delete set null (food_id)
);

create index if not exists saved_meal_items_food_idx
  on public.saved_meal_items (food_id, user_id)
  where food_id is not null;

drop trigger if exists set_saved_meals_updated_at on public.saved_meals;
create trigger set_saved_meals_updated_at
before update on public.saved_meals
for each row execute function public.set_updated_at();

-- ---------- 3. Yağ seçimi ----------

alter table public.meal_entries add column if not exists fat_level text;
alter table public.meal_entries drop constraint if exists meal_entries_fat_level_check;
alter table public.meal_entries
  add constraint meal_entries_fat_level_check
  check (fat_level is null or fat_level in ('less', 'normal', 'more'));

-- ---------- RLS ve yetkiler ----------

alter table public.recipe_ingredients enable row level security;
alter table public.saved_meals enable row level security;
alter table public.saved_meal_items enable row level security;

revoke all on public.recipe_ingredients, public.saved_meals, public.saved_meal_items from public, anon, authenticated;
grant select on public.recipe_ingredients, public.saved_meals, public.saved_meal_items to authenticated;

drop policy if exists "recipe_ingredients_select_own" on public.recipe_ingredients;
create policy "recipe_ingredients_select_own"
on public.recipe_ingredients
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "saved_meals_select_own" on public.saved_meals;
create policy "saved_meals_select_own"
on public.saved_meals
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "saved_meal_items_select_own" on public.saved_meal_items;
create policy "saved_meal_items_select_own"
on public.saved_meal_items
for select
to authenticated
using ((select auth.uid()) = user_id);

-- ---------- Ortak kalem doğrulaması ----------

-- Tarif malzemesi ve kayıtlı öğün kalemi meal_entries kalemiyle aynı JSON biçimindedir (meal ve source hariç). Tür
-- denetimi burada, değer sınırları tabloların check'lerindedir. Yalnız definer RPC'lerin içinden çağrılır.
create or replace function app_private.nutrition_check_item_shape(p_item jsonb)
returns void
language plpgsql
immutable
set search_path = pg_catalog
as $$
begin
  if jsonb_typeof(p_item) is distinct from 'object' then
    raise exception 'Each item must be a JSON object' using errcode = '22023';
  end if;

  if jsonb_typeof(p_item -> 'name') is distinct from 'string' or exists (
    select 1
    from unnest(array['unit', 'food_id']) as text_key(key)
    where p_item ? text_key.key
      and jsonb_typeof(p_item -> text_key.key) not in ('string', 'null')
  ) then
    raise exception 'Item text fields must be strings' using errcode = '22023';
  end if;

  if jsonb_typeof(p_item -> 'kcal') is distinct from 'number' then
    raise exception 'Item kcal must be a number' using errcode = '22023';
  end if;

  if exists (
    select 1
    from unnest(array['quantity', 'grams', 'protein_g', 'carbs_g', 'fat_g']) as numeric_key(key)
    where p_item ? numeric_key.key
      and jsonb_typeof(p_item -> numeric_key.key) not in ('number', 'null')
  ) then
    raise exception 'Item numeric fields must be numbers' using errcode = '22023';
  end if;

  if char_length(btrim(p_item ->> 'name')) not between 1 and 120 then
    raise exception 'Item name must be between 1 and 120 characters' using errcode = '22023';
  end if;
end;
$$;

revoke all on function app_private.nutrition_check_item_shape(jsonb) from public, anon, authenticated;

-- ---------- add_meal_entries: fat_level ----------

-- 20261020120000_add_nutrition'daki gövdeyle aynı; kalemde isteğe bağlı fat_level ('less' | 'normal' | 'more' | null)
-- kabul edilir. Alanı göndermeyen eski istemciler (ve asistanın add_meal aracı) etkilenmez.
create or replace function app_private.add_meal_entries(
  p_eaten_on date,
  p_items jsonb,
  p_raw_input text default null
)
returns setof public.meal_entries
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  item jsonb;
  item_count integer;
  clean_raw_input text := nullif(btrim(coalesce(p_raw_input, '')), '');
  clean_name text;
  clean_unit text;
  new_entry public.meal_entries;
begin
  perform app_private.nutrition_check_day(p_eaten_on);

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Meal items must be a JSON array' using errcode = '22023';
  end if;

  item_count := jsonb_array_length(p_items);

  if item_count < 1 or item_count > 30 then
    raise exception 'Meal items must contain between 1 and 30 entries' using errcode = '22023';
  end if;

  -- Tek fonksiyon çağrısı tek transaction'dır: herhangi bir kalem hata verirse
  -- önceki kalemlerin insert'leri de geri alınır.
  for item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(item) <> 'object' then
      raise exception 'Each meal item must be a JSON object' using errcode = '22023';
    end if;

    if exists (
      select 1
      from unnest(array['meal', 'name', 'source']) as text_key(key)
      where jsonb_typeof(item -> text_key.key) is distinct from 'string'
    ) or exists (
      select 1
      from unnest(array['unit', 'food_id', 'fat_level']) as text_key(key)
      where item ? text_key.key
        and jsonb_typeof(item -> text_key.key) not in ('string', 'null')
    ) then
      raise exception 'Meal item text fields must be strings' using errcode = '22023';
    end if;

    if jsonb_typeof(item -> 'kcal') is distinct from 'number' then
      raise exception 'Meal item kcal must be a number' using errcode = '22023';
    end if;

    if exists (
      select 1
      from unnest(array['quantity', 'grams', 'protein_g', 'carbs_g', 'fat_g']) as numeric_key(key)
      where item ? numeric_key.key
        and jsonb_typeof(item -> numeric_key.key) not in ('number', 'null')
    ) then
      raise exception 'Meal item numeric fields must be numbers' using errcode = '22023';
    end if;

    clean_name := btrim(coalesce(item ->> 'name', ''));
    clean_unit := nullif(btrim(coalesce(item ->> 'unit', '')), '');

    if char_length(clean_name) not between 1 and 120 then
      raise exception 'Meal item name must be between 1 and 120 characters' using errcode = '22023';
    end if;

    begin
      insert into public.meal_entries (
        user_id,
        eaten_on,
        meal,
        name,
        quantity,
        unit,
        grams,
        kcal,
        protein_g,
        carbs_g,
        fat_g,
        food_id,
        source,
        raw_input,
        fat_level
      )
      values (
        current_user_id,
        p_eaten_on,
        item ->> 'meal',
        clean_name,
        (item ->> 'quantity')::numeric,
        clean_unit,
        (item ->> 'grams')::numeric,
        round((item ->> 'kcal')::numeric)::integer,
        coalesce((item ->> 'protein_g')::numeric, 0),
        coalesce((item ->> 'carbs_g')::numeric, 0),
        coalesce((item ->> 'fat_g')::numeric, 0),
        (item ->> 'food_id')::uuid,
        item ->> 'source',
        clean_raw_input,
        nullif(btrim(coalesce(item ->> 'fat_level', '')), '')
      )
      returning * into new_entry;
    exception
      when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
        raise exception 'Invalid meal item: %', sqlerrm using errcode = '22023';
      when foreign_key_violation then
        raise exception 'Food not found' using errcode = 'P0002';
    end;

    return next new_entry;
  end loop;

  return;
end;
$$;

-- ---------- upsert_food: tarifleri ezmez ----------

-- 20261020120000_add_nutrition'daki gövdeyle aynı; iki fark: tarif satırları yalnız save_recipe ile yazılır
-- (p_source = 'recipe' reddedilir, id ile tarif hedeflenemez) ve id/barkod verilmeyen ad eşleşmesi tarifleri atlar.
-- Böylece silinen ürünün "Geri al"ı ya da aynı adlı ürün kaydı bir tarifin değerlerini ezmez.
create or replace function app_private.upsert_food(
  p_food_id uuid,
  p_name text,
  p_aliases text[],
  p_barcode text,
  p_serving_description text,
  p_serving_grams numeric,
  p_kcal numeric,
  p_protein_g numeric,
  p_carbs_g numeric,
  p_fat_g numeric,
  p_source text
)
returns public.foods
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  clean_name text := btrim(coalesce(p_name, ''));
  clean_barcode text := nullif(btrim(coalesce(p_barcode, '')), '');
  clean_aliases text[];
  target_food_id uuid;
  saved_food public.foods;
begin
  if p_kcal is null or p_kcal not between 0 and 10000 then
    raise exception 'Food kcal must be between 0 and 10000' using errcode = '22023';
  end if;

  if p_source = 'recipe' then
    raise exception 'Recipes are saved with save_recipe' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct btrim(alias)), '{}')
  into clean_aliases
  from unnest(coalesce(p_aliases, '{}')) as alias
  where nullif(btrim(alias), '') is not null;

  if exists (select 1 from unnest(clean_aliases) as alias where char_length(alias) > 60) then
    raise exception 'Food alias must be at most 60 characters' using errcode = '22023';
  end if;

  -- Aynı kullanıcının eşzamanlı kütüphane yazmaları ad eşleşmesinde kopya üretmesin.
  perform pg_advisory_xact_lock(hashtextextended('nutrition_foods:' || current_user_id::text, 0));

  if p_food_id is not null then
    select id into target_food_id
    from public.foods
    where id = p_food_id
      and user_id = current_user_id
      and source <> 'recipe'
    for update;

    if target_food_id is null then
      raise exception 'Food not found' using errcode = 'P0002';
    end if;
  elsif clean_barcode is not null then
    select id into target_food_id
    from public.foods
    where user_id = current_user_id
      and barcode = clean_barcode
    for update;
  else
    select id into target_food_id
    from public.foods
    where user_id = current_user_id
      and barcode is null
      and source <> 'recipe'
      and lower(name) = lower(clean_name)
    order by updated_at desc, id
    limit 1
    for update;
  end if;

  begin
    if target_food_id is null then
      insert into public.foods (
        user_id,
        name,
        aliases,
        barcode,
        serving_description,
        serving_grams,
        kcal,
        protein_g,
        carbs_g,
        fat_g,
        source
      )
      values (
        current_user_id,
        clean_name,
        clean_aliases,
        clean_barcode,
        nullif(btrim(coalesce(p_serving_description, '')), ''),
        p_serving_grams,
        round(p_kcal)::integer,
        coalesce(p_protein_g, 0),
        coalesce(p_carbs_g, 0),
        coalesce(p_fat_g, 0),
        p_source
      )
      returning * into saved_food;
    else
      update public.foods
      set
        name = clean_name,
        aliases = clean_aliases,
        barcode = clean_barcode,
        serving_description = nullif(btrim(coalesce(p_serving_description, '')), ''),
        serving_grams = p_serving_grams,
        kcal = round(p_kcal)::integer,
        protein_g = coalesce(p_protein_g, 0),
        carbs_g = coalesce(p_carbs_g, 0),
        fat_g = coalesce(p_fat_g, 0),
        source = p_source
      where id = target_food_id
        and user_id = current_user_id
      returning * into saved_food;
    end if;
  exception
    when unique_violation then
      raise exception 'Another food already uses this barcode' using errcode = '23505';
    when check_violation or not_null_violation or numeric_value_out_of_range then
      raise exception 'Invalid food: %', sqlerrm using errcode = '22023';
  end;

  -- Hedef satır seçimden sonra silindiyse sessizce boş satır dönmez.
  if saved_food.id is null then
    raise exception 'Food not found' using errcode = 'P0002';
  end if;

  return saved_food;
end;
$$;

-- ---------- save_recipe ----------

-- Tarifi yazar: p_recipe_id null ise yeni tarif, değilse oturum sahibinin o tarifi (ad, verim ve bütün malzemeler
-- değiştirilir; kimlik aynı kalır). Malzemeler 1-30 kalem; değerler malzemenin toplamıdır. Porsiyon değeri toplamın
-- p_servings'e bölümüdür ("1 kepçe"); yalnız pişmiş ağırlık verilirse 100 g değeri yazılır. Malzemenin food_id'si
-- oturum sahibinin kütüphanesinde yoksa bağ sessizce düşer (malzeme kalır).
create or replace function app_private.save_recipe(
  p_recipe_id uuid,
  p_name text,
  p_servings numeric,
  p_unit text,
  p_total_grams numeric,
  p_ingredients jsonb
)
returns public.foods
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  clean_name text := btrim(coalesce(p_name, ''));
  clean_unit text := nullif(btrim(coalesce(p_unit, '')), '');
  item jsonb;
  item_count integer;
  item_position integer := 0;
  total_kcal numeric := 0;
  total_protein numeric := 0;
  total_carbs numeric := 0;
  total_fat numeric := 0;
  divisor numeric;
  linked_food_id uuid;
  saved_food public.foods;
begin
  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Recipe name must be between 1 and 120 characters' using errcode = '22023';
  end if;

  if p_servings is null and p_total_grams is null then
    raise exception 'Recipe needs servings or a cooked total weight' using errcode = '22023';
  end if;

  -- NaN her sayıdan büyük sayıldığı için üst sınır denetimi onu da reddeder.
  if p_servings is not null and (p_servings <= 0 or p_servings > 100) then
    raise exception 'Recipe servings must be between 0 and 100' using errcode = '22023';
  end if;

  if p_total_grams is not null and (p_total_grams <= 0 or p_total_grams > 50000) then
    raise exception 'Recipe total weight must be between 0 and 50000 g' using errcode = '22023';
  end if;

  if (p_servings is null) <> (clean_unit is null) then
    raise exception 'Recipe unit is given together with servings' using errcode = '22023';
  end if;

  if p_ingredients is null or jsonb_typeof(p_ingredients) <> 'array' then
    raise exception 'Recipe ingredients must be a JSON array' using errcode = '22023';
  end if;

  item_count := jsonb_array_length(p_ingredients);

  if item_count < 1 or item_count > 30 then
    raise exception 'Recipe ingredients must contain between 1 and 30 entries' using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(p_ingredients)
  loop
    perform app_private.nutrition_check_item_shape(item);

    if item ? 'estimated' and jsonb_typeof(item -> 'estimated') not in ('boolean', 'null') then
      raise exception 'Ingredient estimated flag must be a boolean' using errcode = '22023';
    end if;

    total_kcal := total_kcal + round((item ->> 'kcal')::numeric);
    total_protein := total_protein + coalesce((item ->> 'protein_g')::numeric, 0);
    total_carbs := total_carbs + coalesce((item ->> 'carbs_g')::numeric, 0);
    total_fat := total_fat + coalesce((item ->> 'fat_g')::numeric, 0);
  end loop;

  divisor := coalesce(p_servings, p_total_grams / 100);

  perform pg_advisory_xact_lock(hashtextextended('nutrition_foods:' || current_user_id::text, 0));

  begin
    if p_recipe_id is null then
      insert into public.foods (
        user_id,
        name,
        aliases,
        barcode,
        serving_description,
        serving_grams,
        kcal,
        protein_g,
        carbs_g,
        fat_g,
        source,
        recipe_servings,
        recipe_unit,
        recipe_total_grams
      )
      values (
        current_user_id,
        clean_name,
        '{}',
        null,
        case when p_servings is not null then '1 ' || clean_unit else '100 g' end,
        case when p_servings is not null then round(p_total_grams / p_servings, 1) else 100 end,
        round(total_kcal / divisor)::integer,
        round(total_protein / divisor, 1),
        round(total_carbs / divisor, 1),
        round(total_fat / divisor, 1),
        'recipe',
        p_servings,
        clean_unit,
        p_total_grams
      )
      returning * into saved_food;
    else
      update public.foods
      set
        name = clean_name,
        serving_description = case when p_servings is not null then '1 ' || clean_unit else '100 g' end,
        serving_grams = case when p_servings is not null then round(p_total_grams / p_servings, 1) else 100 end,
        kcal = round(total_kcal / divisor)::integer,
        protein_g = round(total_protein / divisor, 1),
        carbs_g = round(total_carbs / divisor, 1),
        fat_g = round(total_fat / divisor, 1),
        recipe_servings = p_servings,
        recipe_unit = clean_unit,
        recipe_total_grams = p_total_grams
      where id = p_recipe_id
        and user_id = current_user_id
        and source = 'recipe'
      returning * into saved_food;

      if saved_food.id is null then
        raise exception 'Recipe not found' using errcode = 'P0002';
      end if;

      delete from public.recipe_ingredients
      where recipe_id = saved_food.id
        and user_id = current_user_id;
    end if;

    for item in select value from jsonb_array_elements(p_ingredients)
    loop
      linked_food_id := null;
      if nullif(item ->> 'food_id', '') is not null then
        select food.id into linked_food_id
        from public.foods food
        where food.id = (item ->> 'food_id')::uuid
          and food.user_id = current_user_id
          and food.id <> saved_food.id;
      end if;

      insert into public.recipe_ingredients (
        recipe_id,
        user_id,
        position,
        name,
        quantity,
        unit,
        grams,
        kcal,
        protein_g,
        carbs_g,
        fat_g,
        food_id,
        estimated
      )
      values (
        saved_food.id,
        current_user_id,
        item_position,
        btrim(item ->> 'name'),
        (item ->> 'quantity')::numeric,
        nullif(btrim(coalesce(item ->> 'unit', '')), ''),
        (item ->> 'grams')::numeric,
        round((item ->> 'kcal')::numeric)::integer,
        coalesce((item ->> 'protein_g')::numeric, 0),
        coalesce((item ->> 'carbs_g')::numeric, 0),
        coalesce((item ->> 'fat_g')::numeric, 0),
        linked_food_id,
        coalesce((item ->> 'estimated')::boolean, false)
      );

      item_position := item_position + 1;
    end loop;
  exception
    when unique_violation then
      raise exception 'Another recipe already uses this name' using errcode = '23505';
    when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
      raise exception 'Invalid recipe: %', sqlerrm using errcode = '22023';
  end;

  return saved_food;
end;
$$;

-- ---------- save_saved_meal / delete_saved_meal ----------

-- Kayıtlı öğünü yazar: p_saved_meal_id null ise yeni, değilse oturum sahibinin o kaydı (ad ve bütün kalemler
-- değiştirilir). Kalemler 1-30; değerler kalemin toplamıdır (meal_entries kalemiyle aynı). Kütüphanede olmayan food_id
-- bağı sessizce düşer.
create or replace function app_private.save_saved_meal(
  p_saved_meal_id uuid,
  p_name text,
  p_items jsonb
)
returns public.saved_meals
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  clean_name text := btrim(coalesce(p_name, ''));
  item jsonb;
  item_count integer;
  item_position integer := 0;
  linked_food_id uuid;
  saved public.saved_meals;
begin
  if char_length(clean_name) not between 1 and 60 then
    raise exception 'Saved meal name must be between 1 and 60 characters' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Saved meal items must be a JSON array' using errcode = '22023';
  end if;

  item_count := jsonb_array_length(p_items);

  if item_count < 1 or item_count > 30 then
    raise exception 'Saved meal items must contain between 1 and 30 entries' using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    perform app_private.nutrition_check_item_shape(item);
  end loop;

  begin
    if p_saved_meal_id is null then
      insert into public.saved_meals (user_id, name)
      values (current_user_id, clean_name)
      returning * into saved;
    else
      update public.saved_meals
      set name = clean_name
      where id = p_saved_meal_id
        and user_id = current_user_id
      returning * into saved;

      if saved.id is null then
        raise exception 'Saved meal not found' using errcode = 'P0002';
      end if;

      delete from public.saved_meal_items
      where saved_meal_id = saved.id
        and user_id = current_user_id;
    end if;

    for item in select value from jsonb_array_elements(p_items)
    loop
      linked_food_id := null;
      if nullif(item ->> 'food_id', '') is not null then
        select food.id into linked_food_id
        from public.foods food
        where food.id = (item ->> 'food_id')::uuid
          and food.user_id = current_user_id;
      end if;

      insert into public.saved_meal_items (
        saved_meal_id,
        user_id,
        position,
        name,
        quantity,
        unit,
        grams,
        kcal,
        protein_g,
        carbs_g,
        fat_g,
        food_id
      )
      values (
        saved.id,
        current_user_id,
        item_position,
        btrim(item ->> 'name'),
        (item ->> 'quantity')::numeric,
        nullif(btrim(coalesce(item ->> 'unit', '')), ''),
        (item ->> 'grams')::numeric,
        round((item ->> 'kcal')::numeric)::integer,
        coalesce((item ->> 'protein_g')::numeric, 0),
        coalesce((item ->> 'carbs_g')::numeric, 0),
        coalesce((item ->> 'fat_g')::numeric, 0),
        linked_food_id
      );

      item_position := item_position + 1;
    end loop;
  exception
    when unique_violation then
      raise exception 'Another saved meal already uses this name' using errcode = '23505';
    when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
      raise exception 'Invalid saved meal: %', sqlerrm using errcode = '22023';
  end;

  return saved;
end;
$$;

create or replace function app_private.delete_saved_meal(p_saved_meal_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
begin
  delete from public.saved_meals
  where id = p_saved_meal_id
    and user_id = current_user_id;

  if not found then
    raise exception 'Saved meal not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function app_private.save_recipe(uuid, text, numeric, text, numeric, jsonb) from public, anon;
revoke all on function app_private.save_saved_meal(uuid, text, jsonb) from public, anon;
revoke all on function app_private.delete_saved_meal(uuid) from public, anon;

grant execute on function app_private.save_recipe(uuid, text, numeric, text, numeric, jsonb) to authenticated;
grant execute on function app_private.save_saved_meal(uuid, text, jsonb) to authenticated;
grant execute on function app_private.delete_saved_meal(uuid) to authenticated;

create or replace function public.save_recipe(
  p_recipe_id uuid,
  p_name text,
  p_servings numeric,
  p_unit text,
  p_total_grams numeric,
  p_ingredients jsonb
)
returns public.foods
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.save_recipe(p_recipe_id, p_name, p_servings, p_unit, p_total_grams, p_ingredients);
$$;

create or replace function public.save_saved_meal(
  p_saved_meal_id uuid,
  p_name text,
  p_items jsonb
)
returns public.saved_meals
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.save_saved_meal(p_saved_meal_id, p_name, p_items);
$$;

create or replace function public.delete_saved_meal(p_saved_meal_id uuid)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_saved_meal(p_saved_meal_id);
$$;

revoke all on function public.save_recipe(uuid, text, numeric, text, numeric, jsonb) from public, anon;
revoke all on function public.save_saved_meal(uuid, text, jsonb) from public, anon;
revoke all on function public.delete_saved_meal(uuid) from public, anon;

grant execute on function public.save_recipe(uuid, text, numeric, text, numeric, jsonb) to authenticated;
grant execute on function public.save_saved_meal(uuid, text, jsonb) to authenticated;
grant execute on function public.delete_saved_meal(uuid) to authenticated;
