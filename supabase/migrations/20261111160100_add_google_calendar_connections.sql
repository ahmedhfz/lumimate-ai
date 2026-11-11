-- Kullanıcının Google Calendar bağlantısı.
--
-- Refresh token uygulama sunucusunda AES-256-GCM ile şifrelenir; veritabanı yalnız şifreli metni ve anahtar
-- kimliğini (key_id) görür. Uygulamada service-role istemcisi yoktur, bu yüzden tablo app_private şemasında
-- bütün Data API rollerine kapalıdır (20261019120000 deseni) ve erişim yalnız oturum sahibinin KENDİ satırına dokunan
-- security definer RPC'lerle olur. Kullanıcı kendi şifreli metnini get_google_calendar_credentials ile alabilir;
-- sunucu anahtarı olmadan işe yaramaz. get_google_calendar_status şifreli metni hiçbir zaman döndürmez.
--
-- Durumlar: active (şifreli token ve key_id dolu) | needs_reauth (token silinmiş, yeniden bağlanma gerekir;
-- e-posta ve kapsamlar gösterim için kalır). last_error yalnız sabit kodlardır, ham hata metni tutulmaz.
-- Hata kodları: 42501 oturum yok, 22023 geçersiz parametre.

create schema if not exists app_private;

create table if not exists app_private.google_calendar_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  google_sub text not null check (char_length(google_sub) between 1 and 255),
  google_email text not null check (char_length(google_email) between 1 and 320),
  scopes text[] not null check (cardinality(scopes) <= 10 and array_position(scopes, null) is null),
  refresh_token_ciphertext text check (
    refresh_token_ciphertext is null or char_length(refresh_token_ciphertext) between 1 and 4096
  ),
  key_id text check (key_id is null or char_length(key_id) between 1 and 32),
  status text not null check (status in ('active', 'needs_reauth')),
  last_error text check (last_error is null or last_error in ('invalid_grant', 'scope_missing', 'decrypt_failed')),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- active satırda token ve key_id dolu; needs_reauth satırda token tutulmaz. Token ile key_id birlikte var ya da yok.
  constraint google_calendar_connections_token_status_check check (
    (status = 'active') = (refresh_token_ciphertext is not null)
  ),
  constraint google_calendar_connections_token_key_check check (
    (refresh_token_ciphertext is null) = (key_id is null)
  )
);

drop trigger if exists set_google_calendar_connections_updated_at on app_private.google_calendar_connections;
create trigger set_google_calendar_connections_updated_at
before update on app_private.google_calendar_connections
for each row execute function public.set_updated_at();

alter table app_private.google_calendar_connections enable row level security;

revoke all on table app_private.google_calendar_connections from public, anon, authenticated;

create or replace function app_private.get_google_calendar_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  connection_status jsonb;
begin
  if current_user_id is null then
    raise exception 'get_google_calendar_status requires an authenticated user' using errcode = '42501';
  end if;

  -- connected: bağlantı satırı var mı. Takvim yalnız status = active iken kullanılabilir.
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
  where connection.user_id = current_user_id;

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

-- Satır yoksa null döner. needs_reauth satırda ciphertext ve key_id null'dır.
create or replace function app_private.get_google_calendar_credentials()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  credentials jsonb;
begin
  if current_user_id is null then
    raise exception 'get_google_calendar_credentials requires an authenticated user' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'status', connection.status,
    'ciphertext', connection.refresh_token_ciphertext,
    'key_id', connection.key_id,
    'google_sub', connection.google_sub,
    'scopes', to_jsonb(connection.scopes)
  )
  into credentials
  from app_private.google_calendar_connections connection
  where connection.user_id = current_user_id;

  return credentials;
end;
$$;

-- Bağlantıyı kurar ya da yeniden kurar (upsert). Kapsamlar kırpılır, boşlar atılır ve tekilleştirilir.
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

  select coalesce(array_agg(distinct btrim(scope) order by btrim(scope)), '{}')
  into clean_scopes
  from unnest(p_scopes) as scope
  where nullif(btrim(scope), '') is not null;

  if exists (select 1 from unnest(clean_scopes) as scope where char_length(scope) > 255) then
    raise exception 'Google scope must be at most 255 characters' using errcode = '22023';
  end if;

  begin
    insert into app_private.google_calendar_connections (
      user_id,
      google_sub,
      google_email,
      scopes,
      refresh_token_ciphertext,
      key_id,
      status,
      last_error,
      connected_at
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
      now()
    )
    on conflict (user_id) do update
    set
      google_sub = excluded.google_sub,
      google_email = excluded.google_email,
      scopes = excluded.scopes,
      refresh_token_ciphertext = excluded.refresh_token_ciphertext,
      key_id = excluded.key_id,
      status = 'active',
      last_error = null,
      connected_at = now();
  exception
    when check_violation or not_null_violation then
      raise exception 'Invalid Google Calendar connection: %', sqlerrm using errcode = '22023';
  end;
