-- Tekrarlayan görevler (ilk sürüm): kural tablosu ve önceden üretilen görev örnekleri.
--
-- Model: her kural (public.task_recurrences) bir tekrar kuralı ve görev şablonu taşır. Örnekler gerçek public.tasks
-- satırı olarak üretilir (source = 'recurring', recurrence_id + occurrence_date). Seri, XP, haftalık sayılar,
-- Plan/Gün Akışı, AI bağlamı ve mobil örnekleri normal görev gibi görür; tamamlama/silme/erteleme mevcut görev
-- RPC'leriyle yapılır ve yalnız o satırı etkiler.
--
-- Kurallar:
-- - Tekrar türleri: daily (her gün), weekdays (hafta içi), weekly (seçilen ISO günleri, 1 = Pazartesi),
--   monthly (ayın aynı günü). Ayda olmayan gün (29–31) o ayın son gününe düşer: 31 → 28/29 Şubat, 30 Nisan.
-- - Kural yerel saat + saat dilimi olarak saklanır (timezone şimdilik hep 'Europe/Istanbul'); UTC'ye çevirme örnek
--   üretilirken yapılır.
-- - Üretim her zaman kuralın saat dilimindeki "bugün"den ileriye ve en fazla bugün + 92 güne kadardır. Geçmiş günler
--   için sonradan örnek üretilmez; kaçan örnek birikmez (yapılmayan gün açık kalır, ertesi gün yenisi gelir).
-- - (recurrence_id, occurrence_date) tekildir: üretim idempotenttir; arşivlenen (silinen) ya da başka güne ertelenen
--   örnek o gün için yeniden üretilmez.
-- - "Dokunulmamış" örnek: açık (todo), ertelenmemiş (due_date = occurrence_date) ve başlık, açıklama, öncelik,
--   saatler ve etiketi kuralın şablonundan üretilen değerlerle aynı olan örnektir. Ayrı bayrak tutulmaz; mevcut görev
--   RPC'leri değişmez.
-- - Kural güncellenince bugünden itibaren dokunulmamış örnekler yeni şablona çekilir; yeni kurala uymayanlar yarından
--   itibaren kaldırılır (bugünün görevi silinmez). Tekrarı durdurmak yarından itibaren dokunulmamış örnekleri
--   kaldırır; geçmiş, bugün, tamamlanan ve elle değiştirilen örnekler kalır.
-- - Yazmalar yalnız RPC'lerden geçer (app_private security definer gövde + public security invoker wrapper);
--   aynı kullanıcının tekrar ve görev yazmaları app_private.lock_user_progress kilidiyle sıralanır.
-- - app_private.generate_recurring_tasks_for_all_users bütün kullanıcılar için örnek üretir ve yalnız veritabanı
--   sahibi (ileride pg_cron) çalıştırabilir. Zamanlama bu migration'da kurulmaz.

create table if not exists public.task_recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('daily', 'weekdays', 'weekly', 'monthly')),
  weekdays smallint[],
  month_day smallint check (month_day between 1 and 31),
  starts_on date not null,
  ends_on date,
  timezone text not null default 'Europe/Istanbul' check (btrim(timezone) <> ''),
  title text not null check (btrim(title) <> ''),
  description text,
  category text not null check (btrim(category) <> ''),
  color text not null check (btrim(color) <> ''),
  priority text not null check (priority in ('low', 'medium', 'high', 'urgent')),
  start_time time,
  end_time time,
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  constraint task_recurrences_rule_shape_check check (
    (kind = 'weekly') = (weekdays is not null)
    and (kind = 'monthly') = (month_day is not null)
  ),
  constraint task_recurrences_weekdays_check check (
    weekdays is null
    or (
      cardinality(weekdays) between 1 and 7
      and weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
    )
  ),
  constraint task_recurrences_ends_on_check check (ends_on is null or ends_on >= starts_on),
  constraint task_recurrences_time_check check (end_time is null or start_time is null or end_time >= start_time)
);

