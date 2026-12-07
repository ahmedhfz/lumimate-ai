-- Öğün kalemlerinin ekleme sırası.
--
-- Sorun: add_meal_entries kalemleri tek işlemde döngüyle ekler. meal_entries.created_at varsayılanı now() (işlemin
-- başlangıç anı) olduğu için aynı çağrıdaki bütün kalemler aynı zamanı alır; get_nutrition_day kalemleri
-- (öğün sırası, created_at, id) ile dizdiğinden eşit zamanlı kalemler rastgele uuid sırasına düşer ("pilav, cacık,
-- ayran" diye girilen öğün listede başka sırada görünür).
--
-- Çözüm: add_meal_entries her kaleme açıkça artan bir zaman yazar: greatest(clock_timestamp(), önceki kalem + 1 µs).
-- clock_timestamp() kalemin gerçek yazılma anıdır; "önceki + 1 µs" alt sınırı, saat çözünürlüğü (1 µs) içinde iki kalem
-- yazılsa ya da sistem saati geri gitse bile çağrı içindeki sıranın kesin artmasını sağlar. Kalemler dizideki sırayla
-- işlenir (with ordinality). Aynı işlemde art arda yapılan çağrılar da clock_timestamp() sayesinde sırayla dizilir.
--
-- created_at ile updated_at aynı değeri alır (eskiden ikisi de now() idi). Asistanın öğün ekleme "Geri al"ı
-- (apps/web/lib/ai/tools/nutrition-tools.ts) updated_at ≠ created_at olan kalemi "sonradan düzenlenmiş" sayıp silmez.
-- Bu yüzden yalnız sütun varsayılanını clock_timestamp() yapmak seçilmedi: updated_at varsayılanı now() kaldığından
-- yeni her kalem düzenlenmiş görünür ve geri alma kırılırdı.
--
-- Geriye uyumludur: tablo, sütun, varsayılan, RPC imzası ve dönüş tipi değişmez; eski ve yeni istemci aynı RPC'yi
-- çağırır. Önceden aynı zamanla yazılmış kalemlerin gerçek sırası bilinmediği için düzeltilmez (eskisi gibi id sırasında
-- kalır).

create schema if not exists app_private;

-- 20261116110000_add_home_recipes_and_saved_meals'daki gövdeyle aynı; farklar: kalemler dizideki sırayla işlenir ve her
-- kalem created_at = updated_at = entry_stamp ile yazılır.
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
  entry_stamp timestamptz;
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
  for item in
    select element.value
    from jsonb_array_elements(p_items) with ordinality as element(value, ordinal)
    order by element.ordinal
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

    -- İlk kalemde entry_stamp null'dır; greatest null'ı yok sayar.
    entry_stamp := greatest(clock_timestamp(), entry_stamp + interval '1 microsecond');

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
        fat_level,
        created_at,
        updated_at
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
        nullif(btrim(coalesce(item ->> 'fat_level', '')), ''),
        entry_stamp,
        entry_stamp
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

-- create or replace yetkileri korur; 20261020120000_add_nutrition'daki yetkiler yine de açıkça yinelenir.
revoke all on function app_private.add_meal_entries(date, jsonb, text) from public, anon;
grant execute on function app_private.add_meal_entries(date, jsonb, text) to authenticated;
