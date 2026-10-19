-- Beslenme (kalori takibi) veri katmanı: profil hedefleri, kişisel yemek kütüphanesi,
-- öğün kalemleri, kilo ve su kayıtları.
-- Sağlık verisidir: satırlar yalnız sahibine RLS ile okunur. authenticated rolüne
-- tablolarda yalnız select verilir; bütün yazmalar app_private security definer
-- RPC'leri ve public security invoker wrapper'ları üzerinden yapılır.
-- Tarih alanları İstanbul yerel günüdür (getIstanbulDateKey ile aynı).

create schema if not exists app_private;

create table if not exists public.nutrition_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  sex text not null check (sex in ('female', 'male')),
  birth_date date not null check (birth_date >= date '1900-01-01'),
  height_cm numeric(4,1) not null check (height_cm between 100 and 250),
  activity_level text not null check (
    activity_level in ('sedentary', 'light', 'moderate', 'active', 'very_active')
  ),
  goal text not null check (goal in ('lose', 'maintain', 'gain')),
  kcal_target integer not null check (kcal_target between 800 and 6000),
  protein_g_target integer not null check (protein_g_target between 0 and 500),
  carbs_g_target integer not null check (carbs_g_target between 0 and 1000),
  fat_g_target integer not null check (fat_g_target between 0 and 400),
  targets_overridden boolean not null default false,
  water_ml_target integer not null default 2000 check (water_ml_target between 500 and 6000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Besin değerleri bir porsiyon içindir (serving_description / serving_grams).
-- Open Food Facts gibi 100 g bazlı kaynaklarda porsiyon "100 g" olarak saklanır.
create table if not exists public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120 and name = btrim(name)),
  aliases text[] not null default '{}' check (cardinality(aliases) <= 20),
  barcode text check (barcode ~ '^[0-9]{8,14}$'),
  serving_description text check (
    serving_description is null or char_length(btrim(serving_description)) between 1 and 80
  ),
  serving_grams numeric(6,1) check (serving_grams is null or (serving_grams > 0 and serving_grams <= 5000)),
  kcal integer not null check (kcal between 0 and 10000),
  protein_g numeric(5,1) not null default 0 check (protein_g between 0 and 1000),
  carbs_g numeric(5,1) not null default 0 check (carbs_g between 0 and 1000),
  fat_g numeric(5,1) not null default 0 check (fat_g between 0 and 1000),
  source text not null check (source in ('manual', 'ai_correction', 'open_food_facts', 'label_photo')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, barcode)
);

create index if not exists foods_user_name_idx
  on public.foods (user_id, lower(name));

create table if not exists public.meal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  eaten_on date not null check (eaten_on >= date '2000-01-01'),
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snack')),
  name text not null check (char_length(btrim(name)) between 1 and 120 and name = btrim(name)),
  quantity numeric(7,2) check (quantity is null or (quantity > 0 and quantity <= 10000)),
  unit text check (unit is null or char_length(btrim(unit)) between 1 and 30),
  grams numeric(6,1) check (grams is null or (grams > 0 and grams <= 5000)),
  kcal integer not null check (kcal between 0 and 10000),
  protein_g numeric(5,1) not null default 0 check (protein_g between 0 and 1000),
  carbs_g numeric(5,1) not null default 0 check (carbs_g between 0 and 1000),
  fat_g numeric(5,1) not null default 0 check (fat_g between 0 and 1000),
  food_id uuid,
  source text not null check (source in ('ai', 'manual', 'barcode', 'library')),
  raw_input text check (raw_input is null or char_length(raw_input) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Kütüphane kalemi başka kullanıcıya ait olamaz; kalem silinirse kayıt kalır, bağ kopar.
  foreign key (food_id, user_id) references public.foods(id, user_id) on delete set null (food_id)
);

create index if not exists meal_entries_user_day_idx
  on public.meal_entries (user_id, eaten_on, created_at);

create index if not exists meal_entries_food_idx
  on public.meal_entries (food_id, user_id)
  where food_id is not null;

create table if not exists public.weight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  logged_on date not null check (logged_on >= date '2000-01-01'),
  weight_kg numeric(4,1) not null check (weight_kg between 20 and 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, logged_on)
);

