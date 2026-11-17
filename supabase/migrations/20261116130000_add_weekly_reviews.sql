-- Haftalık değerlendirme (İlerleme › Haftalık değerlendirme): biten haftanın görev, beslenme, su ve kilo sayıları ile
-- Lumi'nin yalnız bu sayılardan yazdığı 2-3 gözlem ve gelecek hafta için tek öneri.
--
-- 1) public.weekly_reviews: kullanıcı + hafta (Pazartesi; günler Europe/Istanbul) başına bir satır. Sayılar SAKLANMAZ,
--    her açılışta get_weekly_review ile canlı hesaplanır. Satır yalnız modelin metnini (gözlemler, öneri), metnin hangi
--    girdiden üretildiğini (input_hash: uygulamanın hesapladığı model girdisinin parmak izi; veri sonradan değişirse
--    uygulama metni eski sayar) ve haftanın üretim sayacını tutar. authenticated yalnız kendi satırını select eder;
--    yazma yalnız aşağıdaki RPC'lerle.
-- 2) public.get_weekly_review(p_week_start): security invoker (RLS altında). Haftanın ve önceki haftanın 14 günü için
--    günlük toplamlar (planlanan/tamamlanan görev, öğün kalem sayısı, kcal, protein, su, kilo), hafta sonundaki seri,
--    güncel beslenme hedefleri ve varsa saklı değerlendirme. Görev başlığı, öğün adı gibi ham satır dönmez.
-- 3) public.claim_weekly_review_generation(p_week_start): model çağrısından ÖNCE üretim hakkını atomik olarak alır
--    (insert ... on conflict do update ... where sayaç < sınır). Kullanıcı + hafta başına en çok 3 üretim: ilk yazım ve
--    2 yeniden yazım (veri değişince ya da kullanıcı "Yeniden yaz" deyince). Başarısız deneme de sayılır; iade yok.
--    Yalnız Pazar'ı gelmiş (bitmiş ya da bugün Pazar olan) ve bu haftadan en çok 12 hafta önce başlayan haftalar.
--    Günlük AI hakkını (consume_ai_daily_usage) TÜKETMEZ: bu özelliğin maliyet sınırı bu sayaçtır (karar DECISIONS.md).
-- 4) public.save_weekly_review(...): üretilen metni kaydeder; önce o hafta için hak alınmış olmalıdır.
-- 5) ai_logs.route_type'a 'weekly_review' eklenir (route '/api/ai/weekly-review').
--
-- Sınırlar (3 üretim, 12 hafta) yalnız burada sabittir; get_weekly_review sınırı 'generation_limit' olarak döner,
-- uygulama kalan hakkı oradan hesaplar. Hata kodları: 42501 oturum yok, 22023 geçersiz parametre, P0002 hak alınmamış.

create schema if not exists app_private;

create table if not exists public.weekly_reviews (
  user_id uuid not null references public.profiles(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  generation_count integer not null default 0 check (generation_count between 0 and 3),
  observations jsonb check (
    observations is null
    or (jsonb_typeof(observations) = 'array' and jsonb_array_length(observations) between 1 and 3)
  ),
  suggestion text check (
    suggestion is null
    or (char_length(suggestion) between 1 and 280 and suggestion = btrim(suggestion) and suggestion !~ '[[:cntrl:]]')
  ),
  input_hash text check (input_hash is null or input_hash ~ '^[0-9a-f]{8,64}$'),
  model text check (model is null or char_length(btrim(model)) between 1 and 120),
  prompt_version text check (prompt_version is null or char_length(btrim(prompt_version)) between 1 and 120),
  generated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, week_start),
  -- Metin, öneri ve parmak izi birlikte yazılır.
  constraint weekly_reviews_text_complete_check check (
    (observations is null and suggestion is null and input_hash is null and generated_at is null)
    or (observations is not null and suggestion is not null and input_hash is not null and generated_at is not null)
  )
);

