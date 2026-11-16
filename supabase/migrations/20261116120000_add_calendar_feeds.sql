-- Takvim adresi: görevlerin gizli, salt-okunur iCalendar beslemesi (Google Takvim, Apple Takvim, Outlook gibi bir
-- takvim uygulamasına "URL ile abone ol" yoluyla). Kişisel API anahtarlarının (20261113120000) güvenlik deseni.
--
-- Akış: kullanıcı Ayarlar'da kendi oturumuyla adres üretir (create_calendar_feed). Belirteç veritabanında üretilir
-- ("lmc_" + 32 rastgele baytın base64url'i, 256 bit) ve yalnız bu çağrının cevabında bir kez döner; tabloda yalnız
-- SHA-256 özeti, tanımaya yarayan kısa ön ek (ilk 12 karakter), oluşturulma ve son okunma zamanı durur. Kullanıcı
-- başına tek adres vardır: yeniden üretmek eski belirteci aynı satırda değiştirir (eski adres hemen çalışmaz), kapatmak
-- satırı siler. Uygulamada service-role yoktur: GET /api/v1/calendar/<belirteç>.ics route'u oturumsuz anon istemciyle
-- yalnız calendar_feed_events'i çağırır. Fonksiyon belirtecin kendisini alır, özeti veritabanında hesaplar (saklanan
-- özet tek başına kimlik yerine geçmez), hız sınırını ve son okunmayı işler ve yalnız o kullanıcının görevlerini döner.
-- Gövdesi API'ye açık olmayan app_api şemasındadır; public'te yalnız security invoker wrapper durur.
--
-- Dönen alanlar bilinçli olarak dardır: kimlik, başlık, durum, gün, saatler ve zaman damgaları. Açıklama, etiket,
-- öncelik ve tekrar kuralı dönmez (takvim sağlayıcısına gitmesi gerekmeyen kişisel notlar). Aralık: İstanbul bugününün
-- 30 gün öncesi ile 365 gün sonrası, silinmiş (archived) görevler hariç, en çok 2000 görev (en yakın günler önce).
--
-- Hata kodları (route bunları HTTP'ye çevirir; mesajlar bilgi sızdırmaz):
-- - 42501: belirteç yok, biçimi bozuk, tanınmıyor ya da adres kapatılmış/yenilenmiş (hepsi aynı mesaj; route 404).
-- - 54000: hız sınırı (detail 'minute' | 'day').
--
-- Hız sınırı (kullanıcı başına): dakikada 10, İstanbul gününde 1000 başarılı okuma. Sayaç sabit pencerelidir ve adres
-- satırındadır; reddedilen istek sayılmaz (işlem geri alınır). Takvim uygulamaları adresi birkaç dakikada bir ile
-- birkaç saatte bir arasında okur; iki cihaz beş dakikada bir okusa günde ≈576 istek eder. Kaba kuvvete karşı asıl
-- koruma belirtecin 256 bitlik rastgeleliğidir.

create schema if not exists app_private;
create schema if not exists app_api;

-- Tablo -------------------------------------------------------------------------------------------------------------

-- Kullanıcı başına tek adres. Bütün API rollerine kapalı; yalnız aşağıdaki security definer fonksiyonlar dokunur.
create table if not exists app_private.calendar_feeds (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  token_prefix text not null check (token_prefix ~ '^lmc_[A-Za-z0-9_-]{8}$'),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_at timestamptz not null default now(),
  last_fetched_at timestamptz,
  minute_window_start timestamptz,
  minute_hits integer not null default 0 check (minute_hits >= 0),
  day_window_start timestamptz,
  day_hits integer not null default 0 check (day_hits >= 0)
);

alter table app_private.calendar_feeds enable row level security;
revoke all on table app_private.calendar_feeds from public, anon, authenticated, service_role;

-- Yardımcı (API rollerine kapalı) ------------------------------------------------------------------------------------
-- Özet için kişisel API'nin app_private.personal_api_key_digest'i (UTF-8 metnin SHA-256'sı) kullanılır.

-- "lmc_" + 32 rastgele bayt (pgcrypto, CSPRNG) base64url, dolgusuz: toplam 47 karakter.
create or replace function app_private.new_calendar_feed_token()
returns text
language sql
volatile
set search_path = pg_catalog
as $$
  select 'lmc_' || rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
$$;

revoke all on function app_private.new_calendar_feed_token() from public, anon, authenticated, service_role;

-- Yönetim (oturumlu kullanıcı; app_private security definer gövde + public security invoker wrapper) ----------------

-- Adres üretir ya da yeniler ve belirtecin kendisini bu cevapta bir kez döner. Adres varsa belirteç aynı satırda
-- değişir (eski adres hemen geçersiz; oluşturulma zamanı yenilenir, son okunma sıfırlanır, hız sayaçları korunur).
-- replaced: önceden açık bir adres vardı ve değiştirildi.
create or replace function app_private.create_calendar_feed()
returns table (
  token text,
  token_prefix text,
  created_at timestamptz,
  replaced boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  new_token text;
  had_feed boolean;
  saved app_private.calendar_feeds;
begin
  if current_user_id is null then
    raise exception 'create_calendar_feed requires an authenticated user' using errcode = '42501';
  end if;

  -- Aynı kullanıcının eşzamanlı üretimleri sıraya girer (replaced doğru kalsın).
  perform pg_advisory_xact_lock(hashtextextended('calendar_feeds:' || current_user_id::text, 0));

  select exists (
    select 1 from app_private.calendar_feeds feed where feed.user_id = current_user_id
  )
  into had_feed;

  new_token := app_private.new_calendar_feed_token();

  insert into app_private.calendar_feeds as feed (user_id, token_prefix, token_hash)
  values (current_user_id, left(new_token, 12), app_private.personal_api_key_digest(new_token))
  on conflict (user_id) do update
  set
    token_prefix = excluded.token_prefix,
    token_hash = excluded.token_hash,
    created_at = now(),
    last_fetched_at = null
  returning * into saved;

  return query
  select new_token, saved.token_prefix, saved.created_at, had_feed;
end;
$$;

-- Kullanıcının adresi (en çok bir satır): ön ek, oluşturulma ve son okunma. Belirteç ve özeti dönmez.
create or replace function app_private.get_calendar_feed()
returns table (
  token_prefix text,
  created_at timestamptz,
  last_fetched_at timestamptz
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
    raise exception 'get_calendar_feed requires an authenticated user' using errcode = '42501';
  end if;

  return query
  select feed.token_prefix, feed.created_at, feed.last_fetched_at
  from app_private.calendar_feeds feed
  where feed.user_id = current_user_id;
end;
$$;

-- Adresi kapatır (satır silinir; geri alınamaz). Kapatıldıysa true, zaten kapalıysa false.
create or replace function app_private.delete_calendar_feed()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'delete_calendar_feed requires an authenticated user' using errcode = '42501';
  end if;

  delete from app_private.calendar_feeds feed
  where feed.user_id = current_user_id;

  return found;
end;
$$;

revoke all on function app_private.create_calendar_feed() from public, anon, service_role;
revoke all on function app_private.get_calendar_feed() from public, anon, service_role;
revoke all on function app_private.delete_calendar_feed() from public, anon, service_role;

grant execute on function app_private.create_calendar_feed() to authenticated;
grant execute on function app_private.get_calendar_feed() to authenticated;
grant execute on function app_private.delete_calendar_feed() to authenticated;

create or replace function public.create_calendar_feed()
returns table (
  token text,
  token_prefix text,
  created_at timestamptz,
  replaced boolean
)
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.create_calendar_feed();
$$;

create or replace function public.get_calendar_feed()
returns table (
  token_prefix text,
  created_at timestamptz,
  last_fetched_at timestamptz
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.get_calendar_feed();
$$;

create or replace function public.delete_calendar_feed()
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_calendar_feed();
$$;

revoke all on function public.create_calendar_feed() from public, anon, service_role;
revoke all on function public.get_calendar_feed() from public, anon, service_role;
revoke all on function public.delete_calendar_feed() from public, anon, service_role;

grant execute on function public.create_calendar_feed() to authenticated;
grant execute on function public.get_calendar_feed() to authenticated;
grant execute on function public.delete_calendar_feed() to authenticated;

-- Besleme (anon + belirteç) ------------------------------------------------------------------------------------------
-- Route oturumsuzdur (service-role kullanılmaz); bu yüzden fonksiyon anon'a açıktır ve her çağrıda belirteci doğrular.
-- app_api şemasının kullanımı anon'a 20261113120000'de açıldı; burada yeniden verilir (tek başına uygulanabilsin).

revoke all on schema app_api from public;
grant usage on schema app_api to anon;

-- Belirteci doğrular, hız sınırını ve son okunmayı işler, kullanıcının aralıktaki görevlerini döner. Saatler veritabanı
-- değeridir (timestamptz); takvim etkinliğine çevirme kuralları (bitişsiz görev, tamamlananlar) route'tadır
-- (apps/web/lib/calendar-feed).
create or replace function app_api.calendar_feed_events(p_token text)
returns table (
  task_id uuid,
  task_title text,
  task_status text,
  task_date date,
  task_start timestamptz,
  task_end timestamptz,
  task_completed_at timestamptz,
  task_created_at timestamptz,
  task_updated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private, app_api
as $$
declare
  feed app_private.calendar_feeds;
  minute_start timestamptz := date_trunc('minute', now());
  day_start timestamptz := date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul';
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  if p_token is null or p_token !~ '^lmc_[A-Za-z0-9_-]{43}$' then
    raise exception 'Calendar feed token is not valid' using errcode = '42501';
  end if;

  -- Tek indeksli güncelleme: belirteç tanınırsa sayaçlar ve son okunma işlenir (satır kilidi aynı adresin eşzamanlı
  -- okumalarını sıraya sokar). Hata işlemi geri aldığı için reddedilen okuma sayılmaz ve son okunmayı değiştirmez.
  update app_private.calendar_feeds as feed_row
  set
    minute_hits = case when feed_row.minute_window_start >= minute_start then feed_row.minute_hits + 1 else 1 end,
    minute_window_start = greatest(feed_row.minute_window_start, minute_start),
    day_hits = case when feed_row.day_window_start >= day_start then feed_row.day_hits + 1 else 1 end,
    day_window_start = greatest(feed_row.day_window_start, day_start),
    last_fetched_at = now()
  where feed_row.token_hash = app_private.personal_api_key_digest(p_token)
  returning * into feed;

  if not found then
    raise exception 'Calendar feed token is not valid' using errcode = '42501';
  end if;

  if feed.minute_hits > 10 then
    raise exception 'Calendar feed rate limit exceeded' using errcode = '54000', detail = 'minute';
  end if;

  if feed.day_hits > 1000 then
    raise exception 'Calendar feed rate limit exceeded' using errcode = '54000', detail = 'day';
  end if;

  return query
  select
    task.id,
    task.title,
    task.status,
    task.due_date,
    task.start_time,
    task.end_time,
    task.completed_at,
    task.created_at,
    task.updated_at
  from public.tasks task
  where task.user_id = feed.user_id
    and task.status <> 'archived'
    and task.due_date between local_today - 30 and local_today + 365
  order by abs(task.due_date - local_today), task.due_date, task.start_time nulls first, task.id
  limit 2000;
end;
$$;

revoke all on function app_api.calendar_feed_events(text) from public, anon, authenticated, service_role;
grant execute on function app_api.calendar_feed_events(text) to anon;

create or replace function public.calendar_feed_events(p_token text)
returns table (
  task_id uuid,
  task_title text,
  task_status text,
  task_date date,
  task_start timestamptz,
  task_end timestamptz,
  task_completed_at timestamptz,
  task_created_at timestamptz,
  task_updated_at timestamptz
)
language sql
security invoker
set search_path = pg_catalog, public, app_api
as $$
  select * from app_api.calendar_feed_events(p_token);
$$;

revoke all on function public.calendar_feed_events(text) from public, anon, authenticated, service_role;
grant execute on function public.calendar_feed_events(text) to anon;