create index if not exists task_recurrences_user_idx
  on public.task_recurrences (user_id);

drop trigger if exists set_task_recurrences_updated_at on public.task_recurrences;
create trigger set_task_recurrences_updated_at
before update on public.task_recurrences
for each row execute function public.set_updated_at();

alter table public.task_recurrences enable row level security;

-- Yeni tablo anon/authenticated için yetkisiz doğar; authenticated yalnız kendi kurallarını okur.
revoke all on public.task_recurrences from public, anon, authenticated;
grant select on public.task_recurrences to authenticated;

drop policy if exists "task_recurrences_select_own" on public.task_recurrences;
create policy "task_recurrences_select_own"
on public.task_recurrences
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Örnek bağı. Kural silinirse (yalnız profil silinince olur) görevler normal göreve döner.
alter table public.tasks
  add column if not exists recurrence_id uuid,
  add column if not exists occurrence_date date;

alter table public.tasks
  add constraint tasks_recurrence_id_user_id_fkey
    foreign key (recurrence_id, user_id)
    references public.task_recurrences (id, user_id)
    on delete set null (recurrence_id),
  add constraint tasks_recurrence_occurrence_check
    check (recurrence_id is null or occurrence_date is not null);

create unique index if not exists tasks_recurrence_occurrence_key
  on public.tasks (recurrence_id, occurrence_date)
  where recurrence_id is not null;

-- Saf kural yardımcıları: tarih eşleşmesi ve aralıktaki örnek günleri.

create or replace function app_private.recurrence_matches_day(
  p_kind text,
  p_weekdays smallint[],
  p_month_day smallint,
  p_day date
)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(
    case p_kind
      when 'daily' then true
      when 'weekdays' then extract(isodow from p_day) between 1 and 5
      when 'weekly' then extract(isodow from p_day)::smallint = any (p_weekdays)
      -- Ayda olmayan gün ayın son gününe düşer (31 → 30 Nisan, 28/29 Şubat).
      when 'monthly' then extract(day from p_day)::integer = least(
        p_month_day::integer,
        extract(day from (date_trunc('month', p_day::timestamp) + interval '1 month - 1 day'))::integer
      )
      else false
    end,
    false
  );
$$;

create or replace function app_private.recurrence_occurrence_dates(
  p_kind text,
  p_weekdays smallint[],
  p_month_day smallint,
  p_starts_on date,
  p_ends_on date,
  p_from date,
  p_to date
)
returns setof date
language sql
immutable
set search_path = pg_catalog, app_private
as $$
  select bounds.first_day + day_offset
  from (
    select
      greatest(p_from, p_starts_on) as first_day,
      least(p_to, coalesce(p_ends_on, p_to)) as last_day
  ) bounds
  cross join lateral generate_series(0, bounds.last_day - bounds.first_day) as day_offset
  where app_private.recurrence_matches_day(p_kind, p_weekdays, p_month_day, bounds.first_day + day_offset)
  order by 1;
$$;

-- Örnek, kuralın şablonundan üretildiği hâlde mi (açık, ertelenmemiş, alanları değişmemiş)?
create or replace function app_private.recurrence_task_untouched(
  p_task public.tasks,
  p_rule public.task_recurrences
)
returns boolean
language sql
stable
set search_path = pg_catalog, public
as $$
  select coalesce(
    p_task.recurrence_id = p_rule.id
    and p_task.user_id = p_rule.user_id
    and p_task.status = 'todo'
    and p_task.due_date = p_task.occurrence_date
    and p_task.title = p_rule.title
    and p_task.description is not distinct from p_rule.description
    and p_task.priority = p_rule.priority
    and p_task.start_time is not distinct from (
      case
        when p_rule.start_time is not null
          then (p_task.occurrence_date + p_rule.start_time) at time zone p_rule.timezone
      end
    )
    and p_task.end_time is not distinct from (
      case
        when p_rule.end_time is not null
          then (p_task.occurrence_date + p_rule.end_time) at time zone p_rule.timezone
      end
    )
    and coalesce((
      select lower(label.name)
      from public.task_label_links link
      join public.task_labels label
        on label.id = link.label_id
        and label.user_id = link.user_id
      where link.task_id = p_task.id
        and link.user_id = p_task.user_id
      order by link.created_at, link.label_id
      limit 1
    ), '') = lower(p_rule.category),
    false
  );