drop trigger if exists set_weekly_reviews_updated_at on public.weekly_reviews;
create trigger set_weekly_reviews_updated_at
before update on public.weekly_reviews
for each row execute function public.set_updated_at();

alter table public.weekly_reviews enable row level security;

revoke all on public.weekly_reviews from public, anon, authenticated;
grant select on public.weekly_reviews to authenticated;

drop policy if exists "weekly_reviews_select_own" on public.weekly_reviews;
create policy "weekly_reviews_select_own"
on public.weekly_reviews
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Okuma ------------------------------------------------------------------------------------------------------------

create or replace function public.get_weekly_review(p_week_start date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  week_end date;
  streak_cursor date;
  streak_days integer := 0;
  days_payload jsonb;
  profile_payload jsonb;
  review_payload jsonb;
begin
  if current_user_id is null then
    raise exception 'get_weekly_review requires an authenticated user' using errcode = '42501';
  end if;

  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'Weekly review week must start on a Monday' using errcode = '22023';
  end if;

  if p_week_start > local_today then
    raise exception 'Weekly review week cannot start in the future' using errcode = '22023';
  end if;

  week_end := p_week_start + 6;

  -- Seri: haftanın son gününde (hafta sürüyorsa bugün; bugün henüz görev tamamlanmadıysa dün) biten, görev tamamlanmış
  -- ardışık günler. Hafta sınırında durmaz; get_task_dashboard_analytics'teki canlı seri gibi geriye sayılır. Fark: o
  -- RPC bugünü bekler (bugün tamamlanan yoksa 0), değerlendirme Pazar akşamı dünle biten seriyi gösterir.
  streak_cursor := least(week_end, local_today);
  if streak_cursor = local_today and not exists (
    select 1
    from public.tasks task
    where task.user_id = current_user_id
      and task.status = 'done'
      and task.due_date = streak_cursor
  ) then
    streak_cursor := streak_cursor - 1;
  end if;

  while exists (
    select 1
    from public.tasks task
    where task.user_id = current_user_id
      and task.status = 'done'
      and task.due_date = streak_cursor
  ) loop
    streak_days := streak_days + 1;
    streak_cursor := streak_cursor - 1;
  end loop;

  with days as (
    select generate_series(p_week_start - 7, week_end, interval '1 day')::date as day
  ),
  -- Görev sayıları get_task_dashboard_analytics ile aynı kuralla: arşivlenen görev sayılmaz.
  task_totals as (
    select
      task.due_date as day,
      count(*)::integer as tasks_total,
      count(*) filter (where task.status = 'done')::integer as tasks_done
    from public.tasks task
    where task.user_id = current_user_id
      and task.status <> 'archived'
      and task.due_date between p_week_start - 7 and week_end
    group by task.due_date
  ),
  entry_totals as (
    select
      entry.eaten_on as day,
      count(*)::integer as meal_entries,
      coalesce(sum(entry.kcal), 0)::integer as kcal,
      coalesce(sum(entry.protein_g), 0) as protein_g
    from public.meal_entries entry
    where entry.user_id = current_user_id
      and entry.eaten_on between p_week_start - 7 and week_end
    group by entry.eaten_on
  ),
  water_totals as (
    select water.logged_on as day, sum(water.amount_ml)::integer as water_ml
    from public.water_logs water
    where water.user_id = current_user_id
      and water.logged_on between p_week_start - 7 and week_end
    group by water.logged_on
  )
  select jsonb_agg(
    jsonb_build_object(
      'day', days.day,
      'tasks_total', coalesce(task_totals.tasks_total, 0),
      'tasks_done', coalesce(task_totals.tasks_done, 0),
      'meal_entries', coalesce(entry_totals.meal_entries, 0),
      'kcal', coalesce(entry_totals.kcal, 0),
      'protein_g', round(coalesce(entry_totals.protein_g, 0), 1),
      'water_ml', coalesce(water_totals.water_ml, 0),
      'weight_kg', weight.weight_kg
    )
    order by days.day
  )
  into days_payload
  from days
  left join task_totals on task_totals.day = days.day
  left join entry_totals on entry_totals.day = days.day
  left join water_totals on water_totals.day = days.day
  left join public.weight_logs weight
    on weight.user_id = current_user_id
    and weight.logged_on = days.day;

  -- Güncel hedefler (geçmiş hafta da bugünkü hedefle değerlendirilir; hedef geçmişi tutulmuyor).
  select jsonb_build_object(
    'goal', nutrition.goal,
    'kcal_target', nutrition.kcal_target,
    'protein_g_target', nutrition.protein_g_target,
    'water_ml_target', nutrition.water_ml_target
  )
  into profile_payload
  from public.nutrition_profiles nutrition
  where nutrition.user_id = current_user_id;

  select jsonb_build_object(
    'generation_count', review.generation_count,
    'observations', review.observations,
    'suggestion', review.suggestion,
    'input_hash', review.input_hash,
    'model', review.model,
    'prompt_version', review.prompt_version,
    'generated_at', review.generated_at
  )
  into review_payload
  from public.weekly_reviews review
  where review.user_id = current_user_id
    and review.week_start = p_week_start;

  return jsonb_build_object(
    'week_start', p_week_start,
    'today', local_today,
    'days', coalesce(days_payload, '[]'::jsonb),
    'streak_days', streak_days,
    'nutrition_profile', profile_payload,
    'review', review_payload,
    'generation_limit', 3
  );
end;
$$;

revoke all on function public.get_weekly_review(date) from public, anon;
grant execute on function public.get_weekly_review(date) to authenticated;

-- Üretim hakkı ve kayıt (app_private security definer gövde + public security invoker wrapper) ---------------------

-- Haftanın üretim hakkını alır: {"allowed": true, "generation_count": n} ya da sınır doluysa {"allowed": false, ...}.
create or replace function app_private.claim_weekly_review_generation(p_week_start date)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  local_today date := (now() at time zone 'Europe/Istanbul')::date;
  current_week_start date := local_today - (extract(isodow from local_today)::integer - 1);
  claimed_count integer;
begin
  if current_user_id is null then
    raise exception 'claim_weekly_review_generation requires an authenticated user' using errcode = '42501';
  end if;

  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'Weekly review week must start on a Monday' using errcode = '22023';
  end if;

  -- Hafta Pazar'ına gelinmeden yazılmaz (yarım hafta); bu haftadan 12 haftadan eski hafta için yazılmaz.
  if p_week_start + 6 > local_today or p_week_start < current_week_start - 84 then
    raise exception 'Weekly review week is not reviewable' using errcode = '22023';
  end if;

  insert into public.weekly_reviews as review (user_id, week_start, generation_count)
  values (current_user_id, p_week_start, 1)
  on conflict (user_id, week_start) do update
  set generation_count = review.generation_count + 1
  where review.generation_count < 3
  returning review.generation_count into claimed_count;

  if claimed_count is null then
    select review.generation_count
    into claimed_count
    from public.weekly_reviews review
    where review.user_id = current_user_id
      and review.week_start = p_week_start;

    return jsonb_build_object('allowed', false, 'generation_count', coalesce(claimed_count, 3), 'generation_limit', 3);
  end if;

  return jsonb_build_object('allowed', true, 'generation_count', claimed_count, 'generation_limit', 3);
end;
$$;

-- Üretilen metni yazar. Gözlemler: 1-3 öğelik dizi, her öğe {"topic", "text"}; konu tasks | nutrition | water |
-- weight | general, metin 1-280 karakter, tek satır. Öneri 1-280 karakter. Satır önce claim ile açılmış olmalı.
create or replace function app_private.save_weekly_review(
  p_week_start date,
  p_observations jsonb,
  p_suggestion text,
  p_input_hash text,
  p_model text default null,
  p_prompt_version text default null
)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  observation jsonb;
  observation_text text;
  saved_at timestamptz;
begin
  if current_user_id is null then
    raise exception 'save_weekly_review requires an authenticated user' using errcode = '42501';
  end if;

  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'Weekly review week must start on a Monday' using errcode = '22023';
  end if;

  if p_observations is null
    or jsonb_typeof(p_observations) <> 'array'
    or jsonb_array_length(p_observations) not between 1 and 3 then
    raise exception 'Weekly review needs 1-3 observations' using errcode = '22023';
  end if;

  for observation in select value from jsonb_array_elements(p_observations) loop
    if jsonb_typeof(observation) <> 'object'
      or (select count(*) from jsonb_object_keys(observation)) <> 2
      or coalesce(observation ->> 'topic', '') not in ('tasks', 'nutrition', 'water', 'weight', 'general')
      or jsonb_typeof(observation -> 'text') is distinct from 'string' then
      raise exception 'Invalid weekly review observation' using errcode = '22023';
    end if;

    observation_text := observation ->> 'text';
    if char_length(observation_text) not between 1 and 280
      or observation_text <> btrim(observation_text)
      or observation_text ~ '[[:cntrl:]]' then
      raise exception 'Invalid weekly review observation text' using errcode = '22023';
    end if;
  end loop;

  if p_input_hash is null or p_input_hash !~ '^[0-9a-f]{8,64}$' then
    raise exception 'Invalid weekly review input hash' using errcode = '22023';
  end if;

  begin
    update public.weekly_reviews review
    set
      observations = p_observations,
      suggestion = btrim(p_suggestion),
      input_hash = p_input_hash,
      model = nullif(btrim(coalesce(p_model, '')), ''),
      prompt_version = nullif(btrim(coalesce(p_prompt_version, '')), ''),
      generated_at = now()
    where review.user_id = current_user_id
      and review.week_start = p_week_start
      and review.generation_count >= 1
    returning review.generated_at into saved_at;
  exception
    when check_violation or not_null_violation then
      raise exception 'Invalid weekly review: %', sqlerrm using errcode = '22023';
  end;

  if saved_at is null then
    raise exception 'Weekly review generation was not claimed' using errcode = 'P0002';
  end if;

  return saved_at;
end;
$$;

revoke all on function app_private.claim_weekly_review_generation(date) from public, anon;
revoke all on function app_private.save_weekly_review(date, jsonb, text, text, text, text) from public, anon;

grant execute on function app_private.claim_weekly_review_generation(date) to authenticated;
grant execute on function app_private.save_weekly_review(date, jsonb, text, text, text, text) to authenticated;

create or replace function public.claim_weekly_review_generation(p_week_start date)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.claim_weekly_review_generation(p_week_start);
$$;

create or replace function public.save_weekly_review(
  p_week_start date,
  p_observations jsonb,
  p_suggestion text,
  p_input_hash text,
  p_model text default null,
  p_prompt_version text default null
)
returns timestamptz
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.save_weekly_review(p_week_start, p_observations, p_suggestion, p_input_hash, p_model, p_prompt_version);
$$;

revoke all on function public.claim_weekly_review_generation(date) from public, anon;
revoke all on function public.save_weekly_review(date, jsonb, text, text, text, text) from public, anon;

grant execute on function public.claim_weekly_review_generation(date) to authenticated;
grant execute on function public.save_weekly_review(date, jsonb, text, text, text, text) to authenticated;

-- ai_logs ----------------------------------------------------------------------------------------------------------

-- route_type: 20261111160000'deki son liste aynen korunur, "weekly_review" eklenir.
alter table public.ai_logs
  drop constraint if exists ai_logs_route_type_check;

alter table public.ai_logs
  add constraint ai_logs_route_type_check check (
    route_type in (
      'normal_chat',
      'memory_remember',
      'memory_forget',
      'memory_ambiguous',
      'memory_rejected',
      'provider_error',
      'validation_error',
      'auth_error',
      'nutrition_parse',
      'nutrition_label',
      'ai_action',
      'weekly_review'
    )
  ) not valid;

alter table public.ai_logs validate constraint ai_logs_route_type_check;
