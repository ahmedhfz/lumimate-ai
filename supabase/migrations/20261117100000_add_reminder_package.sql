-- Hatırlatma paketi: görev bildiriminin zamanı (önceden), bitene kadar yeniden hatırlatma, akşam "günü kapat",
-- haftalık değerlendirme, su ve öğün hatırlatmaları. 20261111140000_add_push_notifications üstüne kurulur; kuyruk,
-- gönderici kapısı ve dakikalık tick aynıdır.
--
-- Geriye uyumluluk (tick canlıda her dakika çalışır):
-- - Yeni tercih sütunlarının hepsi varsayılanla eklenir ve yeni türlerin hepsi KAPALI doğar; görevin zamanı varsayılan
--   olarak "saatinde"dir. Mevcut üç türün (görev saati, seri uyarısı, sabah özeti) davranışı ve varsayılanları değişmez.
-- - Eski RPC'ler (get_notification_preferences, update_notification_preferences) aynen kalır; yeni web istemcisi bütün
--   tercihleri get_notification_settings / save_notification_settings ile okur ve yazar. Eski istemci yeni sütunlara
--   dokunmaz.
-- - Kuyruktaki eski görev satırlarının olguları (facts) "startAt" taşımaz; gönderim anındaki doğrulama bu durumda
--   satırın zamanını (scheduled_for = başlangıç) kullanır. Saatinde bildiriminin anahtarı eskisiyle aynıdır
--   ("task_due:<görev>:<başlangıç epoch>"): migration aynı dakikada uygulansa da çift bildirim üretilmez.
--
-- Zamanlama kuralları (saatler profil saat diliminde; şimdilik hep Europe/Istanbul):
-- - Görev (task_due, tek tür; olgulardaki phase: early | start | repeat). Görevin zamanı (lead) önceliğiyle: görevin
--   kendi seçimi (tasks.reminder_lead_minutes) → tekrarın seçimi (task_recurrences.reminder_lead_minutes) → genel
--   ayar (notification_preferences.task_lead_minutes). Değerler 0 (saatinde), 5, 10, 15, 30, 60 dakika.
--   - early: lead > 0 ise başlangıçtan lead dakika önce bir kez; görev başlamadan (en geç başlangıçta) süresi dolar.
--   - start: başlangıçta; lead = 0 ise, "bitene kadar hatırlat" açıksa ya da önceden bildirimi gönderilemediyse
--     (görev/cihaz o andan sonra oluştu, sessiz saate düştü, süresi doldu). Başlangıçtan 30 dk sonrasına kadar.
--   - repeat: "bitene kadar hatırlat" açıksa başlangıçtan sonra her N (10/15/30) dakikada, en çok 3 kez; görev açık
--     kaldıkça. Her biri kendi zamanından N dakika (en çok 30) sonra geçersizdir.
--   Hepsinde: görev açık (todo/in_progress) ve saatli, görev ve cihaz aboneliği hatırlatma anından (repeat'te
--   başlangıçtan) önce oluşmuş, an sessiz saate düşmüyor. Gönderimde görev kapandıysa ya da başlangıcı değiştiyse
--   (erteleme, saat değişimi) satır atlanır; anahtar başlangıç anını içerdiği için yeni saat yeniden hatırlatılır.
-- - Akşam (seri uyarısı + günü kapat, ortak saat streak_warning_time): aynı gün ve cihaz için en çok BİR akşam
--   bildirimi. Günü kapat açıksa ve bugünün saati gelmiş tekrarsız açık görevi varsa "day_close" gider (seri risk
--   altındaysa ve seri uyarısı açıksa seriyi de anar); yoksa eski seri uyarısı kuralı geçerlidir. Biri o gün
--   kuyruğa girdiyse (atlanmadıysa) diğeri girmez.
-- - Haftalık değerlendirme (weekly_review): pazar, seçilen saatte; haftanın biten görev sayısıyla.
-- - Su (water_reminder): seçilen saatlerde (1-6 saat). Saatler hedefi eşit paylara böler: N saatten i'ncisinde
--   günün toplamı hedefin i/N'inden azsa gider (hedef beslenme profilinden, profil yoksa 2000 ml). Gönderimde hedef
--   payı tamamlanmışsa atlanır.
-- - Öğün (meal_reminder): kahvaltı/öğle/akşam için ayrı saat (null = o öğün kapalı); o gün o öğün girilmediyse.
--   Gönderimde öğün girilmişse atlanır.
-- - Akşam, haftalık, su ve öğün bildirimleri seçilen saatten 60 dk sonrasına kadar üretilir; gece yarısını aşan
--   pencere ertesi güne taşınmaz (dünün hatırlatması gece yarısından sonra gelmez).

