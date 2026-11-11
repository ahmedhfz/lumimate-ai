-- Hatırlatma bildirimleri (web push): abonelikler, tercihler, gönderim kuyruğu, dakikalık tick ve gece işleri.
--
-- Akış:
-- 1. Tarayıcı aboneliği (endpoint + anahtarlar) public.upsert_push_subscription ile kullanıcının oturumuyla yazılır.
-- 2. pg_cron her dakika app_private.push_tick() çalıştırır: vadesi gelen bildirimler app_private.push_deliveries
--    kuyruğuna (abonelik başına bir satır) idempotent eklenir (unique (subscription_id, dedupe_key)).
-- 3. Gönderilecek satır varsa ve yalnız o zaman pg_net ile web uygulamasının /api/push/dispatch route'una POST atılır.
--    Adres ve sır Vault'tadır (lumimate_push_dispatch_url, lumimate_push_dispatch_secret); yoksa gönderim denenmez.
--    Migration Vault'a sır yazmaz.
-- 4. Route sırrı doğrular, gövdeye güvenmez; işi public.claim_push_deliveries ile kendisi alır (skip locked + 2 dk
--    kira), web-push ile gönderir ve sonucu public.report_push_deliveries ile geri yazar. Bu iki fonksiyon anon
--    rolüyle çağrılır ve Vault'taki sırla korunur (karşılaştırma veritabanında, sır tabloda düz metin durmaz).
--
-- Bildirim türleri (saatler profil saat diliminde; şimdilik hep Europe/Istanbul):
-- - task_due: açık görevin başlangıç saati geldi. Saatsiz görev almaz. Görev (ve cihazın aboneliği) başlangıçtan
--   önce oluşturulmuş olmalı. 30 dakikadan geç kalan atlanır.
-- - streak_warning: tercih saatinde (varsayılan 21:00) o gün tamamlanan görev yok ve dün tamamlanan görev var (seri,
--   recalculate_user_progress ile aynı biçimde due_date bazlı ardışık "done" günleri). 60 dakikadan geç kalan atlanır.
-- - daily_summary: tercih saatinde (varsayılan 08:00) o günün açık görev sayısı ve ilk işi; açık görev yoksa gönderilmez.
-- - test: Ayarlar'daki "Deneme bildirimi gönder" (yalnız o cihaz).
-- Sessiz saatler (varsayılan 23:00–07:00) açıkken o aralığa düşen bildirim üretilmez (sonraya da kaydırılmaz).
--
-- Tekrarlayan görevler: app_private.generate_recurring_tasks_for_all_users her gece çalışır; uygulama açılmasa da o
-- günün örneği (ve hatırlatması) var olur.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

-- Tablolar ------------------------------------------------------------------------------------------------------

create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  task_reminders boolean not null default true,
  streak_warning boolean not null default true,
  streak_warning_time time not null default '21:00',
  daily_summary boolean not null default true,
  daily_summary_time time not null default '08:00',
  quiet_hours boolean not null default true,
  quiet_start time not null default '23:00',
  quiet_end time not null default '07:00',
  -- Saat dilimi şimdilik sabit (uygulamanın geri kalanı gibi); başka dilim açılınca bu kısıt gevşetilir.
  timezone text not null default 'Europe/Istanbul' check (timezone = 'Europe/Istanbul'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_preferences_minute_check check (
    extract(second from streak_warning_time) = 0
    and extract(second from daily_summary_time) = 0
    and extract(second from quiet_start) = 0
    and extract(second from quiet_end) = 0
  )
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1024 and endpoint ~ '^https://'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}={0,2}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}={0,2}$'),
  failure_count integer not null default 0 check (failure_count >= 0),
  last_success_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

drop trigger if exists set_notification_preferences_updated_at on public.notification_preferences;
create trigger set_notification_preferences_updated_at
before update on public.notification_preferences
for each row execute function public.set_updated_at();

drop trigger if exists set_push_subscriptions_updated_at on public.push_subscriptions;
create trigger set_push_subscriptions_updated_at
before update on public.push_subscriptions
for each row execute function public.set_updated_at();

alter table public.notification_preferences enable row level security;
alter table public.push_subscriptions enable row level security;

-- Yazmalar yalnız RPC'lerden; authenticated yalnız kendi satırlarını okur.
revoke all on public.notification_preferences from public, anon, authenticated;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select on public.notification_preferences to authenticated;
grant select on public.push_subscriptions to authenticated;