$$;

-- Girdi doğrulaması (create/update ortak). Hatalar 22023 (invalid_parameter_value).
create or replace function app_private.check_recurrence_input(
  p_title text,
  p_priority text,
  p_kind text,
  p_month_day integer,
  p_start_time time,
  p_end_time time
)
returns void
language plpgsql
immutable
set search_path = pg_catalog
as $$
begin
  if nullif(btrim(coalesce(p_title, '')), '') is null then
    raise exception 'Task title is required' using errcode = '22023';
  end if;

  if p_priority is null or p_priority not in ('low', 'medium', 'high', 'urgent') then
    raise exception 'Invalid task priority' using errcode = '22023';
  end if;

  if p_kind is null or p_kind not in ('daily', 'weekdays', 'weekly', 'monthly') then
    raise exception 'Invalid recurrence kind' using errcode = '22023';
  end if;

  if p_kind = 'monthly' and (p_month_day is null or p_month_day not between 1 and 31) then
    raise exception 'Monthly recurrence needs a day between 1 and 31' using errcode = '22023';
  end if;

  if p_start_time is not null and p_end_time is not null and p_end_time < p_start_time then
    raise exception 'Task end time must not be before its start time' using errcode = '22023';
  end if;
end;
$$;

create or replace function app_private.clean_recurrence_weekdays(p_kind text, p_weekdays integer[])
returns smallint[]
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  cleaned smallint[];
begin
  if p_kind is distinct from 'weekly' then
    return null;
  end if;

  if p_weekdays is null
    or cardinality(p_weekdays) = 0
    or exists (
      select 1
      from unnest(p_weekdays) as input(weekday)
      where input.weekday is null or input.weekday not between 1 and 7
    ) then
    raise exception 'Weekly recurrence needs weekdays between 1 and 7' using errcode = '22023';
  end if;

  select array_agg(distinct input.weekday::smallint order by input.weekday::smallint)
  into cleaned
  from unnest(p_weekdays) as input(weekday);

  return cleaned;
end;
$$;

-- Bir kuralın örneklerini [p_from, p_to] içinde üretir; geçmişe ve bugün + 92 günden ileriye üretmez.
-- Var olan (arşivlenmiş ya da ertelenmiş dahil) örnek atlanır. Eklenen örnek sayısını döner.
create or replace function app_private.generate_recurrence_tasks(
  p_rule public.task_recurrences,
  p_from date,
  p_to date
)
returns integer
language plpgsql
set search_path = pg_catalog, public, app_private
as $$
declare
  local_today date;
  first_day date;
  last_day date;
  task_label_id uuid;
  inserted_count integer := 0;