-- Tercihler ------------------------------------------------------------------------------------------------------

alter table public.notification_preferences
  add column if not exists task_lead_minutes smallint not null default 0,
  add column if not exists task_repeat boolean not null default false,
  add column if not exists task_repeat_minutes smallint not null default 15,
  add column if not exists day_close boolean not null default false,
  add column if not exists weekly_review boolean not null default false,
  add column if not exists weekly_review_time time not null default '20:00',
  add column if not exists water_reminder boolean not null default false,
  add column if not exists water_reminder_times time[] not null default '{11:00,15:00,19:00}',
  add column if not exists meal_reminder boolean not null default false,
  add column if not exists meal_breakfast_time time default '09:30',
  add column if not exists meal_lunch_time time default '13:00',
  add column if not exists meal_dinner_time time;

alter table public.notification_preferences
  add constraint notification_preferences_task_lead_check
    check (task_lead_minutes in (0, 5, 10, 15, 30, 60)),
  add constraint notification_preferences_task_repeat_minutes_check
    check (task_repeat_minutes in (10, 15, 30)),
  add constraint notification_preferences_water_times_check
    check (cardinality(water_reminder_times) between 1 and 6 and array_position(water_reminder_times, null) is null),
  add constraint notification_preferences_reminder_minute_check check (
    extract(second from weekly_review_time) = 0
    and (meal_breakfast_time is null or extract(second from meal_breakfast_time) = 0)
    and (meal_lunch_time is null or extract(second from meal_lunch_time) = 0)
    and (meal_dinner_time is null or extract(second from meal_dinner_time) = 0)
  );

-- Görev ve tekrar başına bildirim zamanı (null = üst düzeyin seçimi). Yalnız set_*_reminder_lead RPC'leri yazar;
-- görev yazma RPC'leri değişmez.
alter table public.tasks
  add column if not exists reminder_lead_minutes smallint;

alter table public.tasks
  add constraint tasks_reminder_lead_check
    check (reminder_lead_minutes is null or reminder_lead_minutes in (0, 5, 10, 15, 30, 60));

alter table public.task_recurrences
  add column if not exists reminder_lead_minutes smallint;

alter table public.task_recurrences
  add constraint task_recurrences_reminder_lead_check
    check (reminder_lead_minutes is null or reminder_lead_minutes in (0, 5, 10, 15, 30, 60));

-- Kuyruk türleri -------------------------------------------------------------------------------------------------

alter table app_private.push_deliveries
  drop constraint if exists push_deliveries_kind_check;

alter table app_private.push_deliveries
  add constraint push_deliveries_kind_check check (
    kind in (
      'task_due', 'streak_warning', 'daily_summary', 'test',
      'day_close', 'weekly_review', 'water_reminder', 'meal_reminder'
    )
  );

-- Kuyruğa ekleme (tick) ------------------------------------------------------------------------------------------