drop policy if exists "notification_preferences_select_own" on public.notification_preferences;
create policy "notification_preferences_select_own"
on public.notification_preferences
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own"
on public.push_subscriptions
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Gönderim kuyruğu: abonelik başına bir satır. API rollerine kapalı; yalnız sahip fonksiyonlar dokunur.
create table if not exists app_private.push_deliveries (
  id bigint generated always as identity primary key,
  subscription_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('task_due', 'streak_warning', 'daily_summary', 'test')),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  task_id uuid,
  scheduled_for timestamptz not null,
  expires_at timestamptz not null,
  -- Bildirim metni burada değil, gönderici route'ta üretilir; burada yalnız gereken olgular durur.
  facts jsonb not null default '{}'::jsonb check (jsonb_typeof(facts) = 'object' and octet_length(facts::text) <= 2048),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'expired', 'skipped')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  last_status integer,
  created_at timestamptz not null default now(),
  unique (subscription_id, dedupe_key),
  foreign key (subscription_id, user_id)
    references public.push_subscriptions (id, user_id)
    on delete cascade,
  foreign key (task_id, user_id)
    references public.tasks (id, user_id)
    on delete cascade
);

create index if not exists push_deliveries_open_idx
  on app_private.push_deliveries (next_attempt_at)
  where status in ('pending', 'sending');

create index if not exists push_deliveries_user_idx
  on app_private.push_deliveries (user_id, kind, created_at);

create index if not exists push_deliveries_task_idx
  on app_private.push_deliveries (task_id, user_id)
  where task_id is not null;

create index if not exists push_deliveries_created_idx
  on app_private.push_deliveries (created_at);

revoke all on table app_private.push_deliveries from public, anon, authenticated, service_role;

-- Dakikalık tick'in görev taraması: açık ve saatli görevler başlangıç saatine göre.
create index if not exists tasks_open_start_time_idx
  on public.tasks (start_time)
  where start_time is not null and status in ('todo', 'in_progress');

-- Saf yardımcılar -----------------------------------------------------------------------------------------------