begin
  if p_rule.id is null or p_rule.stopped_at is not null or p_from is null or p_to is null then
    return 0;
  end if;

  local_today := (now() at time zone p_rule.timezone)::date;
  first_day := greatest(p_from, local_today, p_rule.starts_on);
  last_day := least(p_to, local_today + 92, coalesce(p_rule.ends_on, p_to));

  if last_day < first_day then
    return 0;
  end if;

  -- Etiket rengi kullanıcının son seçimidir; arka plan üretimi rengi ezmez, etiket yoksa şablon rengiyle açar.
  insert into public.task_labels (user_id, name, color)
  values (p_rule.user_id, p_rule.category, p_rule.color)
  on conflict (user_id, lower(name)) do nothing;

  select label.id
  into task_label_id
  from public.task_labels label
  where label.user_id = p_rule.user_id
    and lower(label.name) = lower(p_rule.category);

  with inserted as (
    insert into public.tasks (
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
      source,
      recurrence_id,
      occurrence_date
    )
    select
      p_rule.user_id,
      p_rule.title,
      p_rule.description,
      'todo',
      p_rule.priority,
      occurrence.day,
      case when p_rule.start_time is not null then (occurrence.day + p_rule.start_time) at time zone p_rule.timezone end,
      case when p_rule.end_time is not null then (occurrence.day + p_rule.end_time) at time zone p_rule.timezone end,
      null,
      case p_rule.priority when 'urgent' then 30 when 'high' then 20 else 10 end,
      'recurring',
      p_rule.id,
      occurrence.day
    from app_private.recurrence_occurrence_dates(
      p_rule.kind,
      p_rule.weekdays,
      p_rule.month_day,
      p_rule.starts_on,
      p_rule.ends_on,
      first_day,
      last_day
    ) as occurrence(day)
    on conflict (recurrence_id, occurrence_date) where recurrence_id is not null do nothing
    returning id
  )
  insert into public.task_label_links (user_id, task_id, label_id)
  select p_rule.user_id, inserted.id, task_label_id
  from inserted;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

revoke all on function app_private.recurrence_matches_day(text, smallint[], smallint, date) from public, anon, authenticated;
revoke all on function app_private.recurrence_occurrence_dates(text, smallint[], smallint, date, date, date, date) from public, anon, authenticated;
revoke all on function app_private.recurrence_task_untouched(public.tasks, public.task_recurrences) from public, anon, authenticated;
revoke all on function app_private.check_recurrence_input(text, text, text, integer, time, time) from public, anon, authenticated;
revoke all on function app_private.clean_recurrence_weekdays(text, integer[]) from public, anon, authenticated;
revoke all on function app_private.generate_recurrence_tasks(public.task_recurrences, date, date) from public, anon, authenticated;

