-- Lumi asistanının araç çağrıları: yaptığı ya da onay bekleyen her eylemin kaydı.
--
-- Bu tablo log değil, sohbet geçmişi sınıfında veridir: sohbet (ai_threads) ya da kullanıcı mesajı silinince satırlar
-- da gider, asistan mesajı silinince yalnız bağ kopar. Kullanıcı ai_messages'a Data API üzerinden doğrudan yazabildiği
-- için eylem durumunun doğruluk kaynağı bu tablodur; authenticated tabloyu yalnız okur, bütün yazmalar aşağıdaki
-- app_private security definer RPC'leri ve public security invoker wrapper'ları üzerinden ve bir durum makinesiyle yapılır:
--
--   kayıt:    pending (onay bekliyor, expires_at zorunlu) | running (doğrudan çalışıyor)
--   sahiplen: pending -> running | rejected   (yalnız expires_at > now(); decided_at yazılır)
--             applied | undo_failed -> undoing (yalnız undo dolu ve undo_expires_at > now(); undo_started_at yazılır)
--   bitir:    running -> applied | failed ;  undoing -> undone | undo_failed
--
-- Süre dolması tembeldir: pending ve expires_at <= now() olan satır okuyan tarafça "expired" sayılır; ayrı bir iş yoktur.
-- ai_record_tool_call her çağrıda çağıranın eski satırlarında ham argümanları (args) ve geri alma verisini (undo)
-- temizler, süresi geçmiş pending satırları da "expired" olarak kalıcılaştırır. preview (kullanıcıya gösterilen özet)
-- ve result kalır.
--
-- Idempotency: (user_message_id, fingerprint) için failed/rejected/expired dışındaki durumlarda en fazla bir satır olur
-- (kısmi benzersiz indeks). Çakışan kayıt 23505 döner; başarısız/reddedilmiş/süresi geçmiş denemeden sonra yeniden
-- kayıt serbesttir.
--
-- Not: RPC'ler oturum sahibinin JWT'siyle çağrılır (uygulamada service-role istemcisi yok). Kullanıcı bu RPC'leri
-- Data API'den doğrudan da çağırabilir; sınırlar bu yüzden sahiplik, durum makinesi ve boyut kısıtlarıdır. args ve
-- undo sunucuda çalıştırılmadan önce araç şemasıyla yeniden doğrulanmalıdır.
--
-- ai_logs: araç döngüsü sayaçları (tool_calls, tool_writes, tool_failures, iterations) ve "ai_action" route_type'ı.
-- Ham hata metni loglanmaz (docs/AI_OBSERVABILITY.md); ai_tool_calls.error_code da boşluk içermeyen kısa bir koddur.

create schema if not exists app_private;

create table if not exists public.ai_tool_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  thread_id uuid not null,
  user_message_id uuid not null references public.ai_messages(id) on delete cascade,
  assistant_message_id uuid references public.ai_messages(id) on delete set null,
  provider_tool_use_id text check (
    provider_tool_use_id is null or char_length(provider_tool_use_id) between 1 and 100
  ),
  -- Enum değil: yeni araçlar migration gerektirmez.
  tool_name text not null check (tool_name ~ '^[a-z_]{1,64}$'),
  tool_version integer not null default 1 check (tool_version >= 1),
  risk text not null check (risk in ('direct', 'approval')),
  status text not null check (
    status in ('pending', 'running', 'applied', 'failed', 'rejected', 'expired', 'undoing', 'undone', 'undo_failed')
  ),
  fingerprint text not null check (char_length(fingerprint) between 1 and 64),
  args jsonb check (args is null or pg_column_size(args) <= 8192),
  preview jsonb not null default '{}'::jsonb check (pg_column_size(preview) <= 8192),
  result jsonb check (result is null or pg_column_size(result) <= 8192),
  undo jsonb check (undo is null or pg_column_size(undo) <= 8192),
  -- Ham hata metni değil kısa kod (ör. invalid_grant, google_403); boşluk kabul edilmez.
  error_code text check (error_code is null or error_code ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  expires_at timestamptz,
  undo_expires_at timestamptz,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  applied_at timestamptz,
  -- Son geri alma denemesinin başladığı an (applied | undo_failed -> undoing). Uygulama, uzun süre undoing kalan
  -- satırı (sunucu işlevi yarıda öldü) bu andan sayar; undo_failed'dan yeniden denemede yenilenir.
  undo_started_at timestamptz,
  undone_at timestamptz,
  -- ai_messages ile aynı desen: sohbet çağıranın değilse satır yazılamaz; sohbet silinince satır gider.
  foreign key (thread_id, user_id) references public.ai_threads(id, user_id) on delete cascade,
  constraint ai_tool_calls_pending_expiry_check check (status <> 'pending' or expires_at is not null),
  constraint ai_tool_calls_pending_risk_check check (status <> 'pending' or risk = 'approval'),
  constraint ai_tool_calls_undoing_started_check check (status <> 'undoing' or undo_started_at is not null)
);