create table if not exists public.water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  logged_on date not null check (logged_on >= date '2000-01-01'),
  amount_ml integer not null check (amount_ml between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists water_logs_user_day_idx
  on public.water_logs (user_id, logged_on, created_at);

drop trigger if exists set_nutrition_profiles_updated_at on public.nutrition_profiles;
create trigger set_nutrition_profiles_updated_at
before update on public.nutrition_profiles
for each row execute function public.set_updated_at();

drop trigger if exists set_foods_updated_at on public.foods;
create trigger set_foods_updated_at
before update on public.foods
for each row execute function public.set_updated_at();

drop trigger if exists set_meal_entries_updated_at on public.meal_entries;
create trigger set_meal_entries_updated_at
before update on public.meal_entries
for each row execute function public.set_updated_at();

drop trigger if exists set_weight_logs_updated_at on public.weight_logs;
create trigger set_weight_logs_updated_at
before update on public.weight_logs
for each row execute function public.set_updated_at();

alter table public.nutrition_profiles enable row level security;
alter table public.foods enable row level security;
alter table public.meal_entries enable row level security;
alter table public.weight_logs enable row level security;
alter table public.water_logs enable row level security;

-- Supabase default privileges yeni public tablolara anon/authenticated için tam yetki verir;
-- burada yalnız authenticated select bırakılır.
revoke all on public.nutrition_profiles, public.foods, public.meal_entries, public.weight_logs, public.water_logs
  from public, anon, authenticated;
grant select on public.nutrition_profiles, public.foods, public.meal_entries, public.weight_logs, public.water_logs
  to authenticated;

drop policy if exists "nutrition_profiles_select_own" on public.nutrition_profiles;
create policy "nutrition_profiles_select_own"
on public.nutrition_profiles
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "foods_select_own" on public.foods;
create policy "foods_select_own"
on public.foods
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "meal_entries_select_own" on public.meal_entries;
create policy "meal_entries_select_own"
on public.meal_entries
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "weight_logs_select_own" on public.weight_logs;
create policy "weight_logs_select_own"
on public.weight_logs
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "water_logs_select_own" on public.water_logs;
create policy "water_logs_select_own"
on public.water_logs
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Ortak yardımcılar yalnız definer RPC'lerin içinden çağrılır; authenticated doğrudan çalıştıramaz.
-- Doğrulama hataları 22023 (invalid_parameter_value),
-- bulunamayan satırlar P0002 (no_data_found) ile döner; UI bu kodlara göre mesaj seçebilir.

create or replace function app_private.nutrition_require_user()
returns uuid
language plpgsql
stable
set search_path = pg_catalog
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Nutrition RPC requires an authenticated user' using errcode = '42501';
  end if;

  return current_user_id;
end;
$$;

create or replace function app_private.nutrition_check_day(p_day date)
returns void
language plpgsql
stable
set search_path = pg_catalog
as $$
begin
  -- Gelecek günlere kayıt yok; saat dilimi kayması için İstanbul bugününe bir gün tolerans.
  if p_day is null
    or p_day < date '2000-01-01'
    or p_day > (now() at time zone 'Europe/Istanbul')::date + 1 then
    raise exception 'Nutrition date is out of range' using errcode = '22023';
  end if;
end;
$$;

revoke all on function app_private.nutrition_require_user() from public, anon, authenticated;
revoke all on function app_private.nutrition_check_day(date) from public, anon, authenticated;

create or replace function app_private.upsert_nutrition_profile(
  p_sex text,
  p_birth_date date,
  p_height_cm numeric,
  p_activity_level text,
  p_goal text,
  p_kcal_target integer,
  p_protein_g_target integer,
  p_carbs_g_target integer,
  p_fat_g_target integer,
  p_targets_overridden boolean,
  p_water_ml_target integer
)
returns public.nutrition_profiles
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  saved_profile public.nutrition_profiles;
begin
  if p_birth_date is null
    or p_birth_date > local_today - interval '13 years'
    or p_birth_date < local_today - interval '100 years' then
    raise exception 'Birth date must give an age between 13 and 100' using errcode = '22023';
  end if;

  begin
    insert into public.nutrition_profiles (
      user_id,
      sex,
      birth_date,
      height_cm,
      activity_level,
      goal,
      kcal_target,
      protein_g_target,
      carbs_g_target,
      fat_g_target,
      targets_overridden,
      water_ml_target
    )
    values (
      current_user_id,
      p_sex,
      p_birth_date,
      p_height_cm,
      p_activity_level,
      p_goal,
      p_kcal_target,
      p_protein_g_target,
      p_carbs_g_target,
      p_fat_g_target,
      coalesce(p_targets_overridden, false),
      coalesce(p_water_ml_target, 2000)
    )
    on conflict (user_id) do update
    set
      sex = excluded.sex,
      birth_date = excluded.birth_date,
      height_cm = excluded.height_cm,
      activity_level = excluded.activity_level,
      goal = excluded.goal,
      kcal_target = excluded.kcal_target,
      protein_g_target = excluded.protein_g_target,
      carbs_g_target = excluded.carbs_g_target,
      fat_g_target = excluded.fat_g_target,
      targets_overridden = excluded.targets_overridden,
      water_ml_target = excluded.water_ml_target
    returning * into saved_profile;
  exception
    when check_violation or not_null_violation or numeric_value_out_of_range then
      raise exception 'Invalid nutrition profile: %', sqlerrm using errcode = '22023';
  end;

  return saved_profile;
end;
$$;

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
      from unnest(array['unit', 'food_id']) as text_key(key)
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
        raw_input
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
        clean_raw_input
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

create or replace function app_private.update_meal_entry(
  p_entry_id uuid,
  p_eaten_on date,
  p_meal text,
  p_name text,
  p_quantity numeric,
  p_unit text,
  p_grams numeric,
  p_kcal numeric,
  p_protein_g numeric,
  p_carbs_g numeric,
  p_fat_g numeric
)
returns public.meal_entries
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  updated_entry public.meal_entries;
begin
  perform app_private.nutrition_check_day(p_eaten_on);

  -- NaN between kontrolünü geçemez; round(NaN)::integer ham hata vermeden önce reddedilir.
  if p_kcal is null or p_kcal not between 0 and 10000 then
    raise exception 'Meal item kcal must be between 0 and 10000' using errcode = '22023';
  end if;

  begin
    update public.meal_entries
    set
      eaten_on = p_eaten_on,
      meal = p_meal,
      name = btrim(coalesce(p_name, '')),
      quantity = p_quantity,
      unit = nullif(btrim(coalesce(p_unit, '')), ''),
      grams = p_grams,
      kcal = round(p_kcal)::integer,
      protein_g = coalesce(p_protein_g, 0),
      carbs_g = coalesce(p_carbs_g, 0),
      fat_g = coalesce(p_fat_g, 0)
    where id = p_entry_id
      and user_id = current_user_id
    returning * into updated_entry;
  exception
    when check_violation or not_null_violation or numeric_value_out_of_range then
      raise exception 'Invalid meal item: %', sqlerrm using errcode = '22023';
  end;

  if updated_entry.id is null then
    raise exception 'Meal entry not found' using errcode = 'P0002';
  end if;

  return updated_entry;
end;
$$;

create or replace function app_private.delete_meal_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
begin
  delete from public.meal_entries
  where id = p_entry_id
    and user_id = current_user_id;

  if not found then
    raise exception 'Meal entry not found' using errcode = 'P0002';
  end if;
end;
$$;

-- p_food_id verilirse o satır güncellenir. Verilmezse aynı barkodlu, barkod yoksa aynı
-- adlı (büyük/küçük harf duyarsız, barkodsuz) kalem güncellenir; yoksa yeni kalem eklenir.
-- Böylece onay kartındaki tekrarlı düzeltmeler kütüphanede kopya üretmez.
-- Güncelleme tam değiştirmedir: null gelen barkod/porsiyon/alias alanları temizlenir.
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

create or replace function app_private.delete_food(p_food_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
begin
  delete from public.foods
  where id = p_food_id
    and user_id = current_user_id;

  if not found then
    raise exception 'Food not found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function app_private.add_water_log(p_logged_on date, p_amount_ml integer)
returns public.water_logs
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  new_log public.water_logs;
begin
  perform app_private.nutrition_check_day(p_logged_on);

  if p_amount_ml is null or p_amount_ml not between 1 and 5000 then
    raise exception 'Water amount must be between 1 and 5000 ml' using errcode = '22023';
  end if;

  insert into public.water_logs (user_id, logged_on, amount_ml)
  values (current_user_id, p_logged_on, p_amount_ml)
  returning * into new_log;

  return new_log;
end;
$$;

create or replace function app_private.delete_water_log(p_log_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
begin
  delete from public.water_logs
  where id = p_log_id
    and user_id = current_user_id;

  if not found then
    raise exception 'Water log not found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function app_private.upsert_weight_log(p_logged_on date, p_weight_kg numeric)
returns public.weight_logs
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  saved_log public.weight_logs;
begin
  perform app_private.nutrition_check_day(p_logged_on);

  if p_weight_kg is null or p_weight_kg not between 20 and 400 then
    raise exception 'Weight must be between 20 and 400 kg' using errcode = '22023';
  end if;

  insert into public.weight_logs (user_id, logged_on, weight_kg)
  values (current_user_id, p_logged_on, round(p_weight_kg, 1))
  on conflict (user_id, logged_on) do update
  set weight_kg = excluded.weight_kg
  returning * into saved_log;

  return saved_log;
end;
$$;

create or replace function app_private.delete_weight_log(p_logged_on date)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
begin
  delete from public.weight_logs
  where user_id = current_user_id
    and logged_on = p_logged_on;

  if not found then
    raise exception 'Weight log not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function app_private.upsert_nutrition_profile(text, date, numeric, text, text, integer, integer, integer, integer, boolean, integer) from public, anon;
revoke all on function app_private.add_meal_entries(date, jsonb, text) from public, anon;
revoke all on function app_private.update_meal_entry(uuid, date, text, text, numeric, text, numeric, numeric, numeric, numeric, numeric) from public, anon;
revoke all on function app_private.delete_meal_entry(uuid) from public, anon;
revoke all on function app_private.upsert_food(uuid, text, text[], text, text, numeric, numeric, numeric, numeric, numeric, text) from public, anon;
revoke all on function app_private.delete_food(uuid) from public, anon;
revoke all on function app_private.add_water_log(date, integer) from public, anon;
revoke all on function app_private.delete_water_log(uuid) from public, anon;
revoke all on function app_private.upsert_weight_log(date, numeric) from public, anon;
revoke all on function app_private.delete_weight_log(date) from public, anon;

grant execute on function app_private.upsert_nutrition_profile(text, date, numeric, text, text, integer, integer, integer, integer, boolean, integer) to authenticated;
grant execute on function app_private.add_meal_entries(date, jsonb, text) to authenticated;
grant execute on function app_private.update_meal_entry(uuid, date, text, text, numeric, text, numeric, numeric, numeric, numeric, numeric) to authenticated;
grant execute on function app_private.delete_meal_entry(uuid) to authenticated;
grant execute on function app_private.upsert_food(uuid, text, text[], text, text, numeric, numeric, numeric, numeric, numeric, text) to authenticated;
grant execute on function app_private.delete_food(uuid) to authenticated;
grant execute on function app_private.add_water_log(date, integer) to authenticated;
grant execute on function app_private.delete_water_log(uuid) to authenticated;
grant execute on function app_private.upsert_weight_log(date, numeric) to authenticated;
grant execute on function app_private.delete_weight_log(date) to authenticated;

-- Wrapper'lar app_private fonksiyonlarının içine yalnız sahipliği auth.uid() ile doğrulanan
-- definer gövdesini taşır; kendileri invoker'dır.

create or replace function public.upsert_nutrition_profile(
  p_sex text,
  p_birth_date date,
  p_height_cm numeric,
  p_activity_level text,
  p_goal text,
  p_kcal_target integer,
  p_protein_g_target integer,
  p_carbs_g_target integer,
  p_fat_g_target integer,
  p_targets_overridden boolean,
  p_water_ml_target integer
)
returns public.nutrition_profiles
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.upsert_nutrition_profile(
    p_sex,
    p_birth_date,
    p_height_cm,
    p_activity_level,
    p_goal,
    p_kcal_target,
    p_protein_g_target,
    p_carbs_g_target,
    p_fat_g_target,
    p_targets_overridden,
    p_water_ml_target
  );
$$;

create or replace function public.add_meal_entries(
  p_eaten_on date,
  p_items jsonb,
  p_raw_input text default null
)
returns setof public.meal_entries
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.add_meal_entries(p_eaten_on, p_items, p_raw_input);
$$;

create or replace function public.update_meal_entry(
  p_entry_id uuid,
  p_eaten_on date,
  p_meal text,
  p_name text,
  p_quantity numeric,
  p_unit text,
  p_grams numeric,
  p_kcal numeric,
  p_protein_g numeric,
  p_carbs_g numeric,
  p_fat_g numeric
)
returns public.meal_entries
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.update_meal_entry(
    p_entry_id,
    p_eaten_on,
    p_meal,
    p_name,
    p_quantity,
    p_unit,
    p_grams,
    p_kcal,
    p_protein_g,
    p_carbs_g,
    p_fat_g
  );
$$;

create or replace function public.delete_meal_entry(p_entry_id uuid)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_meal_entry(p_entry_id);
$$;

create or replace function public.upsert_food(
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
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.upsert_food(
    p_food_id,
    p_name,
    p_aliases,
    p_barcode,
    p_serving_description,
    p_serving_grams,
    p_kcal,
    p_protein_g,
    p_carbs_g,
    p_fat_g,
    p_source
  );
$$;

create or replace function public.delete_food(p_food_id uuid)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_food(p_food_id);
$$;

create or replace function public.add_water_log(p_logged_on date, p_amount_ml integer)
returns public.water_logs
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.add_water_log(p_logged_on, p_amount_ml);
$$;

create or replace function public.delete_water_log(p_log_id uuid)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_water_log(p_log_id);
$$;

create or replace function public.upsert_weight_log(p_logged_on date, p_weight_kg numeric)
returns public.weight_logs
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.upsert_weight_log(p_logged_on, p_weight_kg);
$$;

create or replace function public.delete_weight_log(p_logged_on date)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_weight_log(p_logged_on);
$$;

-- Okuma RPC'leri security invoker'dır; RLS ve açık user_id filtresi birlikte uygulanır.

create or replace function public.get_nutrition_day(p_day date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
  result jsonb;
begin
  if current_user_id is null then
    raise exception 'get_nutrition_day requires an authenticated user' using errcode = '42501';
  end if;

  if p_day is null then
    raise exception 'Nutrition date is required' using errcode = '22023';
  end if;

  with day_entries as (
    select entry.*
    from public.meal_entries entry
    where entry.user_id = current_user_id
      and entry.eaten_on = p_day
  ),
  meal_names as (
    select meal_name, sort_order
    from unnest(array['breakfast', 'lunch', 'dinner', 'snack']) with ordinality as meal_list(meal_name, sort_order)
  ),
  meal_totals as (
    select
      meal_names.meal_name,
      meal_names.sort_order,
      count(day_entries.id)::integer as entry_count,
      coalesce(sum(day_entries.kcal), 0)::integer as kcal,
      coalesce(sum(day_entries.protein_g), 0) as protein_g,
      coalesce(sum(day_entries.carbs_g), 0) as carbs_g,
      coalesce(sum(day_entries.fat_g), 0) as fat_g
    from meal_names
    left join day_entries on day_entries.meal = meal_names.meal_name
    group by meal_names.meal_name, meal_names.sort_order
  ),
  day_water as (
    select water.id, water.amount_ml, water.created_at
    from public.water_logs water
    where water.user_id = current_user_id
      and water.logged_on = p_day
  )
  select jsonb_build_object(
    'date', p_day,
    'profile', (
      select to_jsonb(profile) - 'user_id'
      from public.nutrition_profiles profile
      where profile.user_id = current_user_id
    ),
    'entries', coalesce((
      select jsonb_agg(
        to_jsonb(day_entries) - 'user_id'
        order by meal_names.sort_order, day_entries.created_at, day_entries.id
      )
      from day_entries
      join meal_names on meal_names.meal_name = day_entries.meal
    ), '[]'::jsonb),
    'meals', (
      select jsonb_agg(
        jsonb_build_object(
          'meal', meal_totals.meal_name,
          'entry_count', meal_totals.entry_count,
          'kcal', meal_totals.kcal,
          'protein_g', meal_totals.protein_g,
          'carbs_g', meal_totals.carbs_g,
          'fat_g', meal_totals.fat_g
        )
        order by meal_totals.sort_order
      )
      from meal_totals
    ),
    'totals', (
      select jsonb_build_object(
        'entry_count', coalesce(sum(meal_totals.entry_count), 0)::integer,
        'kcal', coalesce(sum(meal_totals.kcal), 0)::integer,
        'protein_g', coalesce(sum(meal_totals.protein_g), 0),
        'carbs_g', coalesce(sum(meal_totals.carbs_g), 0),
        'fat_g', coalesce(sum(meal_totals.fat_g), 0)
      )
      from meal_totals
    ),
    'water_ml', (select coalesce(sum(day_water.amount_ml), 0)::integer from day_water),
    'water_logs', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', day_water.id, 'amount_ml', day_water.amount_ml, 'created_at', day_water.created_at)
        order by day_water.created_at, day_water.id
      )
      from day_water
    ), '[]'::jsonb),
    'weight_kg', (
      select weight.weight_kg
      from public.weight_logs weight
      where weight.user_id = current_user_id
        and weight.logged_on = p_day
    ),
    'latest_weight', (
      select jsonb_build_object('logged_on', weight.logged_on, 'weight_kg', weight.weight_kg)
      from public.weight_logs weight
      where weight.user_id = current_user_id
        and weight.logged_on <= p_day
      order by weight.logged_on desc
      limit 1
    )
  )
  into result;

  return result;
end;
$$;

create or replace function public.get_nutrition_week(p_end_date date)
returns table (
  day date,
  entry_count integer,
  kcal integer,
  protein_g numeric,
  carbs_g numeric,
  fat_g numeric,
  water_ml integer,
  weight_kg numeric
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'get_nutrition_week requires an authenticated user' using errcode = '42501';
  end if;

  if p_end_date is null then
    raise exception 'Nutrition date is required' using errcode = '22023';
  end if;

  return query
  with days as (
    select generate_series(p_end_date - 6, p_end_date, interval '1 day')::date as day
  ),
  entry_totals as (
    select
      entry.eaten_on,
      count(*)::integer as entry_count,
      sum(entry.kcal)::integer as kcal,
      sum(entry.protein_g) as protein_g,
      sum(entry.carbs_g) as carbs_g,
      sum(entry.fat_g) as fat_g
    from public.meal_entries entry
    where entry.user_id = current_user_id
      and entry.eaten_on between p_end_date - 6 and p_end_date
    group by entry.eaten_on
  ),
  water_totals as (
    select water.logged_on, sum(water.amount_ml)::integer as water_ml
    from public.water_logs water
    where water.user_id = current_user_id
      and water.logged_on between p_end_date - 6 and p_end_date
    group by water.logged_on
  )
  select
    days.day,
    coalesce(entry_totals.entry_count, 0),
    coalesce(entry_totals.kcal, 0),
    coalesce(entry_totals.protein_g, 0),
    coalesce(entry_totals.carbs_g, 0),
    coalesce(entry_totals.fat_g, 0),
    coalesce(water_totals.water_ml, 0),
    weight.weight_kg
  from days
  left join entry_totals on entry_totals.eaten_on = days.day
  left join water_totals on water_totals.logged_on = days.day
  left join public.weight_logs weight
    on weight.user_id = current_user_id
    and weight.logged_on = days.day
  order by days.day;
end;
$$;

revoke all on function public.upsert_nutrition_profile(text, date, numeric, text, text, integer, integer, integer, integer, boolean, integer) from public, anon;
revoke all on function public.add_meal_entries(date, jsonb, text) from public, anon;
revoke all on function public.update_meal_entry(uuid, date, text, text, numeric, text, numeric, numeric, numeric, numeric, numeric) from public, anon;
revoke all on function public.delete_meal_entry(uuid) from public, anon;
revoke all on function public.upsert_food(uuid, text, text[], text, text, numeric, numeric, numeric, numeric, numeric, text) from public, anon;
revoke all on function public.delete_food(uuid) from public, anon;
revoke all on function public.add_water_log(date, integer) from public, anon;
revoke all on function public.delete_water_log(uuid) from public, anon;
revoke all on function public.upsert_weight_log(date, numeric) from public, anon;
revoke all on function public.delete_weight_log(date) from public, anon;
revoke all on function public.get_nutrition_day(date) from public, anon;
revoke all on function public.get_nutrition_week(date) from public, anon;

grant execute on function public.upsert_nutrition_profile(text, date, numeric, text, text, integer, integer, integer, integer, boolean, integer) to authenticated;
grant execute on function public.add_meal_entries(date, jsonb, text) to authenticated;
grant execute on function public.update_meal_entry(uuid, date, text, text, numeric, text, numeric, numeric, numeric, numeric, numeric) to authenticated;
grant execute on function public.delete_meal_entry(uuid) to authenticated;
grant execute on function public.upsert_food(uuid, text, text[], text, text, numeric, numeric, numeric, numeric, numeric, text) to authenticated;
grant execute on function public.delete_food(uuid) to authenticated;
grant execute on function public.add_water_log(date, integer) to authenticated;
grant execute on function public.delete_water_log(uuid) to authenticated;
grant execute on function public.upsert_weight_log(date, numeric) to authenticated;
grant execute on function public.delete_weight_log(date) to authenticated;
grant execute on function public.get_nutrition_day(date) to authenticated;
grant execute on function public.get_nutrition_week(date) to authenticated;
