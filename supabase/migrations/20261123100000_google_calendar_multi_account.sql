-- Birden çok Google hesabı (kullanıcı başına en çok 3).
--
-- Aynı tablo evrimleşir (app_private.google_calendar_connections): her satır bir Google hesabıdır. Kimlik `id` (uuid),
-- hesap anahtarı (user_id, google_sub). Kullanıcı başına tek varsayılan hesap (is_default; kısmi tekil index). Mevcut
-- satırlar yerinde kalır ve varsayılan olur; şifreli token'lara dokunulmaz (AAD gcal:v1:<user_id> hesaptan bağımsızdır).
-- display_calendar_ids hesap satırında kalır; Plan/Bugün seçimi TÜM hesaplarda toplam en çok 10 takvimdir
-- (null = o hesabın birincil takvimi = 1 sayılır, '{}' = 0).
--
-- Erişim deseni değişmez: tablo bütün Data API rollerine kapalı, RLS açık ve policy yok; erişim yalnız oturum sahibinin
-- kendi satırlarına dokunan app_private security definer gövdeleri + public security invoker sarmalayıcılarıyla olur.
--
-- Yeni RPC'ler hesap kimliği alır ve yeni adlar taşır (mevcut adlara parametre eklemek PostgREST'te overload
-- belirsizliği yaratırdı):
--   list_google_calendar_accounts()                                   okuma: hesaplar (şifreli metin YOK)
--   get_google_calendar_account_credentials(p_account_id = null)      okuma: şifreli token; null = varsayılan hesap
--   save_google_calendar_account(...)                                  upsert (user_id, google_sub) → {id, created, is_default}
--   replace_google_calendar_account_token(...)                         CAS
--   mark_google_calendar_account_needs_reauth(...)                     token'ı siler, needs_reauth
--   delete_google_calendar_account(p_account_id)                       siler; varsayılan silinirse en eski kalan devralır
--   set_google_calendar_default_account(p_account_id)
--   set_google_calendar_account_display_calendars(p_account_id, ids)   toplam 10 denetimiyle
--   set_google_calendar_display_selections(p_selections jsonb)          birden çok hesabın seçimi tek işlemde
--
-- Eski parametresiz RPC'ler (20261111160100, 20261117110000) yayın penceresinde eski kod çalışırken kırılmasın diye
-- korunur ve deterministik olarak VARSAYILAN hesaba (varsayılan işaretli satır yoksa en eski hesaba) bakar. Eski
-- save_google_calendar_connection eski tek hesap sözleşmesini sürdürür: farklı bir Google hesabı varsayılan hesabın
-- YERİNİ alır (eski callback ardından eski hesabın token'ını iptal eder; sonuç tutarlı kalır). Yeni kod eski RPC'leri
-- çağırmaz; eski kod tamamen kalkınca ayrı bir migration'la kaldırılabilirler.
--
-- Hata kodları: 42501 oturum yok, 22023 geçersiz parametre, 54000 sınır (detail: account_limit | display_calendar_limit).

-- Şema --------------------------------------------------------------------------------------------------------------

alter table app_private.google_calendar_connections
  add column if not exists id uuid not null default gen_random_uuid();

alter table app_private.google_calendar_connections
  add column if not exists is_default boolean not null default false;

-- Hesabın ilk bağlandığı an (yeniden bağlanmada değişmez; connected_at değişir). "En eski hesap" bununla belirlenir.
alter table app_private.google_calendar_connections
  add column if not exists created_at timestamptz not null default now();

-- Hesap değişiminde seçimi sıfırlayan tetikleyici anlamsızlaştı: yeni RPC'ler google_sub'ı hiç değiştirmez (her hesap
-- kendi satırıdır); eski save'in hesap değiştirdiği tek yol seçimi açıkça sıfırlar.
drop trigger if exists reset_google_calendar_display_on_account_change on app_private.google_calendar_connections;
drop function if exists app_private.reset_google_calendar_display_on_account_change();

-- Bu noktada kullanıcı başına en çok bir satır var (user_id birincil anahtar): hepsi varsayılan olur. İlk bağlanma
-- zamanı bilinmediği için en iyi tahmin connected_at.
update app_private.google_calendar_connections
set
  is_default = true,
  created_at = connected_at;

alter table app_private.google_calendar_connections
  drop constraint if exists google_calendar_connections_pkey;

alter table app_private.google_calendar_connections
  add constraint google_calendar_connections_pkey primary key (id);

-- Birincil anahtar kalkınca NOT NULL'ın sürdüğünden emin ol (sürüme göre PK'ya bağlı olabilir).
alter table app_private.google_calendar_connections
  alter column user_id set not null;

alter table app_private.google_calendar_connections
  drop constraint if exists google_calendar_connections_user_google_sub_key;