-- Sohbet geçmişi okuması RLS ile (thread_id, user_id) eşitliğine dönüşür; bileşik FK'yı da karşılar.
create index if not exists ai_tool_calls_thread_user_created_idx
  on public.ai_tool_calls (thread_id, user_id, created_at desc);

-- Idempotency araması ve ai_link_tool_calls; user_message_id FK'sını da karşılar.
create index if not exists ai_tool_calls_user_message_fingerprint_idx
  on public.ai_tool_calls (user_message_id, fingerprint);

-- Aynı kullanıcı mesajı + parmak izi için en fazla bir etkin satır: eşzamanlı iki istekten ikincisi 23505 alır ve
-- uygulama mevcut satırı döndürür. Başarısız, reddedilmiş ve süresi geçmiş denemeler yeniden kayda engel değildir
-- (süresi geçmiş pending kartı ai_record_tool_call kayıttan hemen önce "expired" yapar).
create unique index if not exists ai_tool_calls_active_fingerprint_key
  on public.ai_tool_calls (user_message_id, fingerprint)
  where status not in ('failed', 'rejected', 'expired');

create index if not exists ai_tool_calls_assistant_message_idx
  on public.ai_tool_calls (assistant_message_id);

-- Tembel temizlik yalnız hâlâ ham veri taşıyan satırları tarar; user_id FK'sını da karşılar.
create index if not exists ai_tool_calls_user_payload_idx
  on public.ai_tool_calls (user_id)
  where args is not null or undo is not null;

alter table public.ai_tool_calls enable row level security;

revoke all on public.ai_tool_calls from public, anon, authenticated;
grant select on public.ai_tool_calls to authenticated;

drop policy if exists "ai_tool_calls_select_own" on public.ai_tool_calls;
create policy "ai_tool_calls_select_own"
on public.ai_tool_calls
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Hata kodları beslenme RPC'leriyle aynı: 42501 oturum yok, 22023 geçersiz parametre ya da geçiş,
-- P0002 satır/mesaj bulunamadı ya da çağırana ait değil.

