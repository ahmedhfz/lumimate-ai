-- Lumi web araması (Anthropic'in sunucu tarafı web_search aracı; arama başı ücretli) için günlük arama sayacı, arama
-- kademesi ve gözlem kolonu.
--
-- 1) public.ai_usage_daily.web_search_count: kullanıcının o günkü (Europe/Istanbul) faturalanan web araması sayısı.
--    authenticated bu tabloda yalnız kendi satırını okuyabilir (select + RLS); sayaç yalnız aşağıdaki security definer
--    RPC ile ve yalnız ARTARAK değişir. Kullanıcı kendi sayacını düşüremez; iade/sıfırlama RPC'si bilerek yoktur.
-- 2) public.get_ai_web_search_usage(): bugünkü sayacı ve arama kademesini döner: {"tier", "used"}. Kademe:
--    rol tester/admin ya da rol limitinin üstünde günlük AI hakkı veren kişisel override (app_private.ai_usage_overrides,
--    "allowlist") -> 'privileged'; diğerleri (override ile limiti düşürülmüş hesap dahil) 'standard'. Override tablosu
--    authenticated'a kapalı olduğundan security definer. Mesaj ve gün başına sınırların SAYILARI uygulamadadır
--    (apps/web/lib/ai/web-search.ts, tek yer); veritabanı yalnız kademe ve sayaç verir.
-- 3) public.record_ai_web_searches(p_count): turdan sonra faturalanan arama sayısını bugünkü satıra atomik olarak ekler
--    (insert ... on conflict do update: eşzamanlı turlar birbirinin sayımını ezmez). p_count 0..50'ye kıstırılır;
--    kullanıcı RPC'yi Data API'den çağırabilir ama yalnız kendi sayacını ARTIRABİLİR. Yeni sayacı döner.
-- 4) public.ai_logs.web_search_requests: tur başına faturalanan arama (gözlem, maliyet). Ham sorgu/URL loglanmaz.
--
-- Uygulama sayaç okunamazsa (bu migration henüz uygulanmamış, RLS, ağ) web aramasını o turda modele HİÇ vermez
-- (fail-closed): migration'sız deploy sınırsız harcamaya yol açmaz. Geriye uyumlu: yeni kolonlar varsayılanlı ya da boş,
-- mevcut RPC'ler (consume_ai_daily_usage, get_ai_usage) değişmez. Kolonlar yeni ve tablolar küçük; desen NOT VALID +
-- VALIDATE (20261111160000 ile aynı).

create schema if not exists app_private;

alter table public.ai_usage_daily
  add column if not exists web_search_count integer not null default 0;

alter table public.ai_usage_daily
  drop constraint if exists ai_usage_daily_web_search_count_check;

alter table public.ai_usage_daily
  add constraint ai_usage_daily_web_search_count_check check (web_search_count >= 0) not valid;

alter table public.ai_usage_daily validate constraint ai_usage_daily_web_search_count_check;

comment on column public.ai_usage_daily.web_search_count is
  'Gunun (Europe/Istanbul) faturalanan web aramasi; yalniz record_ai_web_searches ile artar.';

-- authenticated'ın ai_logs insert yetkisi tablo düzeyinde olduğu için yeni kolon ek grant istemez (20260602080404).
alter table public.ai_logs
  add column if not exists web_search_requests integer;

alter table public.ai_logs
  drop constraint if exists ai_logs_web_search_requests_check;

alter table public.ai_logs
  add constraint ai_logs_web_search_requests_check check (web_search_requests is null or web_search_requests >= 0) not valid;

alter table public.ai_logs validate constraint ai_logs_web_search_requests_check;

create or replace function app_private.get_ai_web_search_usage(
  p_usage_date date default (now() at time zone 'Europe/Istanbul')::date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  profile_role text;
  override_limit integer;
  current_count integer;
begin
  if current_user_id is null then
    raise exception 'get_ai_web_search_usage requires an authenticated user';
  end if;

  select profiles.role
  into profile_role
  from public.profiles
  where profiles.id = current_user_id;

  if profile_role is null then
    raise exception 'Profile not found';
  end if;

  select overrides.daily_limit
  into override_limit
  from app_private.ai_usage_overrides as overrides
  where overrides.user_id = current_user_id;

  select usage.web_search_count
  into current_count
  from public.ai_usage_daily as usage
  where usage.user_id = current_user_id
    and usage.usage_date = p_usage_date;

  return jsonb_build_object(
    'tier',
    case
      when profile_role in ('tester', 'admin')
        or coalesce(override_limit, 0) > public.resolve_ai_daily_limit(profile_role)
        then 'privileged'
      else 'standard'
    end,
    'used',
    coalesce(current_count, 0)
  );
end;
$$;

create or replace function app_private.record_ai_web_searches(
  p_count integer,
  p_usage_date date default (now() at time zone 'Europe/Istanbul')::date
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  searches integer := least(greatest(coalesce(p_count, 0), 0), 50);
  updated_count integer;
begin
  if current_user_id is null then
    raise exception 'record_ai_web_searches requires an authenticated user';
  end if;

  if searches = 0 then
    select usage.web_search_count
    into updated_count
    from public.ai_usage_daily as usage
    where usage.user_id = current_user_id
      and usage.usage_date = p_usage_date;

    return coalesce(updated_count, 0);
  end if;

  insert into public.ai_usage_daily as daily (user_id, usage_date, request_count, web_search_count)
  values (current_user_id, p_usage_date, 0, searches)
  on conflict (user_id, usage_date) do update
  set
    web_search_count = daily.web_search_count + excluded.web_search_count,
    updated_at = now()
  returning daily.web_search_count into updated_count;

  return updated_count;
end;
$$;

revoke all on function app_private.get_ai_web_search_usage(date) from public, anon;
revoke all on function app_private.record_ai_web_searches(integer, date) from public, anon;
grant execute on function app_private.get_ai_web_search_usage(date) to authenticated;
grant execute on function app_private.record_ai_web_searches(integer, date) to authenticated;

create or replace function public.get_ai_web_search_usage()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.get_ai_web_search_usage();
$$;

create or replace function public.record_ai_web_searches(p_count integer)
returns integer
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.record_ai_web_searches(p_count);
$$;

revoke all on function public.get_ai_web_search_usage() from public, anon;
revoke all on function public.record_ai_web_searches(integer) from public, anon;
grant execute on function public.get_ai_web_search_usage() to authenticated;
grant execute on function public.record_ai_web_searches(integer) to authenticated;