alter table app_private.google_calendar_connections
  add constraint google_calendar_connections_user_google_sub_key unique (user_id, google_sub);

create unique index if not exists google_calendar_connections_one_default_idx
  on app_private.google_calendar_connections (user_id)
  where is_default;

-- Yardımcılar (yalnız security definer gövdelerinden çağrılır; Data API rollerine kapalı) ---------------------------

-- Varsayılan hesap; varsayılan işaretli satır yoksa en eski hesap. Hesap yoksa null.
create or replace function app_private.google_calendar_default_account_id(p_user_id uuid)
returns uuid
language sql
stable
set search_path = pg_catalog, app_private
as $$
  select connection.id
  from app_private.google_calendar_connections connection
  where connection.user_id = p_user_id
  order by connection.is_default desc, connection.created_at, connection.id
  limit 1;
$$;

-- Plan/Bugün takvim seçimlerinin toplamı (null = birincil takvim = 1). p_exclude_id verilirse o hesap sayılmaz.
create or replace function app_private.google_calendar_display_total(p_user_id uuid, p_exclude_id uuid)
returns integer
language sql
stable
set search_path = pg_catalog, app_private
as $$
  select coalesce(
    sum(case when connection.display_calendar_ids is null then 1 else cardinality(connection.display_calendar_ids) end),
    0
  )::integer
  from app_private.google_calendar_connections connection
  where connection.user_id = p_user_id
    and (p_exclude_id is null or connection.id <> p_exclude_id);
$$;

-- Varsayılan işaretli hesap yoksa en eski hesabı varsayılan yapar (silmeden sonra devir).
create or replace function app_private.ensure_google_calendar_default_account(p_user_id uuid)
returns void
language plpgsql
set search_path = pg_catalog, app_private
as $$
begin
  if exists (
    select 1
    from app_private.google_calendar_connections connection
    where connection.user_id = p_user_id
      and connection.is_default
  ) then
    return;
  end if;

  update app_private.google_calendar_connections
  set is_default = true
  where id = (
    select connection.id
    from app_private.google_calendar_connections connection
    where connection.user_id = p_user_id
    order by connection.created_at, connection.id
    limit 1
  );
end;
$$;

-- Kapsamları kırpar, boşları atar, tekilleştirir. null ya da 255 karakterden uzun kapsam → 22023. (10 sınırı tablo
-- kısıtındadır.)
create or replace function app_private.clean_google_calendar_scopes(p_scopes text[])
returns text[]
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  clean_scopes text[];
begin
  if p_scopes is null then
    raise exception 'Google scopes are required' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct btrim(scope) order by btrim(scope)), '{}')
  into clean_scopes
  from unnest(p_scopes) as scope
  where nullif(btrim(scope), '') is not null;

  if exists (select 1 from unnest(clean_scopes) as scope where char_length(scope) > 255) then
    raise exception 'Google scope must be at most 255 characters' using errcode = '22023';
  end if;

  return clean_scopes;
end;
$$;

-- Plan/Bugün takvim kimliklerini doğrular ve temizler. null → null (birincil takvim). Kimlikler kırpılır, tekrarlar atılır
-- (ilk geçtiği sıra korunur); boş dizi "hiçbiri". Her kimlik 1-1024 karakter, boşluk ve kontrol karakteri içermez
-- (Google takvim kimliği; çoğu zaman bir e-posta adresi); en çok 10. Aykırısı 22023.
create or replace function app_private.clean_google_calendar_display_ids(p_calendar_ids text[])
returns text[]
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  clean_ids text[];
begin
  if p_calendar_ids is null then
    return null;
  end if;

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

  return clean_ids;
end;
$$;

