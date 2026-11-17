-- Lumi belleği: kullanıcı başına TEK bir bellek belgesi (sabit başlıklı Markdown), her yazmada sürüm ve geri yükleme.
-- Karar ve işleyiş: docs/DECISIONS.md (2026-11-18), docs/ARCHITECTURE.md > AI / LLM > Bellek.
--
-- 1) public.user_memory_documents: kullanıcı başına bir satır. content (belge), version (her yazmada +1), enabled
--    (Ayarlar'daki "Lumi belleği kullansın" anahtarı) ve legacy_migrated_at (eski user_memories kayıtlarının belgeye
--    taşındığı an; taşınacak kayıt yoksa ilk yazmada dolar). authenticated yalnız kendi satırını select eder; yazma
--    yalnız aşağıdaki RPC'lerle.
-- 2) public.user_memory_revisions: her yazmanın tam anlık görüntüsü (content), ne değiştiği (ops) ve kaynağı
--    (chat | explicit_command | settings | migration | undo | restore). Kullanıcı başına son 30 sürüm tutulur (eskiler
--    yazma anında silinir). Yalnız ekleme; authenticated yalnız select eder.
-- 3) public.save_memory_document(p_expected_version, p_content, p_ops, p_source, p_user_message_id): sürüm denetimli
--    (iyimser kilit) yazma. Sürüm tutmazsa 40001; eski kayıtlar taşınmadan (ya da taşındıktan sonra yeniden) taşıma
--    yazması 55000; bellek kapalıyken sohbetten (chat, explicit_command) yazma 55000; geçersiz girdi 22023.
--    Uzunluk: belge en çok 6000 karakter; tek istisna eski kayıtların taşınması (en çok 16000; eski sınır 50 × 300).
--    6000'i aşmış belgeye yazma, belgeyi uzatmadığı sürece kabul edilir (kullanıcı ya da revizyon kısaltabilir).
-- 4) public.set_memory_enabled(p_enabled): bellek aç/kapa (satır yoksa açar).
-- 5) public.claim_memory_revision(): günlük revizyon hakkı (kullanıcı başına günde 30; Europe/Istanbul). Model
--    çağrısından ÖNCE atomik olarak alınır; iade yok, kullanıcı sayacı düşüremez. Günlük AI hakkını TÜKETMEZ.
-- 6) public.user_memories (eski satır satır bellek) salt okunur olur: authenticated insert/update yetkisi ve politikaları
--    kaldırılır, select kalır (geçiş ve geri dönüş yolu için). Tablo bu migration'da silinmez.
-- 7) ai_logs: route_type'a 'memory_revision' ve 'memory_migration' eklenir (mevcut değerler korunur); revizyonun işlem
--    sayıları için memory_adds / memory_replaces / memory_deletes kolonları (bellek içeriği loglanmaz).
--
-- Hata kodları: 42501 oturum yok, 22023 geçersiz girdi, 40001 sürüm çakışması, 55000 ön koşul (taşıma / kapalı bellek).

create schema if not exists app_private;

-- Belge ----------------------------------------------------------------------------------------------------------

create table if not exists public.user_memory_documents (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 16000),
  version integer not null default 0 check (version >= 0),
  enabled boolean not null default true,
  legacy_migrated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_user_memory_documents_updated_at on public.user_memory_documents;
create trigger set_user_memory_documents_updated_at
before update on public.user_memory_documents
for each row execute function public.set_updated_at();

alter table public.user_memory_documents enable row level security;

revoke all on public.user_memory_documents from public, anon, authenticated;
grant select on public.user_memory_documents to authenticated;

drop policy if exists "user_memory_documents_select_own" on public.user_memory_documents;
create policy "user_memory_documents_select_own"
on public.user_memory_documents
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Sürümler -------------------------------------------------------------------------------------------------------

create table if not exists public.user_memory_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  version integer not null check (version >= 1),
  content text not null check (char_length(content) <= 16000),
  ops jsonb not null default '[]'::jsonb check (jsonb_typeof(ops) = 'array' and pg_column_size(ops) <= 8192),
  source text not null check (source in ('chat', 'explicit_command', 'settings', 'migration', 'undo', 'restore')),
  -- Sohbetten gelen yazmanın kullanıcı mesajı (sohbet silinince bağ düşer, sürüm kalır: bellek sohbet verisi değildir).
  user_message_id uuid references public.ai_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint user_memory_revisions_user_version_key unique (user_id, version)
);

alter table public.user_memory_revisions enable row level security;

revoke all on public.user_memory_revisions from public, anon, authenticated;
grant select on public.user_memory_revisions to authenticated;

drop policy if exists "user_memory_revisions_select_own" on public.user_memory_revisions;
create policy "user_memory_revisions_select_own"
on public.user_memory_revisions
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Eski bellek salt okunur ----------------------------------------------------------------------------------------

