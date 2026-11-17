-- Plan ve Bugün'de gösterilecek Google Takvim'lerinin seçimi.
--
-- Etkinlikler veritabanına KOPYALANMAZ: ekranlar seçili takvimlerin etkinliklerini kullanıcının kendi oturumuyla bir
-- Next route'u üzerinden Google'dan okur ve yalnız cihazda (IndexedDB okuma önbelleği) saklar
-- (docs/GOOGLE_CALENDAR_INTEGRATION.md > Plan ve Bugün'de etkinlikler). Burada yalnız hangi takvimlerin gösterileceği
-- tutulur: bağlantı satırının yeni kolonu (tablo bütün Data API rollerine kapalı kalır; erişim yalnız oturum sahibinin
-- kendi satırına dokunan security definer RPC'lerle).
--
-- display_calendar_ids: null = varsayılan (birincil takvim), boş dizi = hiçbir takvim gösterilmez, dolu dizi = o
-- takvimler (en çok 10, Google takvim kimlikleri). Bağlantı silinince seçim de silinir (satırla birlikte); başka bir
-- Google hesabına bağlanılınca (google_sub değişir) varsayılana döner. Aynı hesaba yeniden bağlanmak seçimi korur.
-- Hata kodları: 42501 oturum yok, 22023 geçersiz parametre.

alter table app_private.google_calendar_connections
  add column if not exists display_calendar_ids text[];

alter table app_private.google_calendar_connections
  drop constraint if exists google_calendar_connections_display_calendar_ids_check;

alter table app_private.google_calendar_connections
  add constraint google_calendar_connections_display_calendar_ids_check check (
    display_calendar_ids is null
    or (
      cardinality(display_calendar_ids) <= 10
      and array_position(display_calendar_ids, null) is null
    )
  );

-- Başka bir Google hesabına geçişte eski hesabın takvim kimlikleri yeni hesapta anlamsızdır: seçim sıfırlanır.
-- save_google_calendar_connection'ın upsert'i google_sub'ı her zaman yazar; aynı hesapta değer değişmez, seçim kalır.
create or replace function app_private.reset_google_calendar_display_on_account_change()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.google_sub is distinct from old.google_sub then
    new.display_calendar_ids := null;
  end if;
  return new;
end;
$$;

revoke all on function app_private.reset_google_calendar_display_on_account_change() from public, anon, authenticated;

drop trigger if exists reset_google_calendar_display_on_account_change on app_private.google_calendar_connections;
create trigger reset_google_calendar_display_on_account_change
before update of google_sub on app_private.google_calendar_connections
for each row execute function app_private.reset_google_calendar_display_on_account_change();

-- Ekranların ihtiyacı tek okumada: bağlantı durumu ve gösterilecek takvimler. Şifreli metin, e-posta ve kapsamlar
-- dönmez.
create or replace function app_private.get_google_calendar_display_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  settings jsonb;
begin
  if current_user_id is null then
    raise exception 'get_google_calendar_display_settings requires an authenticated user' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'connected', true,
    'status', connection.status,
    'calendar_ids', to_jsonb(connection.display_calendar_ids)
  )
  into settings
  from app_private.google_calendar_connections connection
  where connection.user_id = current_user_id;

  return coalesce(settings, jsonb_build_object('connected', false, 'status', null, 'calendar_ids', null));
end;
$$;

-- Seçimi yazar. p_calendar_ids null → varsayılan (birincil takvim). Kimlikler kırpılır, tekrarlar atılır (ilk geçtiği
-- sıra korunur); boş kalan dizi "hiçbiri" demektir. Her kimlik 1-1024 karakter, boşluk ve kontrol karakteri içermez
-- (Google takvim kimliği; çoğu zaman bir e-posta adresi). Bağlantı satırı yoksa false döner.
create or replace function app_private.set_google_calendar_display_calendars(p_calendar_ids text[])
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  clean_ids text[];
  updated_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'set_google_calendar_display_calendars requires an authenticated user' using errcode = '42501';
  end if;

  if p_calendar_ids is not null then
    if cardinality(p_calendar_ids) > 10 then
      raise exception 'At most 10 calendars can be shown' using errcode = '22023';
    end if;

    if exists (
      select 1
      from unnest(p_calendar_ids) as raw_id
      where raw_id is null
        or char_length(btrim(raw_id)) not between 1 and 1024
        or btrim(raw_id) ~ '[[:space:][:cntrl:]]'
    ) then
      raise exception 'Invalid calendar id' using errcode = '22023';
    end if;

    select coalesce(array_agg(calendar_id order by first_position), '{}')
    into clean_ids
    from (
      select btrim(item.raw_id) as calendar_id, min(item.ord) as first_position
      from unnest(p_calendar_ids) with ordinality as item(raw_id, ord)
      group by btrim(item.raw_id)
    ) as deduplicated;
  end if;

  update app_private.google_calendar_connections
  set display_calendar_ids = clean_ids
  where user_id = current_user_id;

  get diagnostics updated_count = row_count;
  return updated_count > 0;
end;
$$;

revoke all on function app_private.get_google_calendar_display_settings() from public, anon;
revoke all on function app_private.set_google_calendar_display_calendars(text[]) from public, anon;

grant execute on function app_private.get_google_calendar_display_settings() to authenticated;
grant execute on function app_private.set_google_calendar_display_calendars(text[]) to authenticated;

create or replace function public.get_google_calendar_display_settings()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.get_google_calendar_display_settings();
$$;

create or replace function public.set_google_calendar_display_calendars(p_calendar_ids text[])
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.set_google_calendar_display_calendars(p_calendar_ids);
$$;

revoke all on function public.get_google_calendar_display_settings() from public, anon;
revoke all on function public.set_google_calendar_display_calendars(text[]) from public, anon;

grant execute on function public.get_google_calendar_display_settings() to authenticated;
grant execute on function public.set_google_calendar_display_calendars(text[]) to authenticated;