-- p_now anındaki vadesi gelen bildirimleri kuyruğa ekler; eklenen satır sayısını döner. İdempotent
-- (unique (subscription_id, dedupe_key)). Kurallar dosya başında.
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

  -- Görev: önceden (early). Başlangıç henüz gelmedi; hatırlatma anı geldi ve 30 dakikadan eski değil.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'task_due',
    'task_due:' || task.id::text || ':' || floor(extract(epoch from task.start_time))::bigint::text || ':early',
    task.id,
    slot.scheduled,
    least(task.start_time, slot.scheduled + interval '30 minutes'),
    jsonb_build_object(
      'taskId', task.id,
      'title', left(task.title, 120),
      'dueDate', task.due_date,
      'time', to_char(task.start_time at time zone prefs.timezone, 'HH24:MI'),
      'startAt', task.start_time,
      'phase', 'early',
      'lead', slot.lead
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  join public.tasks task
    on task.user_id = subscription.user_id
  left join public.task_recurrences rule
    on rule.id = task.recurrence_id
    and rule.user_id = task.user_id
  cross join lateral (
    select coalesce(task.reminder_lead_minutes, rule.reminder_lead_minutes, prefs.task_lead_minutes)::integer as lead
  ) choice
  cross join lateral (
    select choice.lead, task.start_time - make_interval(mins => choice.lead) as scheduled
  ) slot
  where prefs.task_reminders
    and slot.lead > 0
    and task.status in ('todo', 'in_progress')
    and task.start_time is not null
    and task.start_time > p_now
    and task.start_time <= p_now + interval '60 minutes'
    and slot.scheduled <= p_now
    and p_now < slot.scheduled + interval '30 minutes'
    and task.created_at < slot.scheduled
    and subscription.created_at <= slot.scheduled
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours((slot.scheduled at time zone prefs.timezone)::time, prefs.quiet_start, prefs.quiet_end)
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Görev: saatinde (start). Anahtar 20261111140000'deki görev saati anahtarıyla aynıdır.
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
      'time', to_char(task.start_time at time zone prefs.timezone, 'HH24:MI'),
      'startAt', task.start_time,
      'phase', 'start'
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  join public.tasks task
    on task.user_id = subscription.user_id
  left join public.task_recurrences rule
    on rule.id = task.recurrence_id
    and rule.user_id = task.user_id
  cross join lateral (
    select coalesce(task.reminder_lead_minutes, rule.reminder_lead_minutes, prefs.task_lead_minutes)::integer as lead
  ) choice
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
    and (
      choice.lead = 0
      or prefs.task_repeat
      or not exists (
        select 1
        from app_private.push_deliveries early
        where early.subscription_id = subscription.id
          and early.dedupe_key = 'task_due:' || task.id::text || ':' || floor(extract(epoch from task.start_time))::bigint::text || ':early'
          and (
            early.status in ('sent', 'sending')
            or (early.status = 'pending' and early.expires_at > p_now)
          )
      )
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Görev: bitene kadar (repeat). Başlangıçtan sonra her N dakikada, en çok 3 kez.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'task_due',
    'task_due:' || task.id::text || ':' || floor(extract(epoch from task.start_time))::bigint::text || ':r' || slot.n::text,
    task.id,
    slot.scheduled,
    slot.scheduled + make_interval(mins => least(prefs.task_repeat_minutes, 30)::integer),
    jsonb_build_object(
      'taskId', task.id,
      'title', left(task.title, 120),
      'dueDate', task.due_date,
      'time', to_char(task.start_time at time zone prefs.timezone, 'HH24:MI'),
      'startAt', task.start_time,
      'phase', 'repeat',
      'repeat', slot.n
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  join public.tasks task
    on task.user_id = subscription.user_id
  cross join lateral (
    select
      repeat_index.n,
      task.start_time + make_interval(mins => repeat_index.n * prefs.task_repeat_minutes::integer) as scheduled
    from generate_series(1, 3) as repeat_index(n)
  ) slot
  where prefs.task_reminders
    and prefs.task_repeat
    and task.status in ('todo', 'in_progress')
    and task.start_time is not null
    and task.start_time <= p_now
    and task.start_time > p_now - interval '2 hours'
    and slot.scheduled <= p_now
    and p_now < slot.scheduled + make_interval(mins => least(prefs.task_repeat_minutes, 30)::integer)
    and task.created_at < task.start_time
    and subscription.created_at <= task.start_time
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours((slot.scheduled at time zone prefs.timezone)::time, prefs.quiet_start, prefs.quiet_end)
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Akşam: günü kapat. Akşam saatinden sonraki 60 dakika içinde, bugünün saati gelmiş (ya da saatsiz) tekrarsız açık
  -- görevi varsa (Bugün ekranındaki "Günü kapat" panelinin seçili getireceği görevler) ve o gün seri uyarısı kuyruğa
  -- girmediyse.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'day_close',
    'day_close:' || local_day.today::text,
    null,
    local_day.scheduled,
    local_day.scheduled + interval '60 minutes',
    jsonb_build_object(
      'date', local_day.today,
      'open', day_open.open_count,
      'streak', case
        when prefs.streak_warning
          and not exists (
            select 1
            from public.tasks task
            where task.user_id = subscription.user_id
              and task.status = 'done'
              and task.due_date = local_day.today
          )
          then app_private.push_done_streak(subscription.user_id, local_day.today - 1)
        else 0
      end
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  cross join lateral (
    select
      (p_now at time zone prefs.timezone)::date as today,
      (((p_now at time zone prefs.timezone)::date + prefs.streak_warning_time) at time zone prefs.timezone) as scheduled
  ) local_day
  cross join lateral (
    select count(*)::integer as open_count
    from public.tasks task
    where task.user_id = subscription.user_id
      and task.due_date = local_day.today
      and task.status in ('todo', 'in_progress')
      and task.recurrence_id is null
      and (task.start_time is null or task.start_time <= local_day.scheduled)
  ) day_open
  where prefs.day_close
    and local_day.scheduled <= p_now
    and p_now < local_day.scheduled + interval '60 minutes'
    and day_open.open_count > 0
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours(prefs.streak_warning_time, prefs.quiet_start, prefs.quiet_end)
    )
    and not exists (
      select 1
      from app_private.push_deliveries evening
      where evening.subscription_id = subscription.id
        and evening.dedupe_key = 'streak_warning:' || local_day.today::text
        and evening.status <> 'skipped'
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Seri uyarısı: tercih saatinden sonraki 60 dakika içinde, bugün tamamlanan görev yok ve dün tamamlanan var; o gün
  -- günü kapat bildirimi kuyruğa girmediyse.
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
    and not exists (
      select 1
      from app_private.push_deliveries evening
      where evening.subscription_id = subscription.id
        and evening.dedupe_key = 'day_close:' || local_day.today::text
        and evening.status <> 'skipped'
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Sabah özeti: tercih saatinden sonraki 60 dakika içinde; o günün açık görev sayısı ve ilk işi (saatliler önce,
  -- sonra öncelik ve oluşturulma sırası). Açık görev yoksa gönderilmez. (20261111140000 ile aynı.)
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

  -- Haftalık değerlendirme: pazar (ISO 7), seçilen saatten sonraki 60 dakika içinde. Olgu: pazartesi–pazar biten görev.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'weekly_review',
    'weekly_review:' || local_day.today::text,
    null,
    local_day.scheduled,
    local_day.scheduled + interval '60 minutes',
    jsonb_build_object(
      'date', local_day.today,
      'weekStart', local_day.today - 6,
      'done', (
        select count(*)::integer
        from public.tasks task
        where task.user_id = subscription.user_id
          and task.status = 'done'
          and task.due_date between local_day.today - 6 and local_day.today
      )
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  cross join lateral (
    select
      (p_now at time zone prefs.timezone)::date as today,
      (((p_now at time zone prefs.timezone)::date + prefs.weekly_review_time) at time zone prefs.timezone) as scheduled
  ) local_day
  where prefs.weekly_review
    and extract(isodow from local_day.today) = 7
    and local_day.scheduled <= p_now
    and p_now < local_day.scheduled + interval '60 minutes'
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours(prefs.weekly_review_time, prefs.quiet_start, prefs.quiet_end)
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Su: seçilen her saatte, günün toplamı hedefin o saate düşen payından (i/N) azsa.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'water_reminder',
    'water_reminder:' || local_day.today::text || ':' || to_char(water_slot.at, 'HH24MI'),
    null,
    water_slot.scheduled,
    water_slot.scheduled + interval '60 minutes',
    jsonb_build_object(
      'date', local_day.today,
      'time', to_char(water_slot.at, 'HH24:MI'),
      'threshold', water_slot.threshold
    )
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  cross join lateral (
    select (p_now at time zone prefs.timezone)::date as today
  ) local_day
  cross join lateral (
    select coalesce(
      (select profile.water_ml_target from public.nutrition_profiles profile where profile.user_id = subscription.user_id),
      2000
    ) as target
  ) goal
  cross join lateral (
    select
      ordered.at,
      ((local_day.today + ordered.at) at time zone prefs.timezone) as scheduled,
      ceil(goal.target::numeric * ordered.position / ordered.slots)::integer as threshold
    from (
      select
        times.at,
        row_number() over (order by times.at) as position,
        count(*) over () as slots
      from unnest(prefs.water_reminder_times) as times(at)
    ) ordered
  ) water_slot
  where prefs.water_reminder
    and water_slot.scheduled <= p_now
    and p_now < water_slot.scheduled + interval '60 minutes'
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours(water_slot.at, prefs.quiet_start, prefs.quiet_end)
    )
    and (
      select coalesce(sum(water.amount_ml), 0)
      from public.water_logs water
      where water.user_id = subscription.user_id
        and water.logged_on = local_day.today
    ) < water_slot.threshold
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  -- Öğün: seçilen öğün saatinde, o gün o öğün girilmediyse.
  insert into app_private.push_deliveries (
    subscription_id, user_id, kind, dedupe_key, task_id, scheduled_for, expires_at, facts
  )
  select
    subscription.id,
    subscription.user_id,
    'meal_reminder',
    'meal_reminder:' || local_day.today::text || ':' || meal_slot.meal,
    null,
    meal_slot.scheduled,
    meal_slot.scheduled + interval '60 minutes',
    jsonb_build_object('date', local_day.today, 'meal', meal_slot.meal)
  from public.push_subscriptions subscription
  join public.notification_preferences prefs
    on prefs.user_id = subscription.user_id
  cross join lateral (
    select (p_now at time zone prefs.timezone)::date as today
  ) local_day
  cross join lateral (
    select
      slots.meal,
      slots.at,
      ((local_day.today + slots.at) at time zone prefs.timezone) as scheduled
    from (
      values
        ('breakfast', prefs.meal_breakfast_time),
        ('lunch', prefs.meal_lunch_time),
        ('dinner', prefs.meal_dinner_time)
    ) as slots(meal, at)
    where slots.at is not null
  ) meal_slot
  where prefs.meal_reminder
    and meal_slot.scheduled <= p_now
    and p_now < meal_slot.scheduled + interval '60 minutes'
    and not (
      prefs.quiet_hours
      and app_private.in_quiet_hours(meal_slot.at, prefs.quiet_start, prefs.quiet_end)
    )
    and not exists (
      select 1
      from public.meal_entries entry
      where entry.user_id = subscription.user_id
        and entry.eaten_on = local_day.today
        and entry.meal = meal_slot.meal
    )
  on conflict (subscription_id, dedupe_key) do nothing;

  get diagnostics added = row_count;
  total := total + added;

  return total;
end;
$$;

revoke all on function app_private.push_enqueue_due(timestamptz) from public, anon, authenticated, service_role;

-- Gönderici kapısı: geçerliliğini yitiren işleri atlama kuralları genişler (gövdenin geri kalanı 20261111140000 ile
-- aynı). Atlanan: tür (ya da öğün) kapatıldı; görev kapandı ya da başlangıcı değişti, "bitene kadar" kapatıldı; seri o
-- gün korundu; günü kapatacak açık görev kalmadı; su payı tamamlandı; öğün girildi.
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
            when 'task_due' then
              prefs.task_reminders
              and (coalesce(delivery.facts ->> 'phase', 'start') <> 'repeat' or prefs.task_repeat)
            when 'streak_warning' then prefs.streak_warning
            when 'daily_summary' then prefs.daily_summary
            when 'day_close' then prefs.day_close
            when 'weekly_review' then prefs.weekly_review
            when 'water_reminder' then prefs.water_reminder
            when 'meal_reminder' then
              prefs.meal_reminder
              and case delivery.facts ->> 'meal'
                when 'breakfast' then prefs.meal_breakfast_time is not null
                when 'lunch' then prefs.meal_lunch_time is not null
                when 'dinner' then prefs.meal_dinner_time is not null
                else false
              end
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
            and task.start_time = coalesce((delivery.facts ->> 'startAt')::timestamptz, delivery.scheduled_for)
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
      or (
        delivery.kind = 'day_close'
        and not exists (
          select 1
          from public.tasks task
          where task.user_id = delivery.user_id
            and task.due_date = (delivery.facts ->> 'date')::date
            and task.status in ('todo', 'in_progress')
            and task.recurrence_id is null
            and (task.start_time is null or task.start_time <= delivery.scheduled_for)
        )
      )
      or (
        delivery.kind = 'water_reminder'
        and (
          select coalesce(sum(water.amount_ml), 0)
          from public.water_logs water
          where water.user_id = delivery.user_id
            and water.logged_on = (delivery.facts ->> 'date')::date
        ) >= coalesce((delivery.facts ->> 'threshold')::integer, 0)
      )
      or (
        delivery.kind = 'meal_reminder'
        and exists (
          select 1
          from public.meal_entries entry
          where entry.user_id = delivery.user_id
            and entry.eaten_on = (delivery.facts ->> 'date')::date
            and entry.meal = delivery.facts ->> 'meal'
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

revoke all on function app_push.claim_deliveries(text, integer) from public, anon, authenticated, service_role;
grant execute on function app_push.claim_deliveries(text, integer) to anon;

-- Kullanıcı RPC'leri (app_private security definer gövde + public security invoker wrapper) -----------------------

-- Bütün bildirim tercihleri (eski üç tür + yeni seçenekler); satır yoksa varsayılanlarla açılır.
create or replace function app_private.get_notification_settings()
returns table (
  task_reminders boolean,
  task_lead_minutes smallint,
  task_repeat boolean,
  task_repeat_minutes smallint,
  streak_warning boolean,
  day_close boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  weekly_review boolean,
  weekly_review_time time,
  water_reminder boolean,
  water_reminder_times time[],
  meal_reminder boolean,
  meal_breakfast_time time,
  meal_lunch_time time,
  meal_dinner_time time,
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
    raise exception 'get_notification_settings requires an authenticated user' using errcode = '42501';
  end if;

  insert into public.notification_preferences (user_id)
  values (current_user_id)
  on conflict (user_id) do nothing;

  return query
  select
    prefs.task_reminders,
    prefs.task_lead_minutes,
    prefs.task_repeat,
    prefs.task_repeat_minutes,
    prefs.streak_warning,
    prefs.day_close,
    prefs.streak_warning_time,
    prefs.daily_summary,
    prefs.daily_summary_time,
    prefs.weekly_review,
    prefs.weekly_review_time,
    prefs.water_reminder,
    prefs.water_reminder_times,
    prefs.meal_reminder,
    prefs.meal_breakfast_time,
    prefs.meal_lunch_time,
    prefs.meal_dinner_time,
    prefs.quiet_hours,
    prefs.quiet_start,
    prefs.quiet_end,
    prefs.timezone
  from public.notification_preferences prefs
  where prefs.user_id = current_user_id;
end;
$$;

-- Bütün bildirim tercihlerini yazar ve güncel satırı döner. Saatler dakikaya yuvarlanır; su saatleri tekilleşir ve
-- sıralanır (1-6 saat). Öğün saati null ise o öğün kapalıdır. Akşam saati (streak_warning_time) seri uyarısı ile
-- günü kapat bildiriminin ortak saatidir. Saat dilimi sabit kalır.
create or replace function app_private.save_notification_settings(
  p_task_reminders boolean,
  p_task_lead_minutes integer,
  p_task_repeat boolean,
  p_task_repeat_minutes integer,
  p_streak_warning boolean,
  p_day_close boolean,
  p_streak_warning_time time,
  p_daily_summary boolean,
  p_daily_summary_time time,
  p_weekly_review boolean,
  p_weekly_review_time time,
  p_water_reminder boolean,
  p_water_reminder_times time[],
  p_meal_reminder boolean,
  p_meal_breakfast_time time,
  p_meal_lunch_time time,
  p_meal_dinner_time time,
  p_quiet_hours boolean,
  p_quiet_start time,
  p_quiet_end time
)
returns table (
  task_reminders boolean,
  task_lead_minutes smallint,
  task_repeat boolean,
  task_repeat_minutes smallint,
  streak_warning boolean,
  day_close boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  weekly_review boolean,
  weekly_review_time time,
  water_reminder boolean,
  water_reminder_times time[],
  meal_reminder boolean,
  meal_breakfast_time time,
  meal_lunch_time time,
  meal_dinner_time time,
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
  clean_water_times time[];
begin
  if current_user_id is null then
    raise exception 'save_notification_settings requires an authenticated user' using errcode = '42501';
  end if;

  if p_task_reminders is null
    or p_task_lead_minutes is null
    or p_task_repeat is null
    or p_task_repeat_minutes is null
    or p_streak_warning is null
    or p_day_close is null
    or p_streak_warning_time is null
    or p_daily_summary is null
    or p_daily_summary_time is null
    or p_weekly_review is null
    or p_weekly_review_time is null
    or p_water_reminder is null
    or p_water_reminder_times is null
    or p_meal_reminder is null
    or p_quiet_hours is null
    or p_quiet_start is null
    or p_quiet_end is null then
    raise exception 'Notification settings are incomplete' using errcode = '22023';
  end if;

  if p_task_lead_minutes not in (0, 5, 10, 15, 30, 60) then
    raise exception 'Invalid task reminder lead time' using errcode = '22023';
  end if;

  if p_task_repeat_minutes not in (10, 15, 30) then
    raise exception 'Invalid task repeat interval' using errcode = '22023';
  end if;

  if array_position(p_water_reminder_times, null) is not null then
    raise exception 'Water reminder times must not be empty' using errcode = '22023';
  end if;

  select array_agg(distinct date_trunc('minute', '2000-01-01'::date + times.at)::time order by date_trunc('minute', '2000-01-01'::date + times.at)::time)
  into clean_water_times
  from unnest(p_water_reminder_times) as times(at);

  if coalesce(cardinality(clean_water_times), 0) not between 1 and 6 then
    raise exception 'Water reminders need between 1 and 6 times' using errcode = '22023';
  end if;

  insert into public.notification_preferences as prefs (
    user_id,
    task_reminders,
    task_lead_minutes,
    task_repeat,
    task_repeat_minutes,
    streak_warning,
    day_close,
    streak_warning_time,
    daily_summary,
    daily_summary_time,
    weekly_review,
    weekly_review_time,
    water_reminder,
    water_reminder_times,
    meal_reminder,
    meal_breakfast_time,
    meal_lunch_time,
    meal_dinner_time,
    quiet_hours,
    quiet_start,
    quiet_end
  )
  values (
    current_user_id,
    p_task_reminders,
    p_task_lead_minutes::smallint,
    p_task_repeat,
    p_task_repeat_minutes::smallint,
    p_streak_warning,
    p_day_close,
    date_trunc('minute', '2000-01-01'::date + p_streak_warning_time)::time,
    p_daily_summary,
    date_trunc('minute', '2000-01-01'::date + p_daily_summary_time)::time,
    p_weekly_review,
    date_trunc('minute', '2000-01-01'::date + p_weekly_review_time)::time,
    p_water_reminder,
    clean_water_times,
    p_meal_reminder,
    date_trunc('minute', '2000-01-01'::date + p_meal_breakfast_time)::time,
    date_trunc('minute', '2000-01-01'::date + p_meal_lunch_time)::time,
    date_trunc('minute', '2000-01-01'::date + p_meal_dinner_time)::time,
    p_quiet_hours,
    date_trunc('minute', '2000-01-01'::date + p_quiet_start)::time,
    date_trunc('minute', '2000-01-01'::date + p_quiet_end)::time
  )
  on conflict (user_id) do update
  set
    task_reminders = excluded.task_reminders,
    task_lead_minutes = excluded.task_lead_minutes,
    task_repeat = excluded.task_repeat,
    task_repeat_minutes = excluded.task_repeat_minutes,
    streak_warning = excluded.streak_warning,
    day_close = excluded.day_close,
    streak_warning_time = excluded.streak_warning_time,
    daily_summary = excluded.daily_summary,
    daily_summary_time = excluded.daily_summary_time,
    weekly_review = excluded.weekly_review,
    weekly_review_time = excluded.weekly_review_time,
    water_reminder = excluded.water_reminder,
    water_reminder_times = excluded.water_reminder_times,
    meal_reminder = excluded.meal_reminder,
    meal_breakfast_time = excluded.meal_breakfast_time,
    meal_lunch_time = excluded.meal_lunch_time,
    meal_dinner_time = excluded.meal_dinner_time,
    quiet_hours = excluded.quiet_hours,
    quiet_start = excluded.quiet_start,
    quiet_end = excluded.quiet_end;

  return query
  select * from app_private.get_notification_settings();
end;
$$;

-- Görev formunun hatırlatma bölümü: görev bildirimleri bu hesapta etkin mi (tür açık ve en az bir cihaz kayıtlı),
-- genel zaman ve (verildiyse) görevin ve tekrarının kendi seçimi. Görev ya da tekrar bulunamazsa seçimleri null döner.
create or replace function app_private.get_task_reminder_settings(p_task_id uuid, p_recurrence_id uuid)
returns table (
  active boolean,
  default_lead smallint,
  task_lead smallint,
  series_lead smallint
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
    raise exception 'get_task_reminder_settings requires an authenticated user' using errcode = '42501';
  end if;

  return query
  select
    coalesce(prefs.task_reminders, false)
      and exists (
        select 1
        from public.push_subscriptions subscription
        where subscription.user_id = current_user_id
      ),
    coalesce(prefs.task_lead_minutes, 0::smallint),
    task.reminder_lead_minutes,
    rule.reminder_lead_minutes
  from (select current_user_id as user_id) base
  left join public.notification_preferences prefs
    on prefs.user_id = base.user_id
  left join public.tasks task
    on task.id = p_task_id
    and task.user_id = base.user_id
    and task.status <> 'archived'
  left join public.task_recurrences rule
    on rule.id = coalesce(task.recurrence_id, p_recurrence_id)
    and rule.user_id = base.user_id;
end;
$$;

-- Görevin kendi bildirim zamanı (null = tekrarın ya da genel ayarın seçimi). Silinmiş ya da başkasının görevi P0002.
create or replace function app_private.set_task_reminder_lead(p_task_id uuid, p_lead_minutes integer)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'set_task_reminder_lead requires an authenticated user' using errcode = '42501';
  end if;

  if p_lead_minutes is not null and p_lead_minutes not in (0, 5, 10, 15, 30, 60) then
    raise exception 'Invalid task reminder lead time' using errcode = '22023';
  end if;

  update public.tasks task
  set reminder_lead_minutes = p_lead_minutes::smallint
  where task.id = p_task_id
    and task.user_id = current_user_id
    and task.status <> 'archived';

  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Tekrarın bildirim zamanı: kendi seçimi olmayan bütün örneklere uygulanır (null = genel ayar). Başkasının kuralı P0002.
create or replace function app_private.set_recurrence_reminder_lead(p_recurrence_id uuid, p_lead_minutes integer)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'set_recurrence_reminder_lead requires an authenticated user' using errcode = '42501';
  end if;

  if p_lead_minutes is not null and p_lead_minutes not in (0, 5, 10, 15, 30, 60) then
    raise exception 'Invalid task reminder lead time' using errcode = '22023';
  end if;

  update public.task_recurrences rule
  set reminder_lead_minutes = p_lead_minutes::smallint
  where rule.id = p_recurrence_id
    and rule.user_id = current_user_id;

  if not found then
    raise exception 'Recurrence not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function app_private.get_notification_settings() from public, anon;
revoke all on function app_private.save_notification_settings(boolean, integer, boolean, integer, boolean, boolean, time, boolean, time, boolean, time, boolean, time[], boolean, time, time, time, boolean, time, time) from public, anon;
revoke all on function app_private.get_task_reminder_settings(uuid, uuid) from public, anon;
revoke all on function app_private.set_task_reminder_lead(uuid, integer) from public, anon;
revoke all on function app_private.set_recurrence_reminder_lead(uuid, integer) from public, anon;

grant execute on function app_private.get_notification_settings() to authenticated;
grant execute on function app_private.save_notification_settings(boolean, integer, boolean, integer, boolean, boolean, time, boolean, time, boolean, time, boolean, time[], boolean, time, time, time, boolean, time, time) to authenticated;
grant execute on function app_private.get_task_reminder_settings(uuid, uuid) to authenticated;
grant execute on function app_private.set_task_reminder_lead(uuid, integer) to authenticated;
grant execute on function app_private.set_recurrence_reminder_lead(uuid, integer) to authenticated;

create or replace function public.get_notification_settings()
returns table (
  task_reminders boolean,
  task_lead_minutes smallint,
  task_repeat boolean,
  task_repeat_minutes smallint,
  streak_warning boolean,
  day_close boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  weekly_review boolean,
  weekly_review_time time,
  water_reminder boolean,
  water_reminder_times time[],
  meal_reminder boolean,
  meal_breakfast_time time,
  meal_lunch_time time,
  meal_dinner_time time,
  quiet_hours boolean,
  quiet_start time,
  quiet_end time,
  timezone text
)
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.get_notification_settings();
$$;

create or replace function public.save_notification_settings(
  p_task_reminders boolean,
  p_task_lead_minutes integer,
  p_task_repeat boolean,
  p_task_repeat_minutes integer,
  p_streak_warning boolean,
  p_day_close boolean,
  p_streak_warning_time time,
  p_daily_summary boolean,
  p_daily_summary_time time,
  p_weekly_review boolean,
  p_weekly_review_time time,
  p_water_reminder boolean,
  p_water_reminder_times time[],
  p_meal_reminder boolean,
  p_meal_breakfast_time time,
  p_meal_lunch_time time,
  p_meal_dinner_time time,
  p_quiet_hours boolean,
  p_quiet_start time,
  p_quiet_end time
)
returns table (
  task_reminders boolean,
  task_lead_minutes smallint,
  task_repeat boolean,
  task_repeat_minutes smallint,
  streak_warning boolean,
  day_close boolean,
  streak_warning_time time,
  daily_summary boolean,
  daily_summary_time time,
  weekly_review boolean,
  weekly_review_time time,
  water_reminder boolean,
  water_reminder_times time[],
  meal_reminder boolean,
  meal_breakfast_time time,
  meal_lunch_time time,
  meal_dinner_time time,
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
  from app_private.save_notification_settings(
    p_task_reminders,
    p_task_lead_minutes,
    p_task_repeat,
    p_task_repeat_minutes,
    p_streak_warning,
    p_day_close,
    p_streak_warning_time,
    p_daily_summary,
    p_daily_summary_time,
    p_weekly_review,
    p_weekly_review_time,
    p_water_reminder,
    p_water_reminder_times,
    p_meal_reminder,
    p_meal_breakfast_time,
    p_meal_lunch_time,
    p_meal_dinner_time,
    p_quiet_hours,
    p_quiet_start,
    p_quiet_end
  );
$$;

create or replace function public.get_task_reminder_settings(p_task_id uuid default null, p_recurrence_id uuid default null)
returns table (
  active boolean,
  default_lead smallint,
  task_lead smallint,
  series_lead smallint
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.get_task_reminder_settings(p_task_id, p_recurrence_id);
$$;

create or replace function public.set_task_reminder_lead(p_task_id uuid, p_lead_minutes integer)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.set_task_reminder_lead(p_task_id, p_lead_minutes);
$$;

create or replace function public.set_recurrence_reminder_lead(p_recurrence_id uuid, p_lead_minutes integer)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.set_recurrence_reminder_lead(p_recurrence_id, p_lead_minutes);
$$;

revoke all on function public.get_notification_settings() from public, anon;
revoke all on function public.save_notification_settings(boolean, integer, boolean, integer, boolean, boolean, time, boolean, time, boolean, time, boolean, time[], boolean, time, time, time, boolean, time, time) from public, anon;
revoke all on function public.get_task_reminder_settings(uuid, uuid) from public, anon;
revoke all on function public.set_task_reminder_lead(uuid, integer) from public, anon;
revoke all on function public.set_recurrence_reminder_lead(uuid, integer) from public, anon;

grant execute on function public.get_notification_settings() to authenticated;
grant execute on function public.save_notification_settings(boolean, integer, boolean, integer, boolean, boolean, time, boolean, time, boolean, time, boolean, time[], boolean, time, time, time, boolean, time, time) to authenticated;
grant execute on function public.get_task_reminder_settings(uuid, uuid) to authenticated;
grant execute on function public.set_task_reminder_lead(uuid, integer) to authenticated;
grant execute on function public.set_recurrence_reminder_lead(uuid, integer) to authenticated;
