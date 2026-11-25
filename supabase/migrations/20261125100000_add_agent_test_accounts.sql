-- Ajan test hesabı işareti.
--
-- Ajanlar canlı uygulamada gerçekten yazarak deneme yapabilsin diye ayrı bir test hesabı kullanılır
-- (docs/AI_QA_PLAYWRIGHT.md > Ajan Test Hesabı). Test modundaki araçlar (apps/web/tests/live/test-account/) her
-- koşuda, yazmadan önce oturumun bu işaretli hesaba ait olduğunu sunucuya sorar; işaretsiz hesapta test modu açılmaz.
--
-- 1) app_private.agent_test_accounts: işaretli hesaplar. Satırlar YALNIZ admin SQL ile eklenir/silinir; bu migration
--    hiçbir kullanıcı satırı içermez (kullanıcı kimliği ya da e-postası repoya yazılmaz). RLS açık, politika yok;
--    anon/authenticated hiçbir yetki almaz. app_private Data API'ye açık değildir.
-- 2) public.is_agent_test_account(): oturum sahibinin (auth.uid()) işaretli olup olmadığı. Başka bir kullanıcı için
--    soru sorulamaz (parametre yok). anon'a kapalı, authenticated'a açık. Gövde app_private'ta security definer'dır;
--    public sarmalayıcı security invoker'dır (mevcut desen).
--
-- Uygulama davranışı değişmez: hiçbir uygulama akışı bu işareti okumaz.

create schema if not exists app_private;

create table if not exists app_private.agent_test_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text check (note is null or char_length(note) between 1 and 200),
  created_at timestamptz not null default now()
);

alter table app_private.agent_test_accounts enable row level security;

revoke all on table app_private.agent_test_accounts from public, anon, authenticated;

comment on table app_private.agent_test_accounts is
  'Ajan test hesaplari; yalniz admin SQL ile yonetilir. Test modu araclari is_agent_test_account() ile dogrular.';

create or replace function app_private.is_agent_test_account()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, app_private
as $$
  select exists (
    select 1
    from app_private.agent_test_accounts accounts
    where accounts.user_id = auth.uid()
  );
$$;

revoke all on function app_private.is_agent_test_account() from public, anon;
grant execute on function app_private.is_agent_test_account() to authenticated;

create or replace function public.is_agent_test_account()
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.is_agent_test_account();
$$;

revoke all on function public.is_agent_test_account() from public, anon;
grant execute on function public.is_agent_test_account() to authenticated;