create or replace function app_private.ai_record_tool_call(
  p_thread_id uuid,
  p_user_message_id uuid,
  p_provider_tool_use_id text,
  p_tool_name text,
  p_tool_version integer,
  p_risk text,
  p_status text,
  p_fingerprint text,
  p_args jsonb,
  p_preview jsonb,
  p_expires_at timestamptz
)
returns public.ai_tool_calls
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  saved_call public.ai_tool_calls;
begin
  if current_user_id is null then
    raise exception 'ai_record_tool_call requires an authenticated user' using errcode = '42501';
  end if;

  if p_status is null or p_status not in ('pending', 'running') then
    raise exception 'Tool call must start as pending or running' using errcode = '22023';
  end if;

  if p_status = 'pending' and (p_expires_at is null or p_expires_at <= now()) then
    raise exception 'Pending tool call needs a future expires_at' using errcode = '22023';
  end if;

  -- Kullanıcı mesajı çağırana ait, bu sohbette ve rolü user olmalı. ai_messages'ın bileşik FK'sı mesajın
  -- user_id'sinin sohbet sahibiyle aynı olmasını zaten garanti eder.
  if not exists (
    select 1
    from public.ai_messages message
    where message.id = p_user_message_id
      and message.thread_id = p_thread_id
      and message.user_id = current_user_id
      and message.role = 'user'
  ) then
    raise exception 'User message not found' using errcode = 'P0002';
  end if;

  -- Tembel temizlik (tek UPDATE): artık çalıştırılamayacak ya da geri alınamayacak satırlarda ham args/undo silinir.
  update public.ai_tool_calls
  set
    args = null,
    undo = null,
    status = case when status = 'pending' then 'expired' else status end
  where user_id = current_user_id
    and (args is not null or undo is not null)
    and (
      status in ('rejected', 'expired', 'failed', 'undone')
      or (status = 'pending' and expires_at <= now())
      or (status in ('applied', 'undo_failed') and (undo_expires_at is null or undo_expires_at < now()))
    );

  -- Aynı anahtarın süresi geçmiş kartı (args'ı boş olsa da) etkin sayılmasın: benzersiz indeks yeni kaydı engellemez.
  update public.ai_tool_calls
  set
    status = 'expired',
    args = null
  where user_message_id = p_user_message_id
    and fingerprint = p_fingerprint
    and user_id = current_user_id
    and status = 'pending'
    and expires_at <= now();

  -- Etkin bir eş satır varsa unique_violation (23505) olduğu gibi döner; uygulama mevcut satırı okur.
  begin
    insert into public.ai_tool_calls (
      user_id,
      thread_id,
      user_message_id,
      provider_tool_use_id,
      tool_name,
      tool_version,
      risk,
      status,
      fingerprint,
      args,
      preview,
      expires_at
    )
    values (
      current_user_id,
      p_thread_id,
      p_user_message_id,
      p_provider_tool_use_id,
      p_tool_name,
      coalesce(p_tool_version, 1),
      p_risk,
      p_status,
      p_fingerprint,
      p_args,
      coalesce(p_preview, '{}'::jsonb),
      case when p_status = 'pending' then p_expires_at end
    )
    returning * into saved_call;
  exception
    when check_violation or not_null_violation or numeric_value_out_of_range then
      raise exception 'Invalid tool call: %', sqlerrm using errcode = '22023';
    when foreign_key_violation then
      raise exception 'User message not found' using errcode = 'P0002';
  end;

  return saved_call;
end;
$$;

-- Sahiplenme tek atomik UPDATE'tir: eşzamanlı iki çağrıdan yalnız biri satırı alır, diğeri boş küme görür.
-- Satır yoksa, başkasınınsa, durumu p_from değilse ya da süresi geçmişse de boş küme döner. Onay/ret kararında
-- decided_at, geri almanın başlangıcında undo_started_at yazılır.
create or replace function app_private.ai_claim_tool_call(
  p_id uuid,
  p_from text,
  p_to text
)
returns setof public.ai_tool_calls
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  claimed_call public.ai_tool_calls;
begin
  if current_user_id is null then
    raise exception 'ai_claim_tool_call requires an authenticated user' using errcode = '42501';
  end if;

  if not coalesce(
    (p_from = 'pending' and p_to in ('running', 'rejected'))
    or (p_from in ('applied', 'undo_failed') and p_to = 'undoing'),
    false
  ) then
    raise exception 'Invalid tool call transition' using errcode = '22023';
  end if;

  update public.ai_tool_calls
  set
    status = p_to,
    decided_at = case when p_from = 'pending' then now() else decided_at end,
    undo_started_at = case when p_to = 'undoing' then now() else undo_started_at end
  where id = p_id
    and user_id = current_user_id
    and status = p_from
    and (
      (p_from = 'pending' and expires_at > now())
      or (p_from in ('applied', 'undo_failed') and undo is not null and undo_expires_at > now())
    )
  returning * into claimed_call;

  if found then
    return next claimed_call;
  end if;

  return;
end;
$$;

-- Çalışmayı ya da geri almayı sonuçlandırır. applied: result, undo, undo_expires_at ve applied_at yazılır
-- (undo yoksa undo_expires_at boş kalır). failed / undo_failed: error_code yazılır, undo_failed'da undo korunur
-- (pencere açıksa yeniden denenebilir). undone: undone_at yazılır, undo silinir; p_result verilirse result güncellenir.
create or replace function app_private.ai_finish_tool_call(
  p_id uuid,
  p_status text,
  p_result jsonb,
  p_undo jsonb,
  p_error_code text,
  p_undo_expires_at timestamptz
)
returns public.ai_tool_calls
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  expected_status text;
  finished_call public.ai_tool_calls;
begin
  if current_user_id is null then
    raise exception 'ai_finish_tool_call requires an authenticated user' using errcode = '42501';
  end if;

  expected_status := case p_status
    when 'applied' then 'running'
    when 'failed' then 'running'
    when 'undone' then 'undoing'
    when 'undo_failed' then 'undoing'
  end;

  if expected_status is null then
    raise exception 'Invalid tool call transition' using errcode = '22023';
  end if;

  if p_status = 'applied' and p_undo is not null and p_undo_expires_at is null then
    raise exception 'Undo data needs an undo_expires_at' using errcode = '22023';
  end if;

  begin
    update public.ai_tool_calls
    set
      status = p_status,
      result = case
        when p_status in ('applied', 'failed') then p_result
        when p_status = 'undone' then coalesce(p_result, result)
        else result
      end,
      undo = case
        when p_status = 'applied' then p_undo
        when p_status in ('failed', 'undone') then null
        else undo
      end,
      undo_expires_at = case
        when p_status = 'applied' then case when p_undo is null then null else p_undo_expires_at end
        else undo_expires_at
      end,
      error_code = case
        when p_status in ('failed', 'undo_failed') then p_error_code
        else null
      end,
      applied_at = case when p_status = 'applied' then now() else applied_at end,
      undone_at = case when p_status = 'undone' then now() else undone_at end
    where id = p_id
      and user_id = current_user_id
      and status = expected_status
    returning * into finished_call;
  exception
    when check_violation or not_null_violation then
      raise exception 'Invalid tool call result: %', sqlerrm using errcode = '22023';
  end;

  if finished_call.id is null then
    if exists (
      select 1
      from public.ai_tool_calls existing_call
      where existing_call.id = p_id
        and existing_call.user_id = current_user_id
    ) then
      raise exception 'Invalid tool call transition' using errcode = '22023';
    end if;

    raise exception 'Tool call not found' using errcode = 'P0002';
  end if;

  return finished_call;
end;
$$;

-- Bir kullanıcı mesajının henüz bağlanmamış araç çağrılarını, aynı sohbetteki asistan cevabına bağlar.
create or replace function app_private.ai_link_tool_calls(
  p_user_message_id uuid,
  p_assistant_message_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  current_user_id uuid := auth.uid();
  user_thread_id uuid;
  linked_count integer;
begin
  if current_user_id is null then
    raise exception 'ai_link_tool_calls requires an authenticated user' using errcode = '42501';
  end if;

  select message.thread_id
  into user_thread_id
  from public.ai_messages message
  where message.id = p_user_message_id
    and message.user_id = current_user_id
    and message.role = 'user';

  if user_thread_id is null then
    raise exception 'User message not found' using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.ai_messages message
    where message.id = p_assistant_message_id
      and message.user_id = current_user_id
      and message.thread_id = user_thread_id
      and message.role = 'assistant'
  ) then
    raise exception 'Assistant message not found' using errcode = 'P0002';
  end if;

  update public.ai_tool_calls
  set assistant_message_id = p_assistant_message_id
  where user_id = current_user_id
    and user_message_id = p_user_message_id
    and assistant_message_id is null;

  get diagnostics linked_count = row_count;

  return linked_count;
end;
$$;

revoke all on function app_private.ai_record_tool_call(uuid, uuid, text, text, integer, text, text, text, jsonb, jsonb, timestamptz) from public, anon;
revoke all on function app_private.ai_claim_tool_call(uuid, text, text) from public, anon;
revoke all on function app_private.ai_finish_tool_call(uuid, text, jsonb, jsonb, text, timestamptz) from public, anon;
revoke all on function app_private.ai_link_tool_calls(uuid, uuid) from public, anon;

grant execute on function app_private.ai_record_tool_call(uuid, uuid, text, text, integer, text, text, text, jsonb, jsonb, timestamptz) to authenticated;
grant execute on function app_private.ai_claim_tool_call(uuid, text, text) to authenticated;
grant execute on function app_private.ai_finish_tool_call(uuid, text, jsonb, jsonb, text, timestamptz) to authenticated;
grant execute on function app_private.ai_link_tool_calls(uuid, uuid) to authenticated;

create or replace function public.ai_record_tool_call(
  p_thread_id uuid,
  p_user_message_id uuid,
  p_provider_tool_use_id text,
  p_tool_name text,
  p_tool_version integer,
  p_risk text,
  p_status text,
  p_fingerprint text,
  p_args jsonb,
  p_preview jsonb,
  p_expires_at timestamptz
)
returns public.ai_tool_calls
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.ai_record_tool_call(
    p_thread_id,
    p_user_message_id,
    p_provider_tool_use_id,
    p_tool_name,
    p_tool_version,
    p_risk,
    p_status,
    p_fingerprint,
    p_args,
    p_preview,
    p_expires_at
  );
$$;

create or replace function public.ai_claim_tool_call(
  p_id uuid,
  p_from text,
  p_to text
)
returns setof public.ai_tool_calls
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select * from app_private.ai_claim_tool_call(p_id, p_from, p_to);
$$;

create or replace function public.ai_finish_tool_call(
  p_id uuid,
  p_status text,
  p_result jsonb,
  p_undo jsonb,
  p_error_code text,
  p_undo_expires_at timestamptz
)
returns public.ai_tool_calls
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.ai_finish_tool_call(
    p_id,
    p_status,
    p_result,
    p_undo,
    p_error_code,
    p_undo_expires_at
  );
$$;

create or replace function public.ai_link_tool_calls(
  p_user_message_id uuid,
  p_assistant_message_id uuid
)
returns integer
language sql
security invoker
set search_path = pg_catalog, public, app_private
as $$
  select app_private.ai_link_tool_calls(p_user_message_id, p_assistant_message_id);
$$;

revoke all on function public.ai_record_tool_call(uuid, uuid, text, text, integer, text, text, text, jsonb, jsonb, timestamptz) from public, anon;
revoke all on function public.ai_claim_tool_call(uuid, text, text) from public, anon;
revoke all on function public.ai_finish_tool_call(uuid, text, jsonb, jsonb, text, timestamptz) from public, anon;
revoke all on function public.ai_link_tool_calls(uuid, uuid) from public, anon;

grant execute on function public.ai_record_tool_call(uuid, uuid, text, text, integer, text, text, text, jsonb, jsonb, timestamptz) to authenticated;
grant execute on function public.ai_claim_tool_call(uuid, text, text) to authenticated;
grant execute on function public.ai_finish_tool_call(uuid, text, jsonb, jsonb, text, timestamptz) to authenticated;
grant execute on function public.ai_link_tool_calls(uuid, uuid) to authenticated;

-- ai_logs: araç döngüsü sayaçları. Kolonlar yeni ve boş olduğundan doğrulama anlıktır; desen NOT VALID + VALIDATE.
-- authenticated'ın ai_logs insert yetkisi tablo düzeyinde olduğu için yeni kolonlar ek grant istemez.
alter table public.ai_logs
  add column if not exists tool_calls integer,
  add column if not exists tool_writes integer,
  add column if not exists tool_failures integer,
  add column if not exists iterations integer;

alter table public.ai_logs
  drop constraint if exists ai_logs_tool_counts_check;

alter table public.ai_logs
  add constraint ai_logs_tool_counts_check check (
    (tool_calls is null or tool_calls >= 0)
    and (tool_writes is null or tool_writes >= 0)
    and (tool_failures is null or tool_failures >= 0)
    and (iterations is null or iterations >= 0)
  ) not valid;

alter table public.ai_logs validate constraint ai_logs_tool_counts_check;

-- route_type: 20261020130000'deki son liste aynen korunur, "ai_action" eklenir.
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
      'ai_action'
    )
  ) not valid;

alter table public.ai_logs validate constraint ai_logs_route_type_check;