revoke all on function app_private.google_calendar_default_account_id(uuid) from public, anon, authenticated;
revoke all on function app_private.google_calendar_display_total(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.ensure_google_calendar_default_account(uuid) from public, anon, authenticated;
revoke all on function app_private.clean_google_calendar_scopes(text[]) from public, anon, authenticated;
revoke all on function app_private.clean_google_calendar_display_ids(text[]) from public, anon, authenticated;

-- Yeni RPC'ler: okuma ----------------------------------------------------------------------------------------------

-- Hesaplar, eklenme sırasıyla (en eski önce; varsayılan değişince sıra değişmez). Şifreli metin ve key_id dönmez.
-- calendar_ids: null = birincil takvim, '{}' = hiçbiri.
create or replace function app_private.list_google_calendar_accounts()
returns table (
  id uuid,
  google_sub text,
  google_email text,
  status text,
  last_error text,
  is_default boolean,
  scopes text[],
  calendar_ids text[],
  connected_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'list_google_calendar_accounts requires an authenticated user' using errcode = '42501';
  end if;

  return query
  select
    connection.id,
    connection.google_sub,
    connection.google_email,
    connection.status,
    connection.last_error,
    connection.is_default,
    connection.scopes,
    connection.display_calendar_ids,
    connection.connected_at,
    connection.created_at
  from app_private.google_calendar_connections connection
  where connection.user_id = current_user_id
  order by connection.created_at, connection.id;
end;
$$;

-- Hesabın şifreli token'ı. p_account_id null → varsayılan hesap (hesapsız eski kayıtlar için). Verilen kimlik bu
-- kullanıcının değilse ya da yoksa null döner (varsayılana DÜŞMEZ). needs_reauth satırda ciphertext ve key_id null.
create or replace function app_private.get_google_calendar_account_credentials(p_account_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_id uuid;
  credentials jsonb;
begin
  if current_user_id is null then
    raise exception 'get_google_calendar_account_credentials requires an authenticated user' using errcode = '42501';
  end if;

  target_id := coalesce(p_account_id, app_private.google_calendar_default_account_id(current_user_id));

  select jsonb_build_object(
    'id', connection.id,
    'status', connection.status,
    'ciphertext', connection.refresh_token_ciphertext,
    'key_id', connection.key_id,
    'google_sub', connection.google_sub,
    'google_email', connection.google_email,
    'is_default', connection.is_default,
    'scopes', to_jsonb(connection.scopes)
  )
  into credentials
  from app_private.google_calendar_connections connection
  where connection.id = target_id
    and connection.user_id = current_user_id;

  return credentials;
end;
$$;

-- Yeni RPC'ler: yazma ----------------------------------------------------------------------------------------------

-- Hesabı kurar ya da yeniden kurar: upsert (user_id, google_sub). Aynı hesap → token, e-posta, kapsam yenilenir; seçim ve
-- varsayılanlık korunur. Yeni hesap → en çok 3 (doluysa 54000 / account_limit); ilk hesap varsayılan olur; Plan/Bugün'de
-- birincil takvimi gösterilir (toplam 10 doluysa hiçbir takvimi: '{}'). → { id, created, is_default }.
create or replace function app_private.save_google_calendar_account(
  p_google_sub text,
  p_google_email text,
  p_scopes text[],
  p_ciphertext text,
  p_key_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  clean_sub text := btrim(coalesce(p_google_sub, ''));
  clean_email text := btrim(coalesce(p_google_email, ''));
  clean_scopes text[];
  existing_id uuid;
  existing_default boolean;
  account_count integer;
  new_id uuid;
begin
  if current_user_id is null then
    raise exception 'save_google_calendar_account requires an authenticated user' using errcode = '42501';
  end if;

  if clean_sub = '' or clean_email = '' then
    raise exception 'Google account id and email are required' using errcode = '22023';
  end if;

  if nullif(p_ciphertext, '') is null or nullif(p_key_id, '') is null then
    raise exception 'Encrypted token and key id are required' using errcode = '22023';
  end if;

  clean_scopes := app_private.clean_google_calendar_scopes(p_scopes);

  -- Aynı kullanıcının hesap yazmaları sıraya girer (hesap sınırı, varsayılan ve toplam seçim tutarlı kalsın).
  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  select connection.id, connection.is_default
  into existing_id, existing_default
  from app_private.google_calendar_connections connection
  where connection.user_id = current_user_id
    and connection.google_sub = clean_sub;

  begin
    if existing_id is not null then
      update app_private.google_calendar_connections
      set
        google_email = clean_email,
        scopes = clean_scopes,
        refresh_token_ciphertext = p_ciphertext,
        key_id = p_key_id,
        status = 'active',
        last_error = null,
        connected_at = now()
      where id = existing_id;

      return jsonb_build_object('id', existing_id, 'created', false, 'is_default', existing_default);
    end if;

    select count(*)::integer
    into account_count
    from app_private.google_calendar_connections connection
    where connection.user_id = current_user_id;

    if account_count >= 3 then
      raise exception 'At most 3 Google accounts can be connected' using errcode = '54000', detail = 'account_limit';
    end if;

    insert into app_private.google_calendar_connections (
      user_id,
      google_sub,
      google_email,
      scopes,
      refresh_token_ciphertext,
      key_id,
      status,
      last_error,
      connected_at,
      created_at,
      is_default,
      display_calendar_ids
    )
    values (
      current_user_id,
      clean_sub,
      clean_email,
      clean_scopes,
      p_ciphertext,
      p_key_id,
      'active',
      null,
      now(),
      -- Aynı işlemde art arda eklenen hesaplar da sıralanabilsin diye işlem zamanı değil saat.
      clock_timestamp(),
      account_count = 0,
      case
        when app_private.google_calendar_display_total(current_user_id, null) + 1 > 10 then '{}'::text[]
        else null
      end
    )
    returning id into new_id;
  exception
    when check_violation or not_null_violation then
      raise exception 'Invalid Google Calendar connection: %', sqlerrm using errcode = '22023';
  end;

  return jsonb_build_object('id', new_id, 'created', true, 'is_default', account_count = 0);
end;
$$;

-- Compare-and-swap: şifreli token yalnız hesap hâlâ active ve p_expected_ciphertext ise değişir.
create or replace function app_private.replace_google_calendar_account_token(
  p_account_id uuid,
  p_ciphertext text,
  p_key_id text,
  p_expected_ciphertext text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  replaced_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'replace_google_calendar_account_token requires an authenticated user' using errcode = '42501';
  end if;

  if nullif(p_ciphertext, '') is null or nullif(p_key_id, '') is null then
    raise exception 'Encrypted token and key id are required' using errcode = '22023';
  end if;

  begin
    update app_private.google_calendar_connections
    set
      refresh_token_ciphertext = p_ciphertext,
      key_id = p_key_id
    where id = p_account_id
      and user_id = current_user_id
      and status = 'active'
      and refresh_token_ciphertext = p_expected_ciphertext;

    get diagnostics replaced_count = row_count;
  exception
    when check_violation then
      raise exception 'Invalid Google Calendar token: %', sqlerrm using errcode = '22023';
  end;

  return replaced_count > 0;
end;
$$;

-- Token'ı siler ve yeniden bağlanma ister; e-posta, kapsamlar ve seçim kalır. p_expected_ciphertext verilirse yalnız
-- şifreli metin hâlâ oysa. İşaretlendiyse true.
create or replace function app_private.mark_google_calendar_account_needs_reauth(
  p_account_id uuid,
  p_reason text,
  p_expected_ciphertext text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  marked_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'mark_google_calendar_account_needs_reauth requires an authenticated user' using errcode = '42501';
  end if;

  if p_reason is null or p_reason not in ('invalid_grant', 'scope_missing', 'decrypt_failed') then
    raise exception 'Unknown Google Calendar error reason' using errcode = '22023';
  end if;

  update app_private.google_calendar_connections
  set
    status = 'needs_reauth',
    refresh_token_ciphertext = null,
    key_id = null,
    last_error = p_reason
  where id = p_account_id
    and user_id = current_user_id
    and (p_expected_ciphertext is null or refresh_token_ciphertext = p_expected_ciphertext);

  get diagnostics marked_count = row_count;
  return marked_count > 0;
end;
$$;

-- Hesabı siler (seçimi de satırla gider). Varsayılan hesap silinirse kalan en eski hesap varsayılan olur.
create or replace function app_private.delete_google_calendar_account(p_account_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  deleted_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'delete_google_calendar_account requires an authenticated user' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  delete from app_private.google_calendar_connections
  where id = p_account_id
    and user_id = current_user_id;

  get diagnostics deleted_count = row_count;

  if deleted_count > 0 then
    perform app_private.ensure_google_calendar_default_account(current_user_id);
  end if;

  return deleted_count > 0;
end;
$$;

-- Varsayılan hesabı değiştirir (asistan hesap söylenmezse buraya yazar). Hesap bu kullanıcının değilse false.
create or replace function app_private.set_google_calendar_default_account(p_account_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'set_google_calendar_default_account requires an authenticated user' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  if not exists (
    select 1
    from app_private.google_calendar_connections connection
    where connection.id = p_account_id
      and connection.user_id = current_user_id
  ) then
    return false;
  end if;

  -- Kısmi tekil index satır satır denetlenir: önce eski varsayılan kalkar, sonra yenisi işaretlenir.
  update app_private.google_calendar_connections
  set is_default = false
  where user_id = current_user_id
    and is_default
    and id <> p_account_id;

  update app_private.google_calendar_connections
  set is_default = true
  where id = p_account_id
    and user_id = current_user_id
    and not is_default;

  return true;
end;
$$;

-- Hesabın Plan/Bugün seçimini yazar. p_calendar_ids null → birincil takvim. Kimlikler kırpılır, tekrarlar atılır (ilk
-- sıra korunur); boş dizi "hiçbiri". Her kimlik 1-1024 karakter, boşluk/kontrol karakteri yok; çağrı başına en çok 10
-- (22023). Bütün hesapların toplamı 10'u aşarsa 54000 / display_calendar_limit. Hesap bu kullanıcının değilse false.
create or replace function app_private.set_google_calendar_account_display_calendars(
  p_account_id uuid,
  p_calendar_ids text[]
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  clean_ids text[];
  selection_count integer;
begin
  if current_user_id is null then
    raise exception 'set_google_calendar_account_display_calendars requires an authenticated user' using errcode = '42501';
  end if;

  clean_ids := app_private.clean_google_calendar_display_ids(p_calendar_ids);
  selection_count := coalesce(cardinality(clean_ids), 1);

  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  if not exists (
    select 1
    from app_private.google_calendar_connections connection
    where connection.id = p_account_id
      and connection.user_id = current_user_id
  ) then
    return false;
  end if;

  if app_private.google_calendar_display_total(current_user_id, p_account_id) + selection_count > 10 then
    raise exception 'At most 10 calendars can be shown across Google accounts'
      using errcode = '54000', detail = 'display_calendar_limit';
  end if;

  update app_private.google_calendar_connections
  set display_calendar_ids = clean_ids
  where id = p_account_id
    and user_id = current_user_id;

  return true;
end;
$$;

-- Birden çok hesabın seçimini TEK işlemde yazar (Ayarlar'daki hesap başlıklı panelin "Kaydet"i): bir hesaptan
-- diğerine takvim taşımak, hesap hesap yazmada ara toplam 10'u aşacağı için reddedilebilirdi; burada yalnız SONUÇ
-- toplamı denetlenir. p_selections: [{ "account_id": uuid, "calendar_ids": string[] | null }, ...] (1-3 öğe, hesaplar
-- tekil; calendar_ids anahtarı zorunlu, null = birincil takvim). Listede olmayan hesapların seçimi değişmez ve toplama
-- girer. Biçim hatası 22023; hesaplardan biri bu kullanıcının değilse hiçbir şey yazılmaz ve false; toplam 10'u aşarsa
-- 54000 / display_calendar_limit.
create or replace function app_private.set_google_calendar_display_selections(p_selections jsonb)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  item jsonb;
  item_ids jsonb;
  target_id uuid;
  clean_ids text[];
  account_ids uuid[] := '{}';
  cleaned jsonb := '{}'::jsonb;
  listed_total integer := 0;
  unlisted_total integer;
begin
  if current_user_id is null then
    raise exception 'set_google_calendar_display_selections requires an authenticated user' using errcode = '42501';
  end if;

  if p_selections is null
    or jsonb_typeof(p_selections) <> 'array'
    or jsonb_array_length(p_selections) not between 1 and 3 then
    raise exception 'Invalid calendar selections' using errcode = '22023';
  end if;

  for item in select selection.value from jsonb_array_elements(p_selections) as selection(value) loop
    if jsonb_typeof(item) <> 'object'
      or jsonb_typeof(item -> 'account_id') is distinct from 'string'
      or not (item ? 'calendar_ids') then
      raise exception 'Invalid calendar selection' using errcode = '22023';
    end if;

    begin
      target_id := (item ->> 'account_id')::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Invalid Google account id' using errcode = '22023';
    end;

    if target_id = any(account_ids) then
      raise exception 'Duplicate Google account in calendar selections' using errcode = '22023';
    end if;

    item_ids := item -> 'calendar_ids';
    if jsonb_typeof(item_ids) = 'null' then
      clean_ids := null;
    elsif jsonb_typeof(item_ids) = 'array'
      and not exists (
        select 1 from jsonb_array_elements(item_ids) as element(value) where jsonb_typeof(element.value) <> 'string'
      ) then
      clean_ids := app_private.clean_google_calendar_display_ids(
        array(
          select element.value
          from jsonb_array_elements_text(item_ids) with ordinality as element(value, ord)
          order by element.ord
        )
      );
    else
      raise exception 'Invalid calendar id list' using errcode = '22023';
    end if;

    account_ids := account_ids || target_id;
    cleaned := cleaned || jsonb_build_object(target_id::text, to_jsonb(clean_ids));
    listed_total := listed_total + coalesce(cardinality(clean_ids), 1);
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  if (
    select count(*)
    from app_private.google_calendar_connections connection
    where connection.user_id = current_user_id
      and connection.id = any(account_ids)
  ) <> cardinality(account_ids) then
    return false;
  end if;

  select coalesce(
    sum(case when connection.display_calendar_ids is null then 1 else cardinality(connection.display_calendar_ids) end),
    0
  )::integer
  into unlisted_total
  from app_private.google_calendar_connections connection
  where connection.user_id = current_user_id
    and not (connection.id = any(account_ids));

  if unlisted_total + listed_total > 10 then
    raise exception 'At most 10 calendars can be shown across Google accounts'
      using errcode = '54000', detail = 'display_calendar_limit';
  end if;

  update app_private.google_calendar_connections connection
  set display_calendar_ids = case
    when jsonb_typeof(cleaned -> connection.id::text) = 'array' then array(
      select element.value
      from jsonb_array_elements_text(cleaned -> connection.id::text) with ordinality as element(value, ord)
      order by element.ord
    )
    else null
  end
  where connection.user_id = current_user_id
    and connection.id = any(account_ids);

  return true;
end;
$$;

-- Eski parametresiz RPC'ler: varsayılan hesaba bakar --------------------------------------------------------------
-- İmzalar ve dönüş biçimleri aynen korunur (create or replace yetkileri de korur). replace_google_calendar_token
-- değişmedi: CAS şifreli metne bağlı olduğu için zaten tek satırı (o token'ı taşıyan hesabı) hedefler.

create or replace function app_private.get_google_calendar_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_id uuid;
  connection_status jsonb;
begin
  if current_user_id is null then
    raise exception 'get_google_calendar_status requires an authenticated user' using errcode = '42501';
  end if;

  target_id := app_private.google_calendar_default_account_id(current_user_id);

  select jsonb_build_object(
    'connected', true,
    'status', connection.status,
    'email', connection.google_email,
    'scopes', to_jsonb(connection.scopes),
    'last_error', connection.last_error,
    'connected_at', connection.connected_at
  )
  into connection_status
  from app_private.google_calendar_connections connection
  where connection.id = target_id
    and connection.user_id = current_user_id;

  return coalesce(
    connection_status,
    jsonb_build_object(
      'connected', false,
      'status', null,
      'email', null,
      'scopes', null,
      'last_error', null,
      'connected_at', null
    )
  );
end;
$$;

create or replace function app_private.get_google_calendar_credentials()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_id uuid;
  credentials jsonb;
begin
  if current_user_id is null then
    raise exception 'get_google_calendar_credentials requires an authenticated user' using errcode = '42501';
  end if;

  target_id := app_private.google_calendar_default_account_id(current_user_id);

  select jsonb_build_object(
    'status', connection.status,
    'ciphertext', connection.refresh_token_ciphertext,
    'key_id', connection.key_id,
    'google_sub', connection.google_sub,
    'scopes', to_jsonb(connection.scopes)
  )
  into credentials
  from app_private.google_calendar_connections connection
  where connection.id = target_id
    and connection.user_id = current_user_id;

  return credentials;
end;
$$;

-- Eski tek hesap sözleşmesi (yalnız henüz yayından kalkmamış eski kod için; yeni kod save_google_calendar_account'u
-- kullanır):
-- - Aynı Google hesabının satırı varsa o güncellenir ve varsayılan yapılır (eski arayüz "bağlı hesabı" varsayılan
--   hesaptan okur).
-- - Hiç hesap yoksa varsayılan hesap olarak eklenir.
-- - Farklı bir Google hesabıysa varsayılan hesabın YERİNE geçer (aynı satır; seçim sıfırlanır). Eski callback kayıttan
--   sonra eski hesabın token'ını Google'da iptal ettiği için yeni bir satır açmak, iptal edilmiş token'lı bir hesap
--   bırakırdı. Hesap sayısı artmaz, 3 sınırı aşılmaz.
create or replace function app_private.save_google_calendar_connection(
  p_google_sub text,
  p_google_email text,
  p_scopes text[],
  p_ciphertext text,
  p_key_id text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  clean_sub text := btrim(coalesce(p_google_sub, ''));
  clean_email text := btrim(coalesce(p_google_email, ''));
  clean_scopes text[];
  same_account_id uuid;
  default_id uuid;
begin
  if current_user_id is null then
    raise exception 'save_google_calendar_connection requires an authenticated user' using errcode = '42501';
  end if;

  if clean_sub = '' or clean_email = '' then
    raise exception 'Google account id and email are required' using errcode = '22023';
  end if;

  if p_scopes is null then
    raise exception 'Google scopes are required' using errcode = '22023';
  end if;

  if nullif(p_ciphertext, '') is null or nullif(p_key_id, '') is null then
    raise exception 'Encrypted token and key id are required' using errcode = '22023';
  end if;

  clean_scopes := app_private.clean_google_calendar_scopes(p_scopes);

  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  select connection.id
  into same_account_id
  from app_private.google_calendar_connections connection
  where connection.user_id = current_user_id
    and connection.google_sub = clean_sub;

  default_id := app_private.google_calendar_default_account_id(current_user_id);

  begin
    if same_account_id is not null then
      update app_private.google_calendar_connections
      set
        google_email = clean_email,
        scopes = clean_scopes,
        refresh_token_ciphertext = p_ciphertext,
        key_id = p_key_id,
        status = 'active',
        last_error = null,
        connected_at = now()
      where id = same_account_id;

      update app_private.google_calendar_connections
      set is_default = false
      where user_id = current_user_id
        and is_default
        and id <> same_account_id;

      update app_private.google_calendar_connections
      set is_default = true
      where id = same_account_id
        and not is_default;
    elsif default_id is null then
      insert into app_private.google_calendar_connections (
        user_id,
        google_sub,
        google_email,
        scopes,
        refresh_token_ciphertext,
        key_id,
        status,
        last_error,
        connected_at,
        created_at,
        is_default
      )
      values (
        current_user_id,
        clean_sub,
        clean_email,
        clean_scopes,
        p_ciphertext,
        p_key_id,
        'active',
        null,
        now(),
        clock_timestamp(),
        true
      );
    else
      update app_private.google_calendar_connections
      set
        google_sub = clean_sub,
        google_email = clean_email,
        scopes = clean_scopes,
        refresh_token_ciphertext = p_ciphertext,
        key_id = p_key_id,
        status = 'active',
        last_error = null,
        connected_at = now(),
        created_at = clock_timestamp(),
        is_default = true,
        display_calendar_ids = case
          when app_private.google_calendar_display_total(current_user_id, default_id) + 1 > 10 then '{}'::text[]
          else null
        end
      where id = default_id;
    end if;
  exception
    when check_violation or not_null_violation then
      raise exception 'Invalid Google Calendar connection: %', sqlerrm using errcode = '22023';
  end;
end;
$$;

-- p_expected_ciphertext verilirse o şifreli metni taşıyan hesap (eski kod turun okuduğu token'la işaretler);
-- verilmezse varsayılan hesap.
create or replace function app_private.mark_google_calendar_needs_reauth(
  p_reason text,
  p_expected_ciphertext text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_id uuid;
begin
  if current_user_id is null then
    raise exception 'mark_google_calendar_needs_reauth requires an authenticated user' using errcode = '42501';
  end if;

  if p_reason is null or p_reason not in ('invalid_grant', 'scope_missing', 'decrypt_failed') then
    raise exception 'Unknown Google Calendar error reason' using errcode = '22023';
  end if;

  if p_expected_ciphertext is not null then
    update app_private.google_calendar_connections
    set
      status = 'needs_reauth',
      refresh_token_ciphertext = null,
      key_id = null,
      last_error = p_reason
    where user_id = current_user_id
      and refresh_token_ciphertext = p_expected_ciphertext;
    return;
  end if;

  target_id := app_private.google_calendar_default_account_id(current_user_id);

  update app_private.google_calendar_connections
  set
    status = 'needs_reauth',
    refresh_token_ciphertext = null,
    key_id = null,
    last_error = p_reason
  where id = target_id
    and user_id = current_user_id;
end;
$$;

-- Varsayılan hesabı siler; kalan en eski hesap varsayılan olur.
create or replace function app_private.delete_google_calendar_connection()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_id uuid;
begin
  if current_user_id is null then
    raise exception 'delete_google_calendar_connection requires an authenticated user' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  target_id := app_private.google_calendar_default_account_id(current_user_id);
  if target_id is null then
    return false;
  end if;

  return app_private.delete_google_calendar_account(target_id);
end;
$$;

create or replace function app_private.get_google_calendar_display_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_id uuid;
  settings jsonb;
begin
  if current_user_id is null then
    raise exception 'get_google_calendar_display_settings requires an authenticated user' using errcode = '42501';
  end if;

  target_id := app_private.google_calendar_default_account_id(current_user_id);

  select jsonb_build_object(
    'connected', true,
    'status', connection.status,
    'calendar_ids', to_jsonb(connection.display_calendar_ids)
  )
  into settings
  from app_private.google_calendar_connections connection
  where connection.id = target_id
    and connection.user_id = current_user_id;

  return coalesce(settings, jsonb_build_object('connected', false, 'status', null, 'calendar_ids', null));
end;
$$;

-- Varsayılan hesabın seçimini yazar (toplam 10 denetimiyle). Hesap yoksa false.
create or replace function app_private.set_google_calendar_display_calendars(p_calendar_ids text[])
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_id uuid;
begin
  if current_user_id is null then
    raise exception 'set_google_calendar_display_calendars requires an authenticated user' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('google_calendar_connections:' || current_user_id::text, 0));

  target_id := app_private.google_calendar_default_account_id(current_user_id);
  if target_id is null then
    -- Girdi yine doğrulanır (eski davranış: geçersiz kimlik bağlantı olmasa da 22023).
    perform app_private.clean_google_calendar_display_ids(p_calendar_ids);
    return false;
  end if;

  return app_private.set_google_calendar_account_display_calendars(target_id, p_calendar_ids);
end;
$$;

-- Yetkiler ve public sarmalayıcılar (yeni RPC'ler) -----------------------------------------------------------------

revoke all on function app_private.list_google_calendar_accounts() from public, anon;
revoke all on function app_private.get_google_calendar_account_credentials(uuid) from public, anon;
revoke all on function app_private.save_google_calendar_account(text, text, text[], text, text) from public, anon;
revoke all on function app_private.replace_google_calendar_account_token(uuid, text, text, text) from public, anon;
revoke all on function app_private.mark_google_calendar_account_needs_reauth(uuid, text, text) from public, anon;
revoke all on function app_private.delete_google_calendar_account(uuid) from public, anon;
revoke all on function app_private.set_google_calendar_default_account(uuid) from public, anon;
revoke all on function app_private.set_google_calendar_account_display_calendars(uuid, text[]) from public, anon;
revoke all on function app_private.set_google_calendar_display_selections(jsonb) from public, anon;

grant execute on function app_private.list_google_calendar_accounts() to authenticated;
grant execute on function app_private.get_google_calendar_account_credentials(uuid) to authenticated;
grant execute on function app_private.save_google_calendar_account(text, text, text[], text, text) to authenticated;
grant execute on function app_private.replace_google_calendar_account_token(uuid, text, text, text) to authenticated;
grant execute on function app_private.mark_google_calendar_account_needs_reauth(uuid, text, text) to authenticated;
grant execute on function app_private.delete_google_calendar_account(uuid) to authenticated;
grant execute on function app_private.set_google_calendar_default_account(uuid) to authenticated;
grant execute on function app_private.set_google_calendar_account_display_calendars(uuid, text[]) to authenticated;
grant execute on function app_private.set_google_calendar_display_selections(jsonb) to authenticated;

create or replace function public.list_google_calendar_accounts()
returns table (
  id uuid,
  google_sub text,
  google_email text,
  status text,
  last_error text,
  is_default boolean,
  scopes text[],
  calendar_ids text[],
  connected_at timestamptz,
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.list_google_calendar_accounts();
$$;

create or replace function public.get_google_calendar_account_credentials(p_account_id uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.get_google_calendar_account_credentials(p_account_id);
$$;

create or replace function public.save_google_calendar_account(
  p_google_sub text,
  p_google_email text,
  p_scopes text[],
  p_ciphertext text,
  p_key_id text
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.save_google_calendar_account(p_google_sub, p_google_email, p_scopes, p_ciphertext, p_key_id);
$$;

create or replace function public.replace_google_calendar_account_token(
  p_account_id uuid,
  p_ciphertext text,
  p_key_id text,
  p_expected_ciphertext text
)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.replace_google_calendar_account_token(p_account_id, p_ciphertext, p_key_id, p_expected_ciphertext);
$$;

create or replace function public.mark_google_calendar_account_needs_reauth(
  p_account_id uuid,
  p_reason text,
  p_expected_ciphertext text default null
)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.mark_google_calendar_account_needs_reauth(p_account_id, p_reason, p_expected_ciphertext);
$$;

create or replace function public.delete_google_calendar_account(p_account_id uuid)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_google_calendar_account(p_account_id);
$$;

create or replace function public.set_google_calendar_default_account(p_account_id uuid)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.set_google_calendar_default_account(p_account_id);
$$;

create or replace function public.set_google_calendar_account_display_calendars(
  p_account_id uuid,
  p_calendar_ids text[]
)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.set_google_calendar_account_display_calendars(p_account_id, p_calendar_ids);
$$;

create or replace function public.set_google_calendar_display_selections(p_selections jsonb)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.set_google_calendar_display_selections(p_selections);
$$;

revoke all on function public.list_google_calendar_accounts() from public, anon;
revoke all on function public.get_google_calendar_account_credentials(uuid) from public, anon;
revoke all on function public.save_google_calendar_account(text, text, text[], text, text) from public, anon;
revoke all on function public.replace_google_calendar_account_token(uuid, text, text, text) from public, anon;
revoke all on function public.mark_google_calendar_account_needs_reauth(uuid, text, text) from public, anon;
revoke all on function public.delete_google_calendar_account(uuid) from public, anon;
revoke all on function public.set_google_calendar_default_account(uuid) from public, anon;
revoke all on function public.set_google_calendar_account_display_calendars(uuid, text[]) from public, anon;
revoke all on function public.set_google_calendar_display_selections(jsonb) from public, anon;

grant execute on function public.list_google_calendar_accounts() to authenticated;
grant execute on function public.get_google_calendar_account_credentials(uuid) to authenticated;
grant execute on function public.save_google_calendar_account(text, text, text[], text, text) to authenticated;
grant execute on function public.replace_google_calendar_account_token(uuid, text, text, text) to authenticated;
grant execute on function public.mark_google_calendar_account_needs_reauth(uuid, text, text) to authenticated;
grant execute on function public.delete_google_calendar_account(uuid) to authenticated;
grant execute on function public.set_google_calendar_default_account(uuid) to authenticated;
grant execute on function public.set_google_calendar_account_display_calendars(uuid, text[]) to authenticated;
grant execute on function public.set_google_calendar_display_selections(jsonb) to authenticated;
