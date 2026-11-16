-- Kişisel API anahtarı ve dar "yakalama" uçları (Android ana ekranındaki HTTP Shortcuts / Tasker düğmeleri).
--
-- Akış: kullanıcı Ayarlar'da kendi oturumuyla anahtar üretir (create_personal_api_key). Anahtar veritabanında üretilir
-- ("lm_" + 32 rastgele baytın base64url'i, 256 bit) ve yalnız bu çağrının cevabında bir kez döner; tabloda yalnız
-- SHA-256 özeti, tanımaya yarayan kısa ön ek (ilk 11 karakter), ad ve zamanlar durur. Uygulamada service-role yoktur:
-- /api/v1/* route'ları oturumsuz anon istemciyle yalnız iki dar fonksiyonu çağırır (personal_api_create_task,
-- personal_api_add_water). İkisi anahtarın kendisini alır, özeti veritabanında hesaplar (saklanan özet tek başına
-- kimlik yerine geçmez), kullanıcıyı çözer, hız sınırını ve son kullanım zamanını işler ve yalnız o kullanıcı adına tek
-- bir işi mevcut yazma çekirdekleriyle yapar. Gövdeler API'ye açık olmayan app_api şemasındadır (app_push deseni);
-- public'te yalnız security invoker wrapper durur.
--
-- Hata kodları (route bunları HTTP'ye çevirir; mesajlar bilgi sızdırmaz):
-- - 42501: anahtar yok, biçimi bozuk, tanınmıyor ya da iptal edilmiş (hepsi aynı mesaj).
-- - 54000: hız sınırı (detail 'minute' | 'day'); anahtar yönetiminde etkin anahtar ya da günlük üretim tavanı
--   (detail 'active_limit' | 'daily_limit').
-- - 22023: geçersiz değer; P0002: anahtar bulunamadı (iptal); 23505: istek kimliği başka kayıtta.
--
-- Hız sınırı (kullanıcı başına, bütün anahtarlar birlikte): dakikada 10, İstanbul gününde 200 başarılı istek. Sayaç
-- sabit pencerelidir ve kullanıcı başına iki satırdır; reddedilen istek sayılmaz (işlem geri alınır). Kaba kuvvete
-- karşı asıl koruma anahtarın 256 bitlik rastgeleliğidir: geçersiz anahtarlı istek kullanıcıya bağlanamadığı için
-- sayılmaz, yalnız biçim denetimi ve tek indeks okuması yapar.
--
-- İsteğe bağlı istek kimliği (Idempotency-Key): aynı anahtar + aynı tür + aynı kimlikle gelen istek yeni kayıt açmaz,
-- ilk kaydı döner (replayed). Satır kimliği anahtar özeti, tür ve istek kimliğinden türetilir; böylece çevrimdışı
-- kuyruğun create_task_with_id / add_water_log_with_id deseni olduğu gibi kullanılır.
--
-- Yeniden kullanım: create_task_with_id ve add_water_log_with_id'nin gövdeleri, kullanıcıyı parametre olarak alan iç
-- çekirdeklere taşındı (davranış aynı; auth.uid() kontrolü sarmalayıcıda kalır). Çekirdekler hiçbir API rolüne açık
-- değildir; yalnız sahibin (postgres) security definer fonksiyonlarından çağrılır.

create schema if not exists app_private;

-- Yazma çekirdekleri -------------------------------------------------------------------------------------------------

-- create_task_with_id'nin gövdesi (20261111150000); kullanıcı parametredir. API rollerine kapalıdır.
create or replace function app_private.create_task_with_id_for_user(
  p_user_id uuid,
  p_task_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_due_date date,
  p_start_time time,
  p_end_time time
)
returns uuid
language plpgsql
set search_path = pg_catalog, public, app_private
as $$
declare
  existing_owner uuid;
  task_label_id uuid;
  raw_category text := coalesce(nullif(trim(p_category), ''), 'İş');
  clean_category text;
  clean_color text := coalesce(nullif(trim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(trim(p_priority), ''), 'medium');
begin
  if p_user_id is null then
    raise exception 'create_task_with_id requires an authenticated user' using errcode = '42501';
  end if;

  if p_task_id is null then
    raise exception 'Task id is required' using errcode = '22023';
  end if;

  -- Aynı kullanıcının aynı kimlikli eşzamanlı istekleri (ör. sayfa yenilenip kuyruk yeniden gönderdi) sıraya girer.
  perform app_private.lock_user_progress(p_user_id);

  select task.user_id
  into existing_owner
  from public.tasks task
  where task.id = p_task_id;

  if found then
    if existing_owner = p_user_id then
      -- Yeniden deneme: görev zaten yazıldı (sonradan düzenlenmiş ya da silinmiş olabilir); hiçbir şey değişmez.
      return p_task_id;
    end if;

    raise exception 'Task id is already in use' using errcode = '23505';
  end if;

  if nullif(trim(p_title), '') is null then
    raise exception 'Task title is required' using errcode = '22023';
  end if;

  clean_category := case when raw_category = 'Is' then 'İş' else raw_category end;

  insert into public.task_labels (user_id, name, color)
  values (p_user_id, clean_category, clean_color)
  on conflict (user_id, lower(name)) do update
  set color = coalesce(excluded.color, public.task_labels.color)
  returning id into task_label_id;

  insert into public.tasks (
    id,
    user_id,
    title,
    description,
    status,
    priority,
    due_date,
    start_time,
    end_time,
    completed_at,
    xp_reward,
    source
  )
  values (
    p_task_id,
    p_user_id,
    trim(p_title),
    nullif(trim(coalesce(p_description, '')), ''),
    'todo',
    clean_priority,
    p_due_date,
    case when p_due_date is not null and p_start_time is not null then (p_due_date + p_start_time) at time zone 'Europe/Istanbul' end,
    case when p_due_date is not null and p_end_time is not null then (p_due_date + p_end_time) at time zone 'Europe/Istanbul' end,
    null,
    case clean_priority when 'urgent' then 30 when 'high' then 20 else 10 end,
    'manual'
  )
  on conflict (id) do nothing;

  if not found then
    -- Kilit dışından (başka kullanıcı) aynı anda yazılmış kimlik.
    raise exception 'Task id is already in use' using errcode = '23505';
  end if;

  insert into public.task_label_links (user_id, task_id, label_id)
  values (p_user_id, p_task_id, task_label_id);

  return p_task_id;
end;
$$;

-- add_water_log_with_id'nin gövdesi (20261111150000); kullanıcı parametredir. API rollerine kapalıdır.
create or replace function app_private.add_water_log_with_id_for_user(
  p_user_id uuid,
  p_log_id uuid,
  p_logged_on date,
  p_amount_ml integer
)
returns public.water_logs
language plpgsql
set search_path = pg_catalog, public, app_private
as $$
declare
  saved_log public.water_logs;
begin
  if p_user_id is null then
    raise exception 'Nutrition RPC requires an authenticated user' using errcode = '42501';
  end if;

  if p_log_id is null then
    raise exception 'Water log id is required' using errcode = '22023';
  end if;

  select *
  into saved_log
  from public.water_logs water
  where water.id = p_log_id;

  if found then
    if saved_log.user_id = p_user_id then
      -- Yeniden deneme: kayıt zaten yazıldı; aynı satır döner.
      return saved_log;
    end if;

    raise exception 'Water log id is already in use' using errcode = '23505';
  end if;

  perform app_private.nutrition_check_day(p_logged_on);

  if p_amount_ml is null or p_amount_ml not between 1 and 5000 then
    raise exception 'Water amount must be between 1 and 5000 ml' using errcode = '22023';
  end if;

  insert into public.water_logs (id, user_id, logged_on, amount_ml)
  values (p_log_id, p_user_id, p_logged_on, p_amount_ml)
  on conflict (id) do nothing
  returning * into saved_log;

  if not found then
    -- Aynı kimlik bu arada yazıldı: kendi satırıysa yeniden deneme sayılır.
    select *
    into saved_log
    from public.water_logs water
    where water.id = p_log_id;

    if found and saved_log.user_id = p_user_id then
      return saved_log;
    end if;

    raise exception 'Water log id is already in use' using errcode = '23505';
  end if;

  return saved_log;
end;
$$;

revoke all on function app_private.create_task_with_id_for_user(uuid, uuid, text, text, text, text, text, date, time, time)
  from public, anon, authenticated, service_role;
revoke all on function app_private.add_water_log_with_id_for_user(uuid, uuid, date, integer)
  from public, anon, authenticated, service_role;

-- Mevcut idempotent RPC'ler çekirdeği çağırır; imza, yetkiler ve davranış değişmez.
create or replace function app_private.create_task_with_id(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_due_date date,
  p_start_time time,
  p_end_time time
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
begin
  return app_private.create_task_with_id_for_user(
    auth.uid(),
    p_task_id,
    p_title,
    p_description,
    p_category,
    p_color,
    p_priority,
    p_due_date,
    p_start_time,
    p_end_time
  );
end;
$$;

create or replace function app_private.add_water_log_with_id(p_log_id uuid, p_logged_on date, p_amount_ml integer)
returns public.water_logs
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
begin
  return app_private.add_water_log_with_id_for_user(
    app_private.nutrition_require_user(),
    p_log_id,
    p_logged_on,
    p_amount_ml
  );
end;
$$;

-- Tablolar -----------------------------------------------------------------------------------------------------------

-- Kişisel anahtarlar. Bütün API rollerine kapalı; yalnız aşağıdaki security definer fonksiyonlar dokunur.
create table if not exists app_private.personal_api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)),
  key_prefix text not null check (key_prefix ~ '^lm_[A-Za-z0-9_-]{8}$'),
  key_hash bytea not null unique check (octet_length(key_hash) = 32),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists personal_api_keys_user_idx
  on app_private.personal_api_keys (user_id, created_at desc);

alter table app_private.personal_api_keys enable row level security;
revoke all on table app_private.personal_api_keys from public, anon, authenticated, service_role;

-- Hız sınırı sayaçları: kullanıcı başına pencere türü başına bir satır (sabit pencere).
create table if not exists app_private.personal_api_rate_limits (
  user_id uuid not null references public.profiles(id) on delete cascade,
  window_kind text not null check (window_kind in ('minute', 'day')),
  window_start timestamptz not null,
  hits integer not null check (hits >= 0),
  primary key (user_id, window_kind)
);

alter table app_private.personal_api_rate_limits enable row level security;
revoke all on table app_private.personal_api_rate_limits from public, anon, authenticated, service_role;

-- Yardımcılar (API rollerine kapalı) --------------------------------------------------------------------------------

create or replace function app_private.personal_api_key_digest(p_key text)
returns bytea
language sql
stable
set search_path = pg_catalog
as $$
  select sha256(convert_to(p_key, 'UTF8'));
$$;

-- "lm_" + 32 rastgele bayt (pgcrypto, CSPRNG) base64url, dolgusuz: toplam 46 karakter.
create or replace function app_private.new_personal_api_key()
returns text
language sql
volatile
set search_path = pg_catalog
as $$
  select 'lm_' || rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
$$;

-- İstek kimliğinden satır kimliği: sha256(anahtar özeti || tür || kimlik)'in ilk 16 baytı. Anahtar özeti gizli
-- olduğu için kimlik dışarıdan tahmin edilemez; aynı anahtar + tür + istek kimliği hep aynı satırı gösterir.
create or replace function app_private.personal_api_request_id(p_key_hash bytea, p_kind text, p_idempotency_key text)
returns uuid
language sql
stable
set search_path = pg_catalog
as $$
  select case
    when p_idempotency_key is null then null
    else encode(substring(sha256(p_key_hash || convert_to(p_kind || ':' || p_idempotency_key, 'UTF8')) from 1 for 16), 'hex')::uuid
  end;
$$;

-- Anahtarı doğrular, kullanıcıyı çözer, hız sınırını işler ve son kullanımı yazar. Biçimi bozuk, tanınmayan ve iptal
-- edilmiş anahtar aynı hatayı alır (42501). Sınır aşılırsa 54000 (detail 'minute' | 'day'); hata işlemi geri aldığı
-- için reddedilen istek sayılmaz.
create or replace function app_private.personal_api_authenticate(p_key text)
returns app_private.personal_api_keys
language plpgsql
set search_path = pg_catalog, app_private
as $$
declare
  key_row app_private.personal_api_keys;
  minute_start timestamptz := date_trunc('minute', now());
  day_start timestamptz := date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul';
  minute_hits integer;
  day_hits integer;
begin
  if p_key is null or p_key !~ '^lm_[A-Za-z0-9_-]{43}$' then
    raise exception 'Personal API key is not valid' using errcode = '42501';
  end if;

  select *
  into key_row
  from app_private.personal_api_keys api_key
  where api_key.key_hash = app_private.personal_api_key_digest(p_key)
    and api_key.revoked_at is null;

  if not found then
    raise exception 'Personal API key is not valid' using errcode = '42501';
  end if;

  insert into app_private.personal_api_rate_limits as rate (user_id, window_kind, window_start, hits)
  values (key_row.user_id, 'minute', minute_start, 1)
  on conflict (user_id, window_kind) do update
  set
    hits = case when rate.window_start >= excluded.window_start then rate.hits + 1 else 1 end,
    window_start = greatest(rate.window_start, excluded.window_start)
  returning rate.hits into minute_hits;

  if minute_hits > 10 then
    raise exception 'Personal API rate limit exceeded' using errcode = '54000', detail = 'minute';
  end if;

  insert into app_private.personal_api_rate_limits as rate (user_id, window_kind, window_start, hits)
  values (key_row.user_id, 'day', day_start, 1)
  on conflict (user_id, window_kind) do update
  set
    hits = case when rate.window_start >= excluded.window_start then rate.hits + 1 else 1 end,
    window_start = greatest(rate.window_start, excluded.window_start)
  returning rate.hits into day_hits;

  if day_hits > 200 then
    raise exception 'Personal API rate limit exceeded' using errcode = '54000', detail = 'day';
  end if;

  update app_private.personal_api_keys api_key
  set last_used_at = now()
  where api_key.id = key_row.id;

  return key_row;
end;
$$;

revoke all on function app_private.personal_api_key_digest(text) from public, anon, authenticated, service_role;
revoke all on function app_private.new_personal_api_key() from public, anon, authenticated, service_role;
revoke all on function app_private.personal_api_request_id(bytea, text, text) from public, anon, authenticated, service_role;
revoke all on function app_private.personal_api_authenticate(text) from public, anon, authenticated, service_role;

-- Anahtar yönetimi (oturumlu kullanıcı; app_private security definer gövde + public security invoker wrapper) --------

-- Yeni anahtar üretir ve anahtarın kendisini bu cevapta bir kez döner. Ad kırpılır, iç boşluklar teke iner (1-40
-- karakter, kontrol karakteri yok). En çok 5 etkin anahtar ve 24 saatte en çok 10 üretim (iptal edilenler dahil).
-- 30 günden eski iptal edilmiş anahtarlar bu sırada silinir.
create or replace function app_private.create_personal_api_key(p_name text)
returns table (
  id uuid,
  name text,
  key text,
  key_prefix text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  clean_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
  new_key text;
  saved app_private.personal_api_keys;
begin
  if current_user_id is null then
    raise exception 'create_personal_api_key requires an authenticated user' using errcode = '42501';
  end if;

  if char_length(clean_name) not between 1 and 40 or clean_name ~ '[[:cntrl:]]' then
    raise exception 'Personal API key name must be 1-40 characters' using errcode = '22023';
  end if;

  -- Aynı kullanıcının eşzamanlı üretimleri tavanı birlikte aşmasın.
  perform pg_advisory_xact_lock(hashtextextended('personal_api_keys:' || current_user_id::text, 0));

  delete from app_private.personal_api_keys api_key
  where api_key.user_id = current_user_id
    and api_key.revoked_at < now() - interval '30 days';

  if (
    select count(*)
    from app_private.personal_api_keys api_key
    where api_key.user_id = current_user_id
      and api_key.revoked_at is null
  ) >= 5 then
    raise exception 'Too many active personal API keys' using errcode = '54000', detail = 'active_limit';
  end if;

  if (
    select count(*)
    from app_private.personal_api_keys api_key
    where api_key.user_id = current_user_id
      and api_key.created_at > now() - interval '1 day'
  ) >= 10 then
    raise exception 'Too many personal API keys created today' using errcode = '54000', detail = 'daily_limit';
  end if;

  new_key := app_private.new_personal_api_key();

  insert into app_private.personal_api_keys (user_id, name, key_prefix, key_hash)
  values (current_user_id, clean_name, left(new_key, 11), app_private.personal_api_key_digest(new_key))
  returning * into saved;

  return query
  select saved.id, saved.name, new_key, saved.key_prefix, saved.created_at;
end;
$$;

-- Kullanıcının anahtarları: etkinler ve son 30 günde iptal edilenler (etkinler önce, yeniden eskiye). Anahtar ve özet
-- dönmez.
create or replace function app_private.list_personal_api_keys()
returns table (
  id uuid,
  name text,
  key_prefix text,
  created_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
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
    raise exception 'list_personal_api_keys requires an authenticated user' using errcode = '42501';
  end if;

  return query
  select
    api_key.id,
    api_key.name,
    api_key.key_prefix,
    api_key.created_at,
    api_key.last_used_at,
    api_key.revoked_at
  from app_private.personal_api_keys api_key
  where api_key.user_id = current_user_id
    and (api_key.revoked_at is null or api_key.revoked_at > now() - interval '30 days')
  order by (api_key.revoked_at is null) desc, api_key.created_at desc, api_key.id;
end;
$$;

-- Anahtarı iptal eder (geri alınamaz). İptal edildiyse true, zaten iptal edilmişse false; anahtar bu kullanıcının
-- değilse ya da yoksa P0002 (başkasının anahtarının varlığı sızmaz).
create or replace function app_private.revoke_personal_api_key(p_key_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'revoke_personal_api_key requires an authenticated user' using errcode = '42501';
  end if;

  update app_private.personal_api_keys api_key
  set revoked_at = now()
  where api_key.id = p_key_id
    and api_key.user_id = current_user_id
    and api_key.revoked_at is null;

  if found then
    return true;
  end if;

  if exists (
    select 1
    from app_private.personal_api_keys api_key
    where api_key.id = p_key_id
      and api_key.user_id = current_user_id
  ) then
    return false;
  end if;

  raise exception 'Personal API key not found' using errcode = 'P0002';
end;
$$;

revoke all on function app_private.create_personal_api_key(text) from public, anon;
revoke all on function app_private.list_personal_api_keys() from public, anon;
revoke all on function app_private.revoke_personal_api_key(uuid) from public, anon;

grant execute on function app_private.create_personal_api_key(text) to authenticated;
grant execute on function app_private.list_personal_api_keys() to authenticated;
grant execute on function app_private.revoke_personal_api_key(uuid) to authenticated;

create or replace function public.create_personal_api_key(p_name text)
returns table (
  id uuid,
  name text,
  key text,
  key_prefix text,
  created_at timestamptz
)
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.create_personal_api_key(p_name);
$$;

create or replace function public.list_personal_api_keys()
returns table (
  id uuid,
  name text,
  key_prefix text,
  created_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.list_personal_api_keys();
$$;

create or replace function public.revoke_personal_api_key(p_key_id uuid)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.revoke_personal_api_key(p_key_id);
$$;

revoke all on function public.create_personal_api_key(text) from public, anon;
revoke all on function public.list_personal_api_keys() from public, anon;
revoke all on function public.revoke_personal_api_key(uuid) from public, anon;

grant execute on function public.create_personal_api_key(text) to authenticated;
grant execute on function public.list_personal_api_keys() to authenticated;
grant execute on function public.revoke_personal_api_key(uuid) to authenticated;

-- Yakalama uçları (anon + anahtar) -----------------------------------------------------------------------------------
-- /api/v1/* route'ları oturumsuzdur (service-role kullanılmaz); bu yüzden iki fonksiyon anon'a açıktır ve her çağrıda
-- anahtarı doğrular. Gövdeler API'ye açık olmayan app_api şemasındadır (app_private'a anon erişimi açılmaz).

create schema if not exists app_api;
revoke all on schema app_api from public;
grant usage on schema app_api to anon;

-- Görev ekler (başlık, gün ve saatleri route ayrıştırır). Kategori uygulamanın varsayılanı "İş"tir; etiketin mevcut
-- rengi korunur (yoksa mavi), öncelik orta. Başlık boşluklar teke indirilip kırpılır (1-200 karakter); gün İstanbul
-- bugününün 1 yıl öncesi ile 10 yıl sonrası arasında; bitiş saati başlangıçsız olamaz ve başlangıçtan sonra olmalı.
-- replayed: istek kimliği daha önce kullanıldı, mevcut görev döndü (yeni görev açılmadı).
create or replace function app_api.create_task(
  p_key text,
  p_title text,
  p_due_date date,
  p_start_time time default null,
  p_end_time time default null,
  p_idempotency_key text default null
)
returns table (
  task_id uuid,
  task_title text,
  task_date date,
  task_start text,
  task_end text,
  replayed boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private, app_api
as $$
declare
  caller app_private.personal_api_keys;
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  clean_title text := btrim(regexp_replace(coalesce(p_title, ''), '[[:space:]]+', ' ', 'g'));
  label_color text;
  target_id uuid;
  existed boolean;
begin
  caller := app_private.personal_api_authenticate(p_key);

  if char_length(clean_title) not between 1 and 200 then
    raise exception 'Task title must be 1-200 characters' using errcode = '22023';
  end if;

  if p_due_date is null or p_due_date < local_today - 366 or p_due_date > local_today + 3660 then
    raise exception 'Task date is out of range' using errcode = '22023';
  end if;

  if p_end_time is not null and (p_start_time is null or p_end_time <= p_start_time) then
    raise exception 'Task end time must follow the start time' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then
    raise exception 'Idempotency key is not valid' using errcode = '22023';
  end if;

  select label.color
  into label_color
  from public.task_labels label
  where label.user_id = caller.user_id
    and lower(label.name) = lower('İş')
  limit 1;

  target_id := coalesce(app_private.personal_api_request_id(caller.key_hash, 'task', p_idempotency_key), gen_random_uuid());

  select exists (
    select 1 from public.tasks task where task.id = target_id and task.user_id = caller.user_id
  )
  into existed;

  perform app_private.create_task_with_id_for_user(
    caller.user_id,
    target_id,
    clean_title,
    null,
    'İş',
    coalesce(label_color, 'blue'),
    'medium',
    p_due_date,
    p_start_time,
    p_end_time
  );

  return query
  select
    task.id,
    task.title,
    task.due_date,
    to_char(task.start_time at time zone 'Europe/Istanbul', 'HH24:MI'),
    to_char(task.end_time at time zone 'Europe/Istanbul', 'HH24:MI'),
    existed
  from public.tasks task
  where task.id = target_id
    and task.user_id = caller.user_id;
end;
$$;

-- Bugüne (İstanbul) su ekler: 1-2000 ml. Cevapta günün toplamı ve (beslenme profili varsa) su hedefi döner.
create or replace function app_api.add_water(
  p_key text,
  p_amount_ml integer,
  p_idempotency_key text default null
)
returns table (
  water_log_id uuid,
  added_ml integer,
  water_date date,
  day_total_ml integer,
  target_ml integer,
  replayed boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private, app_api
as $$
declare
  caller app_private.personal_api_keys;
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  target_id uuid;
  existed boolean;
  saved public.water_logs;
begin
  caller := app_private.personal_api_authenticate(p_key);

  if p_amount_ml is null or p_amount_ml not between 1 and 2000 then
    raise exception 'Water amount must be between 1 and 2000 ml' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then
    raise exception 'Idempotency key is not valid' using errcode = '22023';
  end if;

  target_id := coalesce(app_private.personal_api_request_id(caller.key_hash, 'water', p_idempotency_key), gen_random_uuid());

  select exists (
    select 1 from public.water_logs water where water.id = target_id and water.user_id = caller.user_id
  )
  into existed;

  saved := app_private.add_water_log_with_id_for_user(caller.user_id, target_id, local_today, p_amount_ml);

  return query
  select
    saved.id,
    saved.amount_ml,
    saved.logged_on,
    (
      select coalesce(sum(water.amount_ml), 0)::integer
      from public.water_logs water
      where water.user_id = caller.user_id
        and water.logged_on = saved.logged_on
    ),
    (
      select profile.water_ml_target
      from public.nutrition_profiles profile
      where profile.user_id = caller.user_id
    ),
    existed;
end;
$$;

revoke all on function app_api.create_task(text, text, date, time, time, text) from public, anon, authenticated, service_role;
revoke all on function app_api.add_water(text, integer, text) from public, anon, authenticated, service_role;

grant execute on function app_api.create_task(text, text, date, time, time, text) to anon;
grant execute on function app_api.add_water(text, integer, text) to anon;

create or replace function public.personal_api_create_task(
  p_key text,
  p_title text,
  p_due_date date,
  p_start_time time default null,
  p_end_time time default null,
  p_idempotency_key text default null
)
returns table (
  task_id uuid,
  task_title text,
  task_date date,
  task_start text,
  task_end text,
  replayed boolean
)
language sql
security invoker
set search_path = pg_catalog, public, app_api
as $$
  select * from app_api.create_task(p_key, p_title, p_due_date, p_start_time, p_end_time, p_idempotency_key);
$$;

create or replace function public.personal_api_add_water(
  p_key text,
  p_amount_ml integer,
  p_idempotency_key text default null
)
returns table (
  water_log_id uuid,
  added_ml integer,
  water_date date,
  day_total_ml integer,
  target_ml integer,
  replayed boolean
)
language sql
security invoker
set search_path = pg_catalog, public, app_api
as $$
  select * from app_api.add_water(p_key, p_amount_ml, p_idempotency_key);
$$;

revoke all on function public.personal_api_create_task(text, text, date, time, time, text) from public, anon, authenticated, service_role;
revoke all on function public.personal_api_add_water(text, integer, text) from public, anon, authenticated, service_role;

grant execute on function public.personal_api_create_task(text, text, date, time, time, text) to anon;
grant execute on function public.personal_api_add_water(text, integer, text) to anon;