revoke insert, update, delete on public.user_memories from authenticated;
drop policy if exists "user_memories_insert_own" on public.user_memories;
drop policy if exists "user_memories_update_own" on public.user_memories;

-- Günlük revizyon sayacı -----------------------------------------------------------------------------------------

alter table public.ai_usage_daily
  add column if not exists memory_revision_count integer not null default 0;

alter table public.ai_usage_daily
  drop constraint if exists ai_usage_daily_memory_revision_count_check;

alter table public.ai_usage_daily
  add constraint ai_usage_daily_memory_revision_count_check check (memory_revision_count >= 0) not valid;

alter table public.ai_usage_daily validate constraint ai_usage_daily_memory_revision_count_check;

comment on column public.ai_usage_daily.memory_revision_count is
  'Gunun (Europe/Istanbul) bellek revizyonu sayisi; yalniz claim_memory_revision ile artar (gunde en cok 30).';

-- RPC gövdeleri (app_private security definer) --------------------------------------------------------------------

create or replace function app_private.save_memory_document(
  p_expected_version integer,
  p_content text,
  p_ops jsonb default '[]'::jsonb,
  p_source text default 'settings',
  p_user_message_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  document public.user_memory_documents%rowtype;
  next_version integer;
  ops jsonb := coalesce(p_ops, '[]'::jsonb);
  new_length integer;
  current_length integer;
  has_legacy boolean;
begin
  if current_user_id is null then
    raise exception 'save_memory_document requires an authenticated user' using errcode = '42501';
  end if;

  if p_source is null or p_source not in ('chat', 'explicit_command', 'settings', 'migration', 'undo', 'restore') then
    raise exception 'Invalid memory source' using errcode = '22023';
  end if;

  if p_expected_version is null or p_expected_version < 0 or p_content is null then
    raise exception 'Invalid memory document' using errcode = '22023';
  end if;

  -- Satır sonu dışındaki kontrol karakterleri (sekme dahil) kabul edilmez.
  if replace(p_content, E'\n', '') ~ '[[:cntrl:]]' then
    raise exception 'Memory document contains control characters' using errcode = '22023';
  end if;

  -- İç içe: jsonb_array_length dizi olmayan değerde hata verir (OR'un değerlendirme sırası garanti değil).
  if jsonb_typeof(ops) <> 'array' then
    raise exception 'Invalid memory revision ops' using errcode = '22023';
  end if;
  if jsonb_array_length(ops) > 20 or pg_column_size(ops) > 8192 then
    raise exception 'Invalid memory revision ops' using errcode = '22023';
  end if;

  new_length := char_length(p_content);
  current_length := coalesce(
    (select char_length(existing.content) from public.user_memory_documents existing where existing.user_id = current_user_id),
    0
  );
  if new_length > 16000 or (p_source <> 'migration' and new_length > 6000 and new_length > current_length) then
    raise exception 'Memory document is too long' using errcode = '22023';
  end if;

  -- Sohbet bağı yalnız çağıranın kendi kullanıcı mesajı olabilir.
  if p_user_message_id is not null and not exists (
    select 1
    from public.ai_messages message
    where message.id = p_user_message_id
      and message.user_id = current_user_id
      and message.role = 'user'
  ) then
    raise exception 'Invalid memory user message' using errcode = '22023';
  end if;

  -- Satır yoksa açılır ve kilitlenir: eşzamanlı iki yazma sıraya girer, ikincisi sürüm denetimine takılır.
  insert into public.user_memory_documents (user_id) values (current_user_id) on conflict (user_id) do nothing;

  select *
  into document
  from public.user_memory_documents existing
  where existing.user_id = current_user_id
  for update;

  if document.version <> p_expected_version then
    raise exception 'Memory document version conflict' using errcode = '40001';
  end if;

  if document.legacy_migrated_at is null then
    has_legacy := exists (
      select 1 from public.user_memories legacy where legacy.user_id = current_user_id and legacy.deleted_at is null
    );
    if p_source <> 'migration' and has_legacy then
      raise exception 'Legacy memories must be migrated first' using errcode = '55000';
    end if;
  elsif p_source = 'migration' then
    raise exception 'Legacy memories were already migrated' using errcode = '55000';
  end if;

  if not document.enabled and p_source in ('chat', 'explicit_command') then
    raise exception 'Memory is disabled' using errcode = '55000';
  end if;

  next_version := document.version + 1;

  update public.user_memory_documents existing
  set
    content = p_content,
    version = next_version,
    legacy_migrated_at = coalesce(existing.legacy_migrated_at, now())
  where existing.user_id = current_user_id;

  insert into public.user_memory_revisions (user_id, version, content, ops, source, user_message_id)
  values (current_user_id, next_version, p_content, ops, p_source, p_user_message_id);

  -- Son 30 sürüm tutulur.
  delete from public.user_memory_revisions revision
  where revision.user_id = current_user_id
    and revision.version <= next_version - 30;

  return jsonb_build_object('version', next_version, 'updated_at', now());
end;
$$;

create or replace function app_private.set_memory_enabled(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  saved boolean;
begin
  if current_user_id is null then
    raise exception 'set_memory_enabled requires an authenticated user' using errcode = '42501';
  end if;

  if p_enabled is null then
    raise exception 'Invalid memory switch' using errcode = '22023';
  end if;

  insert into public.user_memory_documents as document (user_id, enabled)
  values (current_user_id, p_enabled)
  on conflict (user_id) do update set enabled = excluded.enabled
  returning document.enabled into saved;

  return saved;
end;
$$;

-- Günlük revizyon hakkı: {"allowed": true, "count": n, "limit": 30} ya da sınır doluysa {"allowed": false, ...}.
create or replace function app_private.claim_memory_revision()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  usage_day date := (now() at time zone 'Europe/Istanbul')::date;
  claimed integer;
begin
  if current_user_id is null then
    raise exception 'claim_memory_revision requires an authenticated user' using errcode = '42501';
  end if;

  insert into public.ai_usage_daily as daily (user_id, usage_date, request_count, memory_revision_count)
  values (current_user_id, usage_day, 0, 1)
  on conflict (user_id, usage_date) do update
  set
    memory_revision_count = daily.memory_revision_count + 1,
    updated_at = now()
  where daily.memory_revision_count < 30
  returning daily.memory_revision_count into claimed;

  if claimed is null then
    select daily.memory_revision_count
    into claimed
    from public.ai_usage_daily daily
    where daily.user_id = current_user_id
      and daily.usage_date = usage_day;

    return jsonb_build_object('allowed', false, 'count', coalesce(claimed, 30), 'limit', 30);
  end if;

  return jsonb_build_object('allowed', true, 'count', claimed, 'limit', 30);
end;
$$;

revoke all on function app_private.save_memory_document(integer, text, jsonb, text, uuid) from public, anon;
revoke all on function app_private.set_memory_enabled(boolean) from public, anon;
revoke all on function app_private.claim_memory_revision() from public, anon;

grant execute on function app_private.save_memory_document(integer, text, jsonb, text, uuid) to authenticated;
grant execute on function app_private.set_memory_enabled(boolean) to authenticated;
grant execute on function app_private.claim_memory_revision() to authenticated;

-- Public sarmalayıcılar (security invoker) -----------------------------------------------------------------------

create or replace function public.save_memory_document(
  p_expected_version integer,
  p_content text,
  p_ops jsonb default '[]'::jsonb,
  p_source text default 'settings',
  p_user_message_id uuid default null
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.save_memory_document(p_expected_version, p_content, p_ops, p_source, p_user_message_id);
$$;

create or replace function public.set_memory_enabled(p_enabled boolean)
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.set_memory_enabled(p_enabled);
$$;

create or replace function public.claim_memory_revision()
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.claim_memory_revision();
$$;

revoke all on function public.save_memory_document(integer, text, jsonb, text, uuid) from public, anon;
revoke all on function public.set_memory_enabled(boolean) from public, anon;
revoke all on function public.claim_memory_revision() from public, anon;

grant execute on function public.save_memory_document(integer, text, jsonb, text, uuid) to authenticated;
grant execute on function public.set_memory_enabled(boolean) to authenticated;
grant execute on function public.claim_memory_revision() to authenticated;

-- ai_logs --------------------------------------------------------------------------------------------------------

-- authenticated'ın ai_logs insert yetkisi tablo düzeyinde olduğu için yeni kolonlar ek grant istemez.
alter table public.ai_logs
  add column if not exists memory_adds integer,
  add column if not exists memory_replaces integer,
  add column if not exists memory_deletes integer;

alter table public.ai_logs
  drop constraint if exists ai_logs_memory_ops_check;

alter table public.ai_logs
  add constraint ai_logs_memory_ops_check check (
    (memory_adds is null or memory_adds >= 0)
    and (memory_replaces is null or memory_replaces >= 0)
    and (memory_deletes is null or memory_deletes >= 0)
  ) not valid;

alter table public.ai_logs validate constraint ai_logs_memory_ops_check;

-- route_type: 20261116130000'deki son liste aynen korunur, "memory_revision" ve "memory_migration" eklenir.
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
      'weekly_review',
      'memory_revision',
      'memory_migration'
    )
  ) not valid;

alter table public.ai_logs validate constraint ai_logs_route_type_check;
