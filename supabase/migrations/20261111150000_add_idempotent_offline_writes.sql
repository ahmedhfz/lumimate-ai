-- Çevrimdışı yazma kuyruğu (web) için idempotent yazma yolları.
--
-- Web, internet yokken görev eklemeyi ve su eklemeyi cihazda sıraya alır, bağlantı gelince gönderir. Cevap yolda
-- kaybolup istek yeniden denenirse eski RPC'ler (create_task_with_label, add_water_log) ikinci bir kayıt üretir. Bu
-- migration, satırın kimliğini istemcinin ürettiği UUID olarak alan yeni adlı RPC'ler ekler:
-- - Aynı kullanıcı aynı kimlikle yeniden çağırırsa hiçbir şey değişmez, mevcut kayıt döner (tek kayıt).
-- - Kimlik başka bir kullanıcının satırındaysa istek reddedilir (23505); o satır okunmaz ve değişmez.
-- - Gövdeler app_private'ta security definer, public'te security invoker wrapper'dır (mevcut desen); yalnız
--   authenticated çalıştırabilir.
--
-- Mevcut RPC'lerin imzası ve gövdesi değişmez: mobil ve AI araçları onları kullanmaya devam eder. Tamamlama
-- (set_task_completion) hedef durumu taşıdığı için zaten idempotenttir; su kaydı silme (delete_water_log) olmayan
-- kayıtta P0002 döner ve istemci bunu başarı sayar.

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
declare
  current_user_id uuid := auth.uid();
  existing_owner uuid;
  task_label_id uuid;
  raw_category text := coalesce(nullif(trim(p_category), ''), 'İş');
  clean_category text;
  clean_color text := coalesce(nullif(trim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(trim(p_priority), ''), 'medium');
begin
  if current_user_id is null then
    raise exception 'create_task_with_id requires an authenticated user' using errcode = '42501';
  end if;

  if p_task_id is null then
    raise exception 'Task id is required' using errcode = '22023';
  end if;

  -- Aynı kullanıcının aynı kimlikli eşzamanlı istekleri (ör. sayfa yenilenip kuyruk yeniden gönderdi) sıraya girer.
  perform app_private.lock_user_progress(current_user_id);

  select task.user_id
  into existing_owner
  from public.tasks task
  where task.id = p_task_id;

  if found then
    if existing_owner = current_user_id then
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
  values (current_user_id, clean_category, clean_color)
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
    current_user_id,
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
  values (current_user_id, p_task_id, task_label_id);

  return p_task_id;
end;
$$;

create or replace function app_private.add_water_log_with_id(p_log_id uuid, p_logged_on date, p_amount_ml integer)
returns public.water_logs
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := app_private.nutrition_require_user();
  saved_log public.water_logs;
begin
  if p_log_id is null then
    raise exception 'Water log id is required' using errcode = '22023';
  end if;

  select *
  into saved_log
  from public.water_logs water
  where water.id = p_log_id;

  if found then
    if saved_log.user_id = current_user_id then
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
  values (p_log_id, current_user_id, p_logged_on, p_amount_ml)
  on conflict (id) do nothing
  returning * into saved_log;

  if not found then
    -- Aynı kimlik bu arada yazıldı: kendi satırıysa yeniden deneme sayılır.
    select *
    into saved_log
    from public.water_logs water
    where water.id = p_log_id;

    if found and saved_log.user_id = current_user_id then
      return saved_log;
    end if;

    raise exception 'Water log id is already in use' using errcode = '23505';
  end if;

  return saved_log;
end;
$$;

revoke all on function app_private.create_task_with_id(uuid, text, text, text, text, text, date, time, time) from public, anon;
revoke all on function app_private.add_water_log_with_id(uuid, date, integer) from public, anon;

grant execute on function app_private.create_task_with_id(uuid, text, text, text, text, text, date, time, time) to authenticated;
grant execute on function app_private.add_water_log_with_id(uuid, date, integer) to authenticated;

create or replace function public.create_task_with_id(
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
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.create_task_with_id(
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
$$;

create or replace function public.add_water_log_with_id(p_log_id uuid, p_logged_on date, p_amount_ml integer)
returns public.water_logs
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.add_water_log_with_id(p_log_id, p_logged_on, p_amount_ml);
$$;

revoke all on function public.create_task_with_id(uuid, text, text, text, text, text, date, time, time) from public, anon;
revoke all on function public.add_water_log_with_id(uuid, date, integer) from public, anon;

grant execute on function public.create_task_with_id(uuid, text, text, text, text, text, date, time, time) to authenticated;
grant execute on function public.add_water_log_with_id(uuid, date, integer) to authenticated;