-- Bilinen push servisleri (Chrome/Android FCM, Firefox, Safari, Edge). Gönderici başka adrese istek atmaz.
create or replace function app_private.push_endpoint_allowed(p_endpoint text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(
    char_length(p_endpoint) <= 1024
    and p_endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$',
    false
  );
$$;

-- Yerel saat sessiz aralıkta mı? Başlangıç bitişten büyükse aralık gece yarısını aşar; başlangıç = bitiş boş aralıktır.
create or replace function app_private.in_quiet_hours(p_local time, p_start time, p_end time)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(
    case
      when p_start = p_end then false
      when p_start < p_end then p_local >= p_start and p_local < p_end
      else p_local >= p_start or p_local < p_end
    end,
    false
  );
$$;

-- p_end gününde biten seri: due_date'i ardışık günlerde olan "done" görevler (recalculate_user_progress ile aynı).
create or replace function app_private.push_done_streak(p_user_id uuid, p_end date)
returns integer
language plpgsql
stable
set search_path = pg_catalog, public
as $$
declare
  cursor_date date := p_end;
  streak integer := 0;
begin
  while exists (
    select 1
    from public.tasks task
    where task.user_id = p_user_id
      and task.status = 'done'
      and task.due_date = cursor_date
  ) loop
    streak := streak + 1;
    cursor_date := cursor_date - 1;
  end loop;

  return streak;
end;
$$;

-- Gönderilebilir iş var mı (bekleyen ve zamanı gelmiş ya da kirası dolmuş gönderimdeki)?
create or replace function app_private.push_claimable(p_now timestamptz)
returns boolean
language sql
stable
set search_path = pg_catalog, app_private
as $$
  select exists (
    select 1
    from app_private.push_deliveries delivery
    where delivery.status in ('pending', 'sending')
      and delivery.expires_at > p_now
      and (
        (delivery.status = 'pending' and delivery.next_attempt_at <= p_now)
        or (delivery.status = 'sending' and delivery.claimed_at <= p_now - interval '2 minutes')
      )
  );
$$;

revoke all on function app_private.push_endpoint_allowed(text) from public, anon, authenticated;
revoke all on function app_private.in_quiet_hours(time, time, time) from public, anon, authenticated;
revoke all on function app_private.push_done_streak(uuid, date) from public, anon, authenticated;
revoke all on function app_private.push_claimable(timestamptz) from public, anon, authenticated;

-- Kuyruğa ekleme (tick) ------------------------------------------------------------------------------------------

-- p_now anındaki vadesi gelen bildirimleri kuyruğa ekler; eklenen satır sayısını döner. İdempotent.
create or replace function app_private.push_enqueue_due(p_now timestamptz)
returns integer
language plpgsql
set search_path = pg_catalog, public, app_private
as $$
declare
  added integer;
  total integer := 0;
begin
  if p_now is null then
    raise exception 'push_enqueue_due needs a time' using errcode = '22023';
  end if;

  -- Görev saati: başlangıç saati geldi, 30 dakikadan eski değil. Anahtar başlangıç anını içerir; saat değişirse yeni
  -- saat için yeniden hatırlatılır.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'task_due',
    'task_due:' || task.id::text || ':' || floor(extract(epoch from task.start_time))::bigint::text,
    task.id,
    task.start_time,
    task.start_time + interval '30 minutes',
    jsonb_build_object(
      'taskId', task.id,
      'title', left(task.title, 120),
      'dueDate', task.due_date,
      'time', to_char(task.start_time at time zone prefs.timezone, 'HH24:MI')
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  join public.tasks task
    on task.user_id = subscription.user_id
  where prefs.task_reminders
    and task.status in ('todo', 'in_progress')
    and task.start_time is not null
    and task.start_time <= p_now
    and task.start_time > p_now - interval '30 minutes'
    and task.created_at < task.start_time
    -- Bildirimler başlangıçtan sonra açılan cihaz, açılmadan önce başlamış görevler için toplu hatırlatma almaz.
    and subscription.created_at <= task.start_time
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours((task.start_time at time zone prefs.timezone)::time, prefs.quiet_start, prefs.quiet_end)
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Seri uyarısı: tercih saatinden sonraki 60 dakika içinde, bugün tamamlanan görev yok ve dün tamamlanan var.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'streak_warning',
    'streak_warning:' || local_day.today::text,
    null,
    local_day.scheduled,
    local_day.scheduled + interval '60 minutes',
    jsonb_build_object(
      'date', local_day.today,
      'streak', app_private.push_done_streak(subscription.user_id, local_day.today - 1)
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  cross join lateral (
    select
      (p_now at time zone prefs.timezone)::date as today,
      (((p_now at time zone prefs.timezone)::date + prefs.streak_warning_time) at time zone prefs.timezone) as scheduled
  ) local_day
  where prefs.streak_warning
    and local_day.scheduled <= p_now
    and p_now < local_day.scheduled + interval '60 minutes'
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours(prefs.streak_warning_time, prefs.quiet_start, prefs.quiet_end)
    )
    and not exists (
      select 1
      from public.tasks task
      where task.user_id = subscription.user_id
        and task.status = 'done'
        and task.due_date = local_day.today
    )
    and exists (
      select 1
      from public.tasks task
      where task.user_id = subscription.user_id
        and task.status = 'done'
        and task.due_date = local_day.today - 1
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Sabah özeti: tercih saatinden sonraki 60 dakika içinde; o günün açık görev sayısı ve ilk işi (saatliler önce,
  -- sonra öncelik ve oluşturulma sırası). Açık görev yoksa gönderilmez.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'daily_summary',
    'daily_summary:' || local_day.today::text,
    null,
    local_day.scheduled,
    local_day.scheduled + interval '60 minutes',
    jsonb_build_object(
      'date', local_day.today,
      'count', summary.open_count,
      'firstTitle', left(summary.first_title, 120),
      'firstTime', summary.first_time
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  cross join lateral (
    select
      (p_now at time zone prefs.timezone)::date as today,
      (((p_now at time zone prefs.timezone)::date + prefs.daily_summary_time) at time zone prefs.timezone) as scheduled
  ) local_day
  cross join lateral (
    select
      count(*)::integer as open_count,
      (array_agg(task.title order by task.start_time nulls last,
        case task.priority when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end,
        task.created_at, task.id))[1] as first_title,
      (array_agg(to_char(task.start_time at time zone prefs.timezone, 'HH24:MI') order by task.start_time nulls last,
        case task.priority when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end,
        task.created_at, task.id))[1] as first_time
    from public.tasks task
    where task.user_id = subscription.user_id
      and task.due_date = local_day.today
      and task.status in ('todo', 'in_progress')
  ) summary
  where prefs.daily_summary
    and local_day.scheduled <= p_now
    and p_now < local_day.scheduled + interval '60 minutes'
    and summary.open_count > 0
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours(prefs.daily_summary_time, prefs.quiet_start, prefs.quiet_end)
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  return total;
end;
$$;

-- Dakikalık tick (pg_cron): kuyruğa ekler, süresi geçenleri kapatır, gönderilecek iş varsa göndericiyi uyandırır.
-- Vault'ta adres ya da sır yoksa (yerel, CI, henüz kurulmamış hosted) istek atılmaz.
create or replace function app_private.push_tick()
returns jsonb
language plpgsql
set search_path = pg_catalog, public, app_private
as $$
declare
  added integer;
  dispatch_url text;
  dispatch_secret text;
  request_id bigint;
begin
  added := app_private.push_enqueue_due(now());

  update app_private.push_deliveries delivery
  set status = 'expired'
  where delivery.status in ('pending', 'sending')
    and delivery.expires_at <= now();

  if not app_private.push_claimable(now()) then
    return jsonb_build_object('enqueued', added, 'dispatch', 'idle');
  end if;

  select secret.decrypted_secret
  into dispatch_url
  from vault.decrypted_secrets secret
  where secret.name = 'lumimate_push_dispatch_url';

  select secret.decrypted_secret
  into dispatch_secret
  from vault.decrypted_secrets secret
  where secret.name = 'lumimate_push_dispatch_secret';

  if dispatch_url is null
    or dispatch_url !~ '^https?://[^[:space:]]+$'
    or dispatch_secret is null
    or char_length(dispatch_secret) < 32 then
    return jsonb_build_object('enqueued', added, 'dispatch', 'not_configured');
  end if;

  -- İstek pg_net arka plan işçisinde, transaction commit olduktan sonra gider; yanıt beklenmez. Süre Vercel soğuk
  -- başlangıcına yetecek kadar uzun (varsayılan 5 sn yetmeyebilir). Route işi kendisi alır; gövde boştur.
  select net.http_post(
    url := dispatch_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || dispatch_secret
    ),
    timeout_milliseconds := 25000
  )
  into request_id;

  return jsonb_build_object('enqueued', added, 'dispatch', 'requested', 'request_id', request_id);
end;
$$;

-- Gece temizliği: eski kuyruk satırları ve bu projenin cron işlerinin geçmişi (dakikalık tick günde 1440 satır yazar).
create or replace function app_private.push_cleanup()
returns void
language plpgsql
set search_path = pg_catalog, app_private
as $$
begin
  delete from app_private.push_deliveries delivery
  where delivery.created_at < now() - interval '14 days';

  delete from cron.job_run_details run
  where run.end_time < now() - interval '3 days'
    and run.jobid in (
      select job.jobid
      from cron.job job
      where job.jobname like 'lumimate-%'
    );
end;
$$;

revoke all on function app_private.push_enqueue_due(timestamptz) from public, anon, authenticated, service_role;
revoke all on function app_private.push_tick() from public, anon, authenticated, service_role;
revoke all on function app_private.push_cleanup() from public, anon, authenticated, service_role;

-- Kullanıcı RPC'leri (app_private security definer gövde + public security invoker wrapper) -----------------------

-- Bu cihazın aboneliğini yazar. Aynı endpoint başka hesaba kayıtlıysa (aynı tarayıcıda hesap değişti) eski kayıt ve
-- bekleyen bildirimleri silinir. Kullanıcı başına en çok 10 abonelik tutulur (en eskiler düşer).
create or replace function app_private.upsert_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  clean_endpoint text := btrim(coalesce(p_endpoint, ''));
  clean_p256dh text := btrim(coalesce(p_p256dh, ''));
  clean_auth text := btrim(coalesce(p_auth, ''));
begin
  if current_user_id is null then
    raise exception 'upsert_push_subscription requires an authenticated user' using errcode = '42501';
  end if;

  if not app_private.push_endpoint_allowed(clean_endpoint) then
    raise exception 'Unsupported push endpoint' using errcode = '22023';
  end if;

  if clean_p256dh !~ '^[A-Za-z0-9_-]{80,100}={0,2}$' or clean_auth !~ '^[A-Za-z0-9_-]{16,32}={0,2}$' then
    raise exception 'Invalid push subscription keys' using errcode = '22023';
  end if;

  insert into public.notification_preferences (user_id)
  values (current_user_id)
  on conflict (user_id) do nothing;

  delete from public.push_subscriptions subscription
  where subscription.endpoint = clean_endpoint
    and subscription.user_id <> current_user_id;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (current_user_id, clean_endpoint, clean_p256dh, clean_auth)
  on conflict (endpoint) do update
  set
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    failure_count = 0,
    updated_at = now()
  where public.push_subscriptions.user_id = excluded.user_id;

  delete from public.push_subscriptions subscription
  where subscription.user_id = current_user_id
    and subscription.id in (
      select kept.id
      from public.push_subscriptions kept
      where kept.user_id = current_user_id
      order by kept.updated_at desc, kept.created_at desc, kept.id
      offset 10
    );
end;
$$;

-- Bu cihazın aboneliğini siler (bildirimleri kapatma, çıkış). Silindiyse true.
create or replace function app_private.delete_push_subscription(p_endpoint text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  removed integer;
begin
  if current_user_id is null then
    raise exception 'delete_push_subscription requires an authenticated user' using errcode = '42501';
  end if;

  delete from public.push_subscriptions subscription
  where subscription.endpoint = btrim(coalesce(p_endpoint, ''))
    and subscription.user_id = current_user_id;

  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

-- Bildirim tercihleri; satır yoksa varsayılanlarla açılır.
create or replace function app_private.get_notification_preferences()
returns table (
  task_reminders boolean,
  streak_warning boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  quiet_hours boolean,
  quiet_start time,
  quiet_end time,
  timezone text
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'get_notification_preferences requires an authenticated user' using errcode = '42501';
  end if;

  insert into public.notification_preferences (user_id)
  values (current_user_id)
  on conflict (user_id) do nothing;

  return query
  select
    prefs.task_reminders,
    prefs.streak_warning,
    prefs.streak_warning_time,
    prefs.daily_summary,
    prefs.daily_summary_time,
    prefs.quiet_hours,
    prefs.quiet_start,
    prefs.quiet_end,
    prefs.timezone
  from public.notification_preferences prefs
  where prefs.user_id = current_user_id;
end;
$$;

-- Tercihlerin tamamını yazar (saatler dakikaya yuvarlanır) ve güncel satırı döner. Saat dilimi sabit kalır.
create or replace function app_private.update_notification_preferences(
  p_task_reminders boolean,
  p_streak_warning boolean,
  p_streak_warning_time time,
  p_daily_summary boolean,
  p_daily_summary_time time,
  p_quiet_hours boolean,
  p_quiet_start time,
  p_quiet_end time
)
returns table (
  task_reminders boolean,
  streak_warning boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  quiet_hours boolean,
  quiet_start time,
  quiet_end time,
  timezone text
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'update_notification_preferences requires an authenticated user' using errcode = '42501';
  end if;

  if p_task_reminders is null
    or p_streak_warning is null
    or p_streak_warning_time is null
    or p_daily_summary is null
    or p_daily_summary_time is null
    or p_quiet_hours is null
    or p_quiet_start is null
    or p_quiet_end is null then
    raise exception 'Notification preferences are incomplete' using errcode = '22023';
  end if;

  insert into public.notification_preferences as prefs (
    user_id,
    task_reminders,
    streak_warning,
    streak_warning_time,
    daily_summary,
    daily_summary_time,
    quiet_hours,
    quiet_start,
    quiet_end
  )
  values (
    current_user_id,
    p_task_reminders,
    p_streak_warning,
    date_trunc('minute', '2000-01-01'::date + p_streak_warning_time)::time,
    p_daily_summary,
    date_trunc('minute', '2000-01-01'::date + p_daily_summary_time)::time,
    p_quiet_hours,
    date_trunc('minute', '2000-01-01'::date + p_quiet_start)::time,
    date_trunc('minute', '2000-01-01'::date + p_quiet_end)::time
  )
  on conflict (user_id) do update
  set
    task_reminders = excluded.task_reminders,
    streak_warning = excluded.streak_warning,
    streak_warning_time = excluded.streak_warning_time,
    daily_summary = excluded.daily_summary,
    daily_summary_time = excluded.daily_summary_time,
    quiet_hours = excluded.quiet_hours,
    quiet_start = excluded.quiet_start,
    quiet_end = excluded.quiet_end;

  return query
  select
    prefs.task_reminders,
    prefs.streak_warning,
    prefs.streak_warning_time,
    prefs.daily_summary,
    prefs.daily_summary_time,
    prefs.quiet_hours,
    prefs.quiet_start,
    prefs.quiet_end,
    prefs.timezone
  from public.notification_preferences prefs
  where prefs.user_id = current_user_id;
end;
$$;

-- Deneme bildirimi: yalnız bu cihaza (kullanıcının kendi aboneliği), 10 dakikada en çok 5. Eklenen satır sayısı (1).
create or replace function app_private.enqueue_test_push(p_endpoint text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  target_subscription_id uuid;
begin
  if current_user_id is null then
    raise exception 'enqueue_test_push requires an authenticated user' using errcode = '42501';
  end if;

  select subscription.id
  into target_subscription_id
  from public.push_subscriptions subscription
  where subscription.endpoint = btrim(coalesce(p_endpoint, ''))
    and subscription.user_id = current_user_id;

  if target_subscription_id is null then
    raise exception 'Push subscription not found' using errcode = 'P0002';
  end if;

  if (
    select count(*)
    from app_private.push_deliveries delivery
    where delivery.user_id = current_user_id
      and delivery.kind = 'test'
      and delivery.created_at > now() - interval '10 minutes'
  ) >= 5 then
    raise exception 'Too many test notifications' using errcode = '54000';
  end if;

  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  values (
    target_subscription_id,
    current_user_id,
    'test',
    'test:' || gen_random_uuid()::text,
    null,
    now(),
    now() + interval '10 minutes',
    '{}'::jsonb
  );

  return 1;
end;
$$;

revoke all on function app_private.upsert_push_subscription(text, text, text) from public, anon;
revoke all on function app_private.delete_push_subscription(text) from public, anon;
revoke all on function app_private.get_notification_preferences() from public, anon;
revoke all on function app_private.update_notification_preferences(boolean, boolean, time, boolean, time, boolean, time, time) from public, anon;
revoke all on function app_private.enqueue_test_push(text) from public, anon;

grant execute on function app_private.upsert_push_subscription(text, text, text) to authenticated;
grant execute on function app_private.delete_push_subscription(text) to authenticated;
grant execute on function app_private.get_notification_preferences() to authenticated;
grant execute on function app_private.update_notification_preferences(boolean, boolean, time, boolean, time, boolean, time, time) to authenticated;
grant execute on function app_private.enqueue_test_push(text) to authenticated;

create or replace function public.upsert_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.upsert_push_subscription(p_endpoint, p_p256dh, p_auth);
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.delete_push_subscription(p_endpoint);
$$;

create or replace function public.get_notification_preferences()
returns table (
  task_reminders boolean,
  streak_warning boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  quiet_hours boolean,
  quiet_start time,
  quiet_end time,
  timezone text
)
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.get_notification_preferences();
$$;

create or replace function public.update_notification_preferences(
  p_task_reminders boolean,
  p_streak_warning boolean,
  p_streak_warning_time time,
  p_daily_summary boolean,
  p_daily_summary_time time,
  p_quiet_hours boolean,
  p_quiet_start time,
  p_quiet_end time
)
returns table (
  task_reminders boolean,
  streak_warning boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  quiet_hours boolean,
  quiet_start time,
  quiet_end time,
  timezone text
)
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select *
  from app_private.update_notification_preferences(
    p_task_reminders,
    p_streak_warning,
    p_streak_warning_time,
    p_daily_summary,
    p_daily_summary_time,
    p_quiet_hours,
    p_quiet_start,
    p_quiet_end
  );
$$;

create or replace function public.enqueue_test_push(p_endpoint text)
returns integer
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.enqueue_test_push(p_endpoint);
$$;

revoke all on function public.upsert_push_subscription(text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
revoke all on function public.get_notification_preferences() from public, anon;
revoke all on function public.update_notification_preferences(boolean, boolean, time, boolean, time, boolean, time, time) from public, anon;
revoke all on function public.enqueue_test_push(text) from public, anon;

grant execute on function public.upsert_push_subscription(text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;
grant execute on function public.get_notification_preferences() to authenticated;
grant execute on function public.update_notification_preferences(boolean, boolean, time, boolean, time, boolean, time, time) to authenticated;
grant execute on function public.enqueue_test_push(text) to authenticated;

-- Gönderici kapısı (anon + sır) ----------------------------------------------------------------------------------
-- Gönderici route oturumsuzdur (service-role kullanılmaz); bu yüzden iki fonksiyon anon'a açıktır ve her çağrıda
-- Vault'taki sırla karşılaştırma yapar. Gövdeler API'de açık olmayan ayrı bir şemadadır (app_private'a anon erişimi
-- açılmaz); public'te yalnız security invoker wrapper durur.

create schema if not exists app_push;
revoke all on schema app_push from public;
grant usage on schema app_push to anon;

-- Sır Vault'ta yoksa, kısaysa ya da tutmuyorsa 42501. Karşılaştırma özetler üzerinden yapılır.
create or replace function app_push.require_dispatch_secret(p_secret text)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  expected text;
begin
  select secret.decrypted_secret
  into expected
  from vault.decrypted_secrets secret
  where secret.name = 'lumimate_push_dispatch_secret';

  if expected is null
    or char_length(expected) < 32
    or p_secret is null
    or sha256(convert_to(p_secret, 'UTF8')) <> sha256(convert_to(expected, 'UTF8')) then
    raise exception 'Push dispatch is not authorized' using errcode = '42501';
  end if;
end;
$$;

-- Gönderilecek işleri alır: süresi geçenleri ve 4 denemeyi aşan kirası dolmuşları kapatır, artık geçerli olmayanları
-- (görev kapandı/saati değişti, tür kapandı, seri bugün korundu) atlar, kalanları skip locked ile kiralar. Yalnız
-- gönderim için gereken alanlar döner.
create or replace function app_push.claim_deliveries(p_secret text, p_limit integer default 50)
returns table (
  delivery_id bigint,
  kind text,
  endpoint text,
  p256dh text,
  auth text,
  facts jsonb,
  ttl_seconds integer,
  attempt integer
)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private, app_push
as $$
declare
  clean_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform app_push.require_dispatch_secret(p_secret);

  update app_private.push_deliveries delivery
  set status = case when delivery.expires_at <= now() then 'expired' else 'failed' end
  where delivery.status in ('pending', 'sending')
    and (
      delivery.expires_at <= now()
      or (delivery.status = 'sending' and delivery.claimed_at <= now() - interval '2 minutes' and delivery.attempts >= 4)
    );

  update app_private.push_deliveries delivery
  set status = 'skipped'
  where delivery.status = 'pending'
    and (
      not exists (
        select 1
        from public.notification_preferences prefs
        where prefs.user_id = delivery.user_id
          and case delivery.kind
            when 'task_due' then prefs.task_reminders
            when 'streak_warning' then prefs.streak_warning
            when 'daily_summary' then prefs.daily_summary
            else true
          end
      )
      or (
        delivery.kind = 'task_due'
        and not exists (
          select 1
          from public.tasks task
          where task.id = delivery.task_id
            and task.user_id = delivery.user_id
            and task.status in ('todo', 'in_progress')
            and task.start_time = delivery.scheduled_for
        )
      )
      or (
        delivery.kind = 'streak_warning'
        and exists (
          select 1
          from public.tasks task
          where task.user_id = delivery.user_id
            and task.status = 'done'
            and task.due_date = (delivery.facts ->> 'date')::date
        )
      )
    );

  return query
  with picked as (
    select delivery.id
    from app_private.push_deliveries delivery
    where delivery.status in ('pending', 'sending')
      and delivery.expires_at > now()
      and (
        (delivery.status = 'pending' and delivery.next_attempt_at <= now())
        or (delivery.status = 'sending' and delivery.claimed_at <= now() - interval '2 minutes')
      )
    order by delivery.scheduled_for, delivery.id
    limit clean_limit
    for update skip locked
  ),
  claimed as (
    update app_private.push_deliveries delivery
    set
      status = 'sending',
      claimed_at = now(),
      attempts = delivery.attempts + 1
    from picked
    where delivery.id = picked.id
    returning delivery.id, delivery.kind, delivery.subscription_id, delivery.facts, delivery.expires_at, delivery.attempts
  )
  select
    claimed.id,
    claimed.kind,
    subscription.endpoint,
    subscription.p256dh,
    subscription.auth,
    claimed.facts,
    greatest(60, ceil(extract(epoch from claimed.expires_at - now())))::integer,
    claimed.attempts
  from claimed
  join public.push_subscriptions subscription
    on subscription.id = claimed.subscription_id
  order by claimed.id;
end;
$$;

-- Gönderim sonuçlarını yazar. p_results: [{ "id": <delivery_id>, "outcome": "sent" | "gone" | "retry" | "failed",
-- "status": <http durum kodu | null> }], en çok 200 öğe. Yalnız kiralanmış (sending) satırlar değişir; uygulanan
-- sonuç sayısını döner.
-- - sent: gönderildi; aboneliğin hata sayacı sıfırlanır.
-- - gone (404/410): abonelik artık yok; abonelik ve kuyruktaki satırları silinir.
-- - retry (429/5xx/ağ): 1, 2, 4 dk sonra yeniden; 4. denemeden sonra ya da süre dolacaksa failed.
-- - failed (400/401/403/413...): yeniden denenmez; abonelik ardışık 5 hatada silinir.
create or replace function app_push.report_deliveries(p_secret text, p_results jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app_private, app_push
as $$
declare
  result_item jsonb;
  result_id bigint;
  result_outcome text;
  result_status integer;
  target app_private.push_deliveries%rowtype;
  retry_at timestamptz;
  failures integer;
  applied integer := 0;
begin
  perform app_push.require_dispatch_secret(p_secret);

  if p_results is null or jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 200 then
    raise exception 'Invalid push delivery report' using errcode = '22023';
  end if;

  for result_item in
    select item from jsonb_array_elements(p_results) as report(item)
  loop
    if jsonb_typeof(result_item) <> 'object'
      or jsonb_typeof(result_item -> 'id') <> 'number'
      or (result_item ->> 'outcome') is null
      or (result_item ->> 'outcome') not in ('sent', 'gone', 'retry', 'failed')
      or (result_item ? 'status' and jsonb_typeof(result_item -> 'status') not in ('number', 'null')) then
      raise exception 'Invalid push delivery report' using errcode = '22023';
    end if;

    result_id := (result_item ->> 'id')::bigint;
    result_outcome := result_item ->> 'outcome';
    result_status := (result_item ->> 'status')::integer;

    select *
    into target
    from app_private.push_deliveries delivery
    where delivery.id = result_id
      and delivery.status = 'sending'
    for update;

    if not found then
      continue;
    end if;

    if result_outcome = 'sent' then
      update app_private.push_deliveries delivery
      set status = 'sent', sent_at = now(), last_status = result_status
      where delivery.id = target.id;

      update public.push_subscriptions subscription
      set last_success_at = now(), failure_count = 0
      where subscription.id = target.subscription_id;
    elsif result_outcome = 'gone' then
      delete from public.push_subscriptions subscription
      where subscription.id = target.subscription_id;
    elsif result_outcome = 'retry' then
      retry_at := now() + make_interval(mins => power(2, greatest(target.attempts - 1, 0))::integer);

      update app_private.push_deliveries delivery
      set
        status = case when target.attempts >= 4 or retry_at >= target.expires_at then 'failed' else 'pending' end,
        next_attempt_at = retry_at,
        last_status = result_status
      where delivery.id = target.id;
    else
      update app_private.push_deliveries delivery
      set status = 'failed', last_status = result_status
      where delivery.id = target.id;

      update public.push_subscriptions subscription
      set failure_count = subscription.failure_count + 1
      where subscription.id = target.subscription_id
      returning subscription.failure_count into failures;

      if failures >= 5 then
        delete from public.push_subscriptions subscription
        where subscription.id = target.subscription_id;
      end if;
    end if;

    applied := applied + 1;
  end loop;

  return applied;
end;
$$;

revoke all on function app_push.require_dispatch_secret(text) from public, anon, authenticated, service_role;
revoke all on function app_push.claim_deliveries(text, integer) from public, anon, authenticated, service_role;
revoke all on function app_push.report_deliveries(text, jsonb) from public, anon, authenticated, service_role;

grant execute on function app_push.claim_deliveries(text, integer) to anon;
grant execute on function app_push.report_deliveries(text, jsonb) to anon;

create or replace function public.claim_push_deliveries(p_secret text, p_limit integer default 50)
returns table (
  delivery_id bigint,
  kind text,
  endpoint text,
  p256dh text,
  auth text,
  facts jsonb,
  ttl_seconds integer,
  attempt integer
)
language sql
security invoker
set search_path = pg_catalog, public, app_push
as $$
  select * from app_push.claim_deliveries(p_secret, p_limit);
$$;

create or replace function public.report_push_deliveries(p_secret text, p_results jsonb)
returns integer
language sql
security invoker
set search_path = pg_catalog, public, app_push
as $$
  select app_push.report_deliveries(p_secret, p_results);
$$;

revoke all on function public.claim_push_deliveries(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.report_push_deliveries(text, jsonb) from public, anon, authenticated, service_role;

grant execute on function public.claim_push_deliveries(text, integer) to anon;
grant execute on function public.report_push_deliveries(text, jsonb) to anon;

-- Zamanlanmış işler (pg_cron, UTC) ------------------------------------------------------------------------------
-- cron.schedule aynı adla çağrılınca işi günceller (idempotent).
-- - lumimate-push-tick: her dakika.
-- - lumimate-recurring-tasks: her gece 00:05 Europe/Istanbul (21:05 UTC; Türkiye'de yaz saati yok). Bugünden 7 gün
--   ileriye örnek üretir; birkaç gece kaçsa da bugünün örneği var olur.
-- - lumimate-push-cleanup: her gece 03:20 Europe/Istanbul (00:20 UTC).
select cron.schedule('lumimate-push-tick', '* * * * *', $$select app_private.push_tick()$$);
select cron.schedule('lumimate-recurring-tasks', '5 21 * * *', $$select app_private.generate_recurring_tasks_for_all_users(7)$$);
select cron.schedule('lumimate-push-cleanup', '20 0 * * *', $$select app_private.push_cleanup()$$);