end;
$$;

-- Compare-and-swap: şifreli token yalnız hâlâ p_expected_ciphertext ise değişir (Google token rotasyonu ya da
-- anahtar rotasyonu). Arada bağlantı yenilendiyse, silindiyse ya da needs_reauth olduysa false döner.
create or replace function app_private.replace_google_calendar_token(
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
    raise exception 'replace_google_calendar_token requires an authenticated user' using errcode = '42501';
  end if;

  if nullif(p_ciphertext, '') is null or nullif(p_key_id, '') is null then
    raise exception 'Encrypted token and key id are required' using errcode = '22023';
  end if;

  begin
    update app_private.google_calendar_connections
    set
      refresh_token_ciphertext = p_ciphertext,
      key_id = p_key_id
    where user_id = current_user_id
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

-- Token'ı siler ve yeniden bağlanma ister; e-posta ve kapsamlar gösterim için kalır. Satır yoksa bir şey yapmaz.
-- p_expected_ciphertext verilirse yalnız mevcut şifreli metin hâlâ oysa işaretler: eski token'la başarısız olan bir
-- istek, kullanıcının arada yeniden bağlanmasıyla gelen yeni token'ı silemez.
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
begin
  if current_user_id is null then
    raise exception 'mark_google_calendar_needs_reauth requires an authenticated user' using errcode = '42501';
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
  where user_id = current_user_id
    and (p_expected_ciphertext is null or refresh_token_ciphertext = p_expected_ciphertext);
end;
$$;

create or replace function app_private.delete_google_calendar_connection()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'delete_google_calendar_connection requires an authenticated user' using errcode = '42501';
  end if;

  delete from app_private.google_calendar_connections
  where user_id = current_user_id;

  return found;
end;
$$;

revoke all on function app_private.get_google_calendar_status() from public, anon;
revoke all on function app_private.get_google_calendar_credentials() from public, anon;
revoke all on function app_private.save_google_calendar_connection(text, text, text[], text, text) from public, anon;
revoke all on function app_private.replace_google_calendar_token(text, text, text) from public, anon;
revoke all on function app_private.mark_google_calendar_needs_reauth(text, text) from public, anon;
revoke all on function app_private.delete_google_calendar_connection() from public, anon;

grant execute on function app_private.get_google_calendar_status() to authenticated;
grant execute on function app_private.get_google_calendar_credentials() to authenticated;
grant execute on function app_private.save_google_calendar_connection(text, text, text[], text, text) to authenticated;
grant execute on function app_private.replace_google_calendar_token(text, text, text) to authenticated;
grant execute on function app_private.mark_google_calendar_needs_reauth(text, text) to authenticated;
grant execute on function app_private.delete_google_calendar_connection() to authenticated;

create or replace function public.get_google_calendar_status()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.get_google_calendar_status();
$$;

create or replace function public.get_google_calendar_credentials()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.get_google_calendar_credentials();
$$;

create or replace function public.save_google_calendar_connection(
  p_google_sub text,
  p_google_email text,
  p_scopes text[],
  p_ciphertext text,
  p_key_id text
)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.save_google_calendar_connection(
    p_google_sub,
    p_google_email,
    p_scopes,
    p_ciphertext,
    p_key_id
  );
$$;

create or replace function public.replace_google_calendar_token(
  p_ciphertext text,
  p_key_id text,
  p_expected_ciphertext text
)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.replace_google_calendar_token(p_ciphertext, p_key_id, p_expected_ciphertext);
$$;

create or replace function public.mark_google_calendar_needs_reauth(
  p_reason text,
  p_expected_ciphertext text default null
)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.mark_google_calendar_needs_reauth(p_reason, p_expected_ciphertext);
$$;

create or replace function public.delete_google_calendar_connection()
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_google_calendar_connection();
$$;

revoke all on function public.get_google_calendar_status() from public, anon;
revoke all on function public.get_google_calendar_credentials() from public, anon;
revoke all on function public.save_google_calendar_connection(text, text, text[], text, text) from public, anon;
revoke all on function public.replace_google_calendar_token(text, text, text) from public, anon;
revoke all on function public.mark_google_calendar_needs_reauth(text, text) from public, anon;
revoke all on function public.delete_google_calendar_connection() from public, anon;

grant execute on function public.get_google_calendar_status() to authenticated;
grant execute on function public.get_google_calendar_credentials() to authenticated;
grant execute on function public.save_google_calendar_connection(text, text, text[], text, text) to authenticated;
grant execute on function public.replace_google_calendar_token(text, text, text) to authenticated;
grant execute on function public.mark_google_calendar_needs_reauth(text, text) to authenticated;
grant execute on function public.delete_google_calendar_connection() to authenticated;