-- Tekrarlı görev oluşturur: kuralı yazar, bugünden itibaren 92 günlük örnekleri üretir ve ilk örneği döner.
-- Başlangıç bugünden önceyse bugüne çekilir. Hiç örnek üretmeyen kural (ör. bitiş ilk günden önce) reddedilir.
create or replace function app_private.create_recurring_task(
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_start_date date,
  p_start_time time,
  p_end_time time,
  p_kind text,
  p_weekdays integer[],
  p_month_day integer,
  p_ends_on date
)
returns table (recurrence_id uuid, task_id uuid, occurrence_date date)
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  clean_title text := btrim(coalesce(p_title, ''));
  clean_description text := nullif(btrim(coalesce(p_description, '')), '');
  raw_category text := coalesce(nullif(btrim(p_category), ''), 'İş');
  clean_category text;
  clean_color text := coalesce(nullif(btrim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(btrim(p_priority), ''), 'medium');
  clean_weekdays smallint[];
  clean_start date;
  new_rule public.task_recurrences%rowtype;
begin
  if current_user_id is null then
    raise exception 'create_recurring_task requires an authenticated user' using errcode = '42501';
  end if;

  perform app_private.check_recurrence_input(clean_title, clean_priority, p_kind, p_month_day, p_start_time, p_end_time);
  clean_weekdays := app_private.clean_recurrence_weekdays(p_kind, p_weekdays);

  if p_start_date is null then
    raise exception 'Recurrence start date is required' using errcode = '22023';
  end if;

  clean_start := greatest(p_start_date, local_today);

  if p_ends_on is not null and p_ends_on < clean_start then
    raise exception 'Recurrence end date must not be before its start date' using errcode = '22023';
  end if;

  clean_category := case when raw_category = 'Is' then 'İş' else raw_category end;

  perform app_private.lock_user_progress(current_user_id);

  insert into public.task_labels (user_id, name, color)
  values (current_user_id, clean_category, clean_color)
  on conflict (user_id, lower(name)) do update
  set color = coalesce(excluded.color, public.task_labels.color);

  insert into public.task_recurrences (
    user_id,
    kind,
    weekdays,
    month_day,
    starts_on,
    ends_on,
    timezone,
    title,
    description,
    category,
    color,
    priority,
    start_time,
    end_time
  )
  values (
    current_user_id,
    p_kind,
    clean_weekdays,
    case when p_kind = 'monthly' then p_month_day::smallint end,
    clean_start,
    p_ends_on,
    'Europe/Istanbul',
    clean_title,
    clean_description,
    clean_category,
    clean_color,
    clean_priority,
    p_start_time,
    p_end_time
  )
  returning * into new_rule;

  perform app_private.generate_recurrence_tasks(new_rule, clean_start, local_today + 92);

  return query
  select task.recurrence_id, task.id, task.occurrence_date
  from public.tasks task
  where task.user_id = current_user_id
    and task.recurrence_id = new_rule.id
  order by task.occurrence_date
  limit 1;

  if not found then
    raise exception 'Recurrence has no occurrences' using errcode = '22023';
  end if;
end;
$$;

-- Kuralı (şablon + tekrar + bitiş) günceller. Başlangıç günü değişmez. Bugünden itibaren dokunulmamış örnekler yeni
-- şablona çekilir; yeni kurala uymayan dokunulmamış örnekler yarından itibaren kaldırılır; eksik günler üretilir.
create or replace function app_private.update_task_recurrence(
  p_recurrence_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_start_time time,
  p_end_time time,
  p_kind text,
  p_weekdays integer[],
  p_month_day integer,
  p_ends_on date
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  local_today date;
  clean_title text := btrim(coalesce(p_title, ''));
  clean_description text := nullif(btrim(coalesce(p_description, '')), '');
  raw_category text := coalesce(nullif(btrim(p_category), ''), 'İş');
  clean_category text;
  clean_color text := coalesce(nullif(btrim(p_color), ''), 'purple');
  clean_priority text := coalesce(nullif(btrim(p_priority), ''), 'medium');
  clean_weekdays smallint[];
  old_rule public.task_recurrences%rowtype;
  new_rule public.task_recurrences%rowtype;
  task_label_id uuid;
  target public.tasks%rowtype;
begin
  if current_user_id is null then
    raise exception 'update_task_recurrence requires an authenticated user' using errcode = '42501';
  end if;

  perform app_private.check_recurrence_input(clean_title, clean_priority, p_kind, p_month_day, p_start_time, p_end_time);
  clean_weekdays := app_private.clean_recurrence_weekdays(p_kind, p_weekdays);
  clean_category := case when raw_category = 'Is' then 'İş' else raw_category end;

  perform app_private.lock_user_progress(current_user_id);

  select *
  into old_rule
  from public.task_recurrences recurrence
  where recurrence.id = p_recurrence_id
    and recurrence.user_id = current_user_id
    and recurrence.stopped_at is null
  for update;

  if not found then
    raise exception 'Recurrence not found' using errcode = 'P0002';
  end if;

  local_today := (now() at time zone old_rule.timezone)::date;

  if p_ends_on is not null and p_ends_on < greatest(old_rule.starts_on, local_today) then
    raise exception 'Recurrence end date must not be in the past' using errcode = '22023';
  end if;

  insert into public.task_labels (user_id, name, color)
  values (current_user_id, clean_category, clean_color)
  on conflict (user_id, lower(name)) do update
  set color = coalesce(excluded.color, public.task_labels.color)
  returning id into task_label_id;

  update public.task_recurrences recurrence
  set
    kind = p_kind,
    weekdays = clean_weekdays,
    month_day = case when p_kind = 'monthly' then p_month_day::smallint end,
    ends_on = p_ends_on,
    title = clean_title,
    description = clean_description,
    category = clean_category,
    color = clean_color,
    priority = clean_priority,
    start_time = p_start_time,
    end_time = p_end_time
  where recurrence.id = old_rule.id
    and recurrence.user_id = current_user_id
  returning * into new_rule;

  for target in
    select task.*
    from public.tasks task
    where task.user_id = current_user_id
      and task.recurrence_id = old_rule.id
      and task.occurrence_date >= local_today
      and app_private.recurrence_task_untouched(task, old_rule)
    order by task.occurrence_date
    for update of task
  loop
    if target.occurrence_date >= new_rule.starts_on
      and (new_rule.ends_on is null or target.occurrence_date <= new_rule.ends_on)
      and app_private.recurrence_matches_day(new_rule.kind, new_rule.weekdays, new_rule.month_day, target.occurrence_date) then
      update public.tasks task
      set
        title = new_rule.title,
        description = new_rule.description,
        priority = new_rule.priority,
        start_time = case
          when new_rule.start_time is not null
            then (target.occurrence_date + new_rule.start_time) at time zone new_rule.timezone
        end,
        end_time = case
          when new_rule.end_time is not null
            then (target.occurrence_date + new_rule.end_time) at time zone new_rule.timezone
        end,
        xp_reward = case new_rule.priority when 'urgent' then 30 when 'high' then 20 else 10 end
      where task.id = target.id
        and task.user_id = current_user_id;

      delete from public.task_label_links link
      where link.task_id = target.id
        and link.user_id = current_user_id;

      insert into public.task_label_links (user_id, task_id, label_id)
      values (current_user_id, target.id, task_label_id);
    elsif target.occurrence_date > local_today then
      delete from public.tasks task
      where task.id = target.id
        and task.user_id = current_user_id;
    end if;
  end loop;

  perform app_private.generate_recurrence_tasks(new_rule, local_today, local_today + 92);
end;
$$;

-- Tekrarı durdurur: yarından itibaren dokunulmamış örnekleri kaldırır, kaldırılan sayısını döner. Durmuş kuralda 0.
create or replace function app_private.stop_task_recurrence(p_recurrence_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  local_today date;
  target_rule public.task_recurrences%rowtype;
  removed_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'stop_task_recurrence requires an authenticated user' using errcode = '42501';
  end if;

  perform app_private.lock_user_progress(current_user_id);

  select *
  into target_rule
  from public.task_recurrences recurrence
  where recurrence.id = p_recurrence_id
    and recurrence.user_id = current_user_id
  for update;

  if not found then
    raise exception 'Recurrence not found' using errcode = 'P0002';
  end if;

  if target_rule.stopped_at is not null then
    return 0;
  end if;

  local_today := (now() at time zone target_rule.timezone)::date;

  delete from public.tasks task
  where task.user_id = current_user_id
    and task.recurrence_id = target_rule.id
    and task.occurrence_date > local_today
    and app_private.recurrence_task_untouched(task, target_rule);

  get diagnostics removed_count = row_count;

  update public.task_recurrences recurrence
  set stopped_at = now()
  where recurrence.id = target_rule.id
    and recurrence.user_id = current_user_id;

  return removed_count;
end;
$$;

-- İstemcinin açılışta ve aralık değişince çağırdığı idempotent üretici. Aralık en fazla 63 gündür; üretim yalnız
-- bugünden ileriye ve bugün + 92 güne kadardır. Eklenen örnek sayısını döner.
create or replace function app_private.ensure_recurring_tasks(p_from date, p_to date)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  recurrence_row public.task_recurrences%rowtype;
  total integer := 0;
begin
  if current_user_id is null then
    raise exception 'ensure_recurring_tasks requires an authenticated user' using errcode = '42501';
  end if;

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Recurrence range must be between 1 and 63 days' using errcode = '22023';
  end if;

  -- Geçmiş aralıkta ya da etkin kural yokken kilit alınmaz.
  if p_to < local_today or not exists (
    select 1
    from public.task_recurrences recurrence
    where recurrence.user_id = current_user_id
      and recurrence.stopped_at is null
  ) then
    return 0;
  end if;

  perform app_private.lock_user_progress(current_user_id);

  for recurrence_row in
    select *
    from public.task_recurrences recurrence
    where recurrence.user_id = current_user_id
      and recurrence.stopped_at is null
      and recurrence.starts_on <= p_to
      and (recurrence.ends_on is null or recurrence.ends_on >= p_from)
    order by recurrence.created_at, recurrence.id
  loop
    total := total + app_private.generate_recurrence_tasks(recurrence_row, p_from, p_to);
  end loop;

  return total;
end;
$$;

-- Bütün kullanıcıların etkin kuralları için bugünden p_days_ahead gün sonrasına kadar örnek üretir (ileride pg_cron).
-- Uygulama açılmasa da o günün örneği var olur. Yalnız sahip rol çalıştırabilir.
create or replace function app_private.generate_recurring_tasks_for_all_users(p_days_ahead integer default 7)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  owner_id uuid;
  recurrence_row public.task_recurrences%rowtype;
  local_today date;
  total integer := 0;
begin
  if p_days_ahead is null or p_days_ahead not between 0 and 92 then
    raise exception 'Days ahead must be between 0 and 92' using errcode = '22023';
  end if;

  for owner_id in
    select distinct recurrence.user_id
    from public.task_recurrences recurrence
    where recurrence.stopped_at is null
    order by recurrence.user_id
  loop
    perform app_private.lock_user_progress(owner_id);

    for recurrence_row in
      select *
      from public.task_recurrences recurrence
      where recurrence.user_id = owner_id
        and recurrence.stopped_at is null
      order by recurrence.created_at, recurrence.id
    loop
      local_today := (now() at time zone recurrence_row.timezone)::date;
      total := total + app_private.generate_recurrence_tasks(recurrence_row, local_today, local_today + p_days_ahead);
    end loop;
  end loop;

  return total;
end;
$$;

revoke all on function app_private.generate_recurring_tasks_for_all_users(integer) from public, anon, authenticated, service_role;

revoke all on function app_private.create_recurring_task(text, text, text, text, text, date, time, time, text, integer[], integer, date) from public, anon;
revoke all on function app_private.update_task_recurrence(uuid, text, text, text, text, text, time, time, text, integer[], integer, date) from public, anon;
revoke all on function app_private.stop_task_recurrence(uuid) from public, anon;
revoke all on function app_private.ensure_recurring_tasks(date, date) from public, anon;

grant execute on function app_private.create_recurring_task(text, text, text, text, text, date, time, time, text, integer[], integer, date) to authenticated;
grant execute on function app_private.update_task_recurrence(uuid, text, text, text, text, text, time, time, text, integer[], integer, date) to authenticated;
grant execute on function app_private.stop_task_recurrence(uuid) to authenticated;
grant execute on function app_private.ensure_recurring_tasks(date, date) to authenticated;

create or replace function public.create_recurring_task(
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_start_date date,
  p_start_time time,
  p_end_time time,
  p_kind text,
  p_weekdays integer[],
  p_month_day integer,
  p_ends_on date
)
returns table (recurrence_id uuid, task_id uuid, occurrence_date date)
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select *
  from app_private.create_recurring_task(
    p_title,
    p_description,
    p_category,
    p_color,
    p_priority,
    p_start_date,
    p_start_time,
    p_end_time,
    p_kind,
    p_weekdays,
    p_month_day,
    p_ends_on
  );
$$;

create or replace function public.update_task_recurrence(
  p_recurrence_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_color text,
  p_priority text,
  p_start_time time,
  p_end_time time,
  p_kind text,
  p_weekdays integer[],
  p_month_day integer,
  p_ends_on date
)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.update_task_recurrence(
    p_recurrence_id,
    p_title,
    p_description,
    p_category,
    p_color,
    p_priority,
    p_start_time,
    p_end_time,
    p_kind,
    p_weekdays,
    p_month_day,
    p_ends_on
  );
$$;

create or replace function public.stop_task_recurrence(p_recurrence_id uuid)
returns integer
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.stop_task_recurrence(p_recurrence_id);
$$;

create or replace function public.ensure_recurring_tasks(p_from date, p_to date)
returns integer
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.ensure_recurring_tasks(p_from, p_to);
$$;

revoke all on function public.create_recurring_task(text, text, text, text, text, date, time, time, text, integer[], integer, date) from public, anon;
revoke all on function public.update_task_recurrence(uuid, text, text, text, text, text, time, time, text, integer[], integer, date) from public, anon;
revoke all on function public.stop_task_recurrence(uuid) from public, anon;
revoke all on function public.ensure_recurring_tasks(date, date) from public, anon;

grant execute on function public.create_recurring_task(text, text, text, text, text, date, time, time, text, integer[], integer, date) to authenticated;
grant execute on function public.update_task_recurrence(uuid, text, text, text, text, text, time, time, text, integer[], integer, date) to authenticated;
grant execute on function public.stop_task_recurrence(uuid) to authenticated;
grant execute on function public.ensure_recurring_tasks(date, date) to authenticated;

-- Liste RPC'si tekrar bilgisini de döner. Parametreler aynı kalır (overload yok); dönüş kolonları yalnız sona eklenir,
-- eski istemciler (mobil, yayındaki web) ek alanları yok sayar. Dönüş tipi değiştiği için drop + create gerekir.
drop function if exists public.list_tasks_in_date_range(date, date, date, uuid, integer);

create function public.list_tasks_in_date_range(
  p_from date,
  p_to date,
  p_cursor_due_date date default null,
  p_cursor_id uuid default null,
  p_limit integer default 250
)
returns table (
  id uuid,
  title text,
  description text,
  status text,
  priority text,
  due_date date,
  start_time timestamptz,
  end_time timestamptz,
  completed_at timestamptz,
  created_at timestamptz,
  xp_reward integer,
  category text,
  color text,
  recurrence_id uuid,
  occurrence_date date,
  recurrence_kind text,
  recurrence_weekdays smallint[],
  recurrence_month_day smallint,
  recurrence_ends_on date,
  recurrence_active boolean
)
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'list_tasks_in_date_range requires an authenticated user';
  end if;

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Task date range must be between 1 and 63 days';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'Task page limit must be between 1 and 500';
  end if;

  if (p_cursor_due_date is null) <> (p_cursor_id is null) then
    raise exception 'Task cursor fields must be provided together';
  end if;

  return query
  select
    task.id,
    task.title,
    task.description,
    task.status,
    task.priority,
    task.due_date,
    task.start_time,
    task.end_time,
    task.completed_at,
    task.created_at,
    task.xp_reward,
    coalesce(task_label.name, 'İş') as category,
    task_label.color,
    task.recurrence_id,
    task.occurrence_date,
    recurrence.kind,
    recurrence.weekdays,
    recurrence.month_day,
    recurrence.ends_on,
    case when recurrence.id is null then null else recurrence.stopped_at is null end
  from public.tasks task
  left join lateral (
    select label.name, label.color
    from public.task_label_links link
    join public.task_labels label
      on label.id = link.label_id
      and label.user_id = link.user_id
    where link.task_id = task.id
      and link.user_id = task.user_id
    order by link.created_at, link.label_id
    limit 1
  ) task_label on true
  left join public.task_recurrences recurrence
    on recurrence.id = task.recurrence_id
    and recurrence.user_id = task.user_id
  where task.user_id = current_user_id
    and task.status <> 'archived'
    and task.due_date between p_from and p_to
    and (
      p_cursor_due_date is null
      or (task.due_date, task.id) > (p_cursor_due_date, p_cursor_id)
    )
  order by task.due_date, task.id
  limit p_limit;
end;
$$;

revoke all on function public.list_tasks_in_date_range(date, date, date, uuid, integer) from public, anon;
grant execute on function public.list_tasks_in_date_range(date, date, date, uuid, integer) to authenticated;
