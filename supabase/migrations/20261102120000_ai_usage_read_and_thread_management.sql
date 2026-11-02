-- Lumi sohbeti: günlük AI hakkını tüketmeden okuma ve sohbet listesini yönetme (yeniden adlandır, sil).
--
-- 1) get_ai_usage(): Asistan ekranındaki "Bugün 3/5 kaldı" göstergesi için. Efektif limit consume_ai_daily_usage ile aynı
--    kuralla çözülür (app_private.ai_usage_overrides → profiles.ai_daily_limit → rol varsayılanı). Override tablosu
--    authenticated'a kapalı olduğu için limit istemciden ya da düz SELECT ile doğru okunamaz; bu yüzden security definer.
--    Satır eklemez, sayaç değiştirmez; yalnız oturum sahibinin bugünkü (Europe/Istanbul) sayacını okur.
-- 2) ai_threads: authenticated yalnız select/insert yetkisine sahipti (20260525184220). Yeniden adlandırma için yalnız
--    title kolonunda update, silme için delete verilir. Satır erişimini mevcut RLS politikaları sınırlar
--    (ai_threads_update_own, ai_threads_delete_own: auth.uid() = user_id). Silinen sohbetin mesajları
--    ai_messages FK'sı (on delete cascade), ai_logs bağlantısı (on delete set null) ile gider.
--    Başlık uzunluğu veritabanında da sınırlanır (route 80 karaktere keser); mevcut satırlar doğrulanmaz (not valid),
--    yeni ve güncellenen satırlar kontrol edilir.

create or replace function app_private.get_ai_daily_usage(
  p_usage_date date default (now() at time zone 'Europe/Istanbul')::date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  profile_role text;
  daily_limit integer;
  override_limit integer;
  current_count integer;
begin
  if current_user_id is null then
    raise exception 'get_ai_daily_usage requires an authenticated user';
  end if;

  select profiles.role, profiles.ai_daily_limit
  into profile_role, daily_limit
  from public.profiles
  where profiles.id = current_user_id;

  if profile_role is null then
    raise exception 'Profile not found';
  end if;

  select overrides.daily_limit
  into override_limit
  from app_private.ai_usage_overrides as overrides
  where overrides.user_id = current_user_id;

  daily_limit := coalesce(
    override_limit,
    nullif(daily_limit, 0),
    public.resolve_ai_daily_limit(profile_role)
  );

  select usage.request_count
  into current_count
  from public.ai_usage_daily as usage
  where usage.user_id = current_user_id
    and usage.usage_date = p_usage_date;

  return jsonb_build_object(
    'role', profile_role,
    'limit', daily_limit,
    'requestCount', coalesce(current_count, 0)
  );
end;
$$;

revoke all on function app_private.get_ai_daily_usage(date) from public, anon;
grant execute on function app_private.get_ai_daily_usage(date) to authenticated;

create or replace function public.get_ai_usage()
returns jsonb
language sql
stable
security invoker
set search_path = public, app_private
as $$
  select app_private.get_ai_daily_usage();
$$;

revoke all on function public.get_ai_usage() from public, anon;
grant execute on function public.get_ai_usage() to authenticated;

grant update (title), delete on public.ai_threads to authenticated;

alter table public.ai_threads
  drop constraint if exists ai_threads_title_length_check;

alter table public.ai_threads
  add constraint ai_threads_title_length_check
  check (title is null or char_length(title) <= 120) not valid;
