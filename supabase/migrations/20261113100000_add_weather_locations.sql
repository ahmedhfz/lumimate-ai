-- Kullanıcının hava durumu şehri (Ayarlar › AI › Bağlantılar › Hava durumu). Lumi'nin get_weather aracı konum
-- verilmeyen sorularda bunu kullanır.
--
-- Konum kişisel veridir: yalnız şehir düzeyi tutulur. Ad, birinci düzey idari bölge (il) ve ülke kodu Open-Meteo
-- geocoding'den (GeoNames) gelir ve uygulama sunucusunda temizlenir; koordinat 2 ondalığa (≈1 km) yuvarlanır. Cihaz
-- konumu (GPS) hiç alınmaz. Tabloyu yalnız sahibi okur (RLS); yazmalar oturum sahibinin KENDİ satırına dokunan
-- security definer RPC'lerle olur (app_private gövde + public security invoker wrapper; service-role yok).
-- Hata kodları: 42501 oturum yok, 22023 geçersiz parametre.

create schema if not exists app_private;

create table if not exists public.weather_locations (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  place_id bigint not null check (place_id between 1 and 2147483647),
  name text not null check (char_length(name) between 1 and 60 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  region text check (
    region is null or (char_length(region) between 1 and 60 and region = btrim(region) and region !~ '[[:cntrl:]]')
  ),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  latitude numeric(4, 2) not null check (latitude between -90 and 90),
  longitude numeric(5, 2) not null check (longitude between -180 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_weather_locations_updated_at on public.weather_locations;
create trigger set_weather_locations_updated_at
before update on public.weather_locations
for each row execute function public.set_updated_at();

alter table public.weather_locations enable row level security;

revoke all on public.weather_locations from public, anon, authenticated;
grant select on public.weather_locations to authenticated;

drop policy if exists "weather_locations_select_own" on public.weather_locations;
create policy "weather_locations_select_own"
on public.weather_locations
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Şehri yazar (yoksa ekler, varsa değiştirir). Metin kırpılır, boş bölge null olur, ülke kodu büyük harfe çevrilir,
-- koordinat 2 ondalığa yuvarlanır.
create or replace function app_private.save_weather_location(
  p_place_id bigint,
  p_name text,
  p_latitude numeric,
  p_longitude numeric,
  p_region text default null,
  p_country_code text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'save_weather_location requires an authenticated user' using errcode = '42501';
  end if;

  if p_place_id is null or nullif(btrim(coalesce(p_name, '')), '') is null or p_latitude is null or p_longitude is null then
    raise exception 'Weather location is incomplete' using errcode = '22023';
  end if;

  begin
    insert into public.weather_locations (user_id, place_id, name, region, country_code, latitude, longitude)
    values (
      current_user_id,
      p_place_id,
      btrim(p_name),
      nullif(btrim(coalesce(p_region, '')), ''),
      nullif(upper(btrim(coalesce(p_country_code, ''))), ''),
      round(p_latitude, 2),
      round(p_longitude, 2)
    )
    on conflict (user_id) do update
    set
      place_id = excluded.place_id,
      name = excluded.name,
      region = excluded.region,
      country_code = excluded.country_code,
      latitude = excluded.latitude,
      longitude = excluded.longitude;
  exception
    when check_violation or not_null_violation or numeric_value_out_of_range or foreign_key_violation then
      raise exception 'Invalid weather location: %', sqlerrm using errcode = '22023';
  end;
end;
$$;

-- Şehri siler; satır vardıysa true.
create or replace function app_private.delete_weather_location()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'delete_weather_location requires an authenticated user' using errcode = '42501';
  end if;

  delete from public.weather_locations
  where user_id = current_user_id;

  return found;
end;
$$;

revoke all on function app_private.save_weather_location(bigint, text, numeric, numeric, text, text) from public, anon;
revoke all on function app_private.delete_weather_location() from public, anon;

grant execute on function app_private.save_weather_location(bigint, text, numeric, numeric, text, text) to authenticated;
grant execute on function app_private.delete_weather_location() to authenticated;

create or replace function public.save_weather_location(
  p_place_id bigint,
  p_name text,
  p_latitude numeric,
  p_longitude numeric,
  p_region text default null,
  p_country_code text default null
)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.save_weather_location(p_place_id, p_name, p_latitude, p_longitude, p_region, p_country_code);
$$;

create or replace function public.delete_weather_location()
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_weather_location();
$$;

revoke all on function public.save_weather_location(bigint, text, numeric, numeric, text, text) from public, anon;
revoke all on function public.delete_weather_location() from public, anon;

grant execute on function public.save_weather_location(bigint, text, numeric, numeric, text, text) to authenticated;
grant execute on function public.delete_weather_location() to authenticated;
