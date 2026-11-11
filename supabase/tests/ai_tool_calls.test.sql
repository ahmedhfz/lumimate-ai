create extension if not exists pgtap with schema extensions;

set search_path = public, extensions, pg_catalog;

select plan(86);

-- 80000000-...-0001 sahibi (A), ...-0002 başka kullanıcı (B), ...-0003 yalnız cascade kontrolü için (C).
-- Sohbetler: a01, a02 (A), b01 (B), c01 (C). Mesajlar: 1101 A/user, 1102 A/assistant, 1103 A/user (a01);
-- 1201 A/user, 1202 A/assistant (a02); 2101 B/user, 2102 B/assistant (b01); 3101 C/user (c01).
do $$
declare
  test_user uuid;
begin
  delete from auth.users
  where id in (
    '80000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000002',
    '80000000-0000-0000-0000-000000000003'
  );

  foreach test_user in array array[
    '80000000-0000-0000-0000-000000000001'::uuid,
    '80000000-0000-0000-0000-000000000002'::uuid,
    '80000000-0000-0000-0000-000000000003'::uuid
  ] loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'auth' and table_name = 'users' and column_name = 'instance_id'
    ) then
      insert into auth.users (
        id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      ) values (
        test_user,
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', test_user::text || '@ai-tool-calls.example.invalid', '', now(),
        '{}'::jsonb, '{}'::jsonb, now(), now()
      );
    else
      insert into auth.users (id) values (test_user);
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, false);
    perform public.bootstrap_user();
  end loop;

  perform set_config('request.jwt.claim.sub', '', false);

  insert into public.ai_threads (id, user_id, title) values
    ('80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000000001', 'A sohbet 1'),
    ('80000000-0000-0000-0000-000000000a02', '80000000-0000-0000-0000-000000000001', 'A sohbet 2'),
    ('80000000-0000-0000-0000-000000000b01', '80000000-0000-0000-0000-000000000002', 'B sohbet'),
    ('80000000-0000-0000-0000-000000000c01', '80000000-0000-0000-0000-000000000003', 'C sohbet');

  insert into public.ai_messages (id, thread_id, user_id, role, content) values
    ('80000000-0000-0000-0000-000000001101', '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000000001', 'user', 'yarın spor ekle'),
    ('80000000-0000-0000-0000-000000001102', '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000000001', 'assistant', 'ekledim'),
    ('80000000-0000-0000-0000-000000001103', '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000000001', 'user', 'bir de su'),
    ('80000000-0000-0000-0000-000000001201', '80000000-0000-0000-0000-000000000a02', '80000000-0000-0000-0000-000000000001', 'user', 'takvime bak'),
    ('80000000-0000-0000-0000-000000001202', '80000000-0000-0000-0000-000000000a02', '80000000-0000-0000-0000-000000000001', 'assistant', 'baktım'),
    ('80000000-0000-0000-0000-000000002101', '80000000-0000-0000-0000-000000000b01', '80000000-0000-0000-0000-000000000002', 'user', 'B mesajı'),
    ('80000000-0000-0000-0000-000000002102', '80000000-0000-0000-0000-000000000b01', '80000000-0000-0000-0000-000000000002', 'assistant', 'B cevabı'),
    ('80000000-0000-0000-0000-000000003101', '80000000-0000-0000-0000-000000000c01', '80000000-0000-0000-0000-000000000003', 'user', 'C mesajı');
end;
$$;

create temporary table tool_ids (
  label text primary key,
  id uuid not null
);
grant select, insert on tool_ids to authenticated;

-- Şema, RLS ve yetki sınırları.
select ok(
  (select relrowsecurity from pg_class where oid = 'public.ai_tool_calls'::regclass),
  'ai_tool_calls has RLS enabled'
);
select is(
  (
    select string_agg(policyname || ':' || cmd || ':' || array_to_string(roles, ','), ' ')
    from pg_policies
    where schemaname = 'public' and tablename = 'ai_tool_calls'
  ),
  'ai_tool_calls_select_own:SELECT:authenticated',
  'ai_tool_calls only has an authenticated select policy'
);
select ok(
  has_table_privilege('authenticated', 'public.ai_tool_calls', 'select')
  and not has_table_privilege('authenticated', 'public.ai_tool_calls', 'insert')
  and not has_table_privilege('authenticated', 'public.ai_tool_calls', 'update')
  and not has_table_privilege('authenticated', 'public.ai_tool_calls', 'delete')
  and not has_table_privilege('authenticated', 'public.ai_tool_calls', 'truncate')
  and not has_any_column_privilege('authenticated', 'public.ai_tool_calls', 'insert')
  and not has_any_column_privilege('authenticated', 'public.ai_tool_calls', 'update'),
  'authenticated can only select ai_tool_calls'
);
select ok(
  not has_table_privilege('anon', 'public.ai_tool_calls', 'select,insert,update,delete,truncate,references,trigger')
  and not has_any_column_privilege('anon', 'public.ai_tool_calls', 'select,insert,update,references'),
  'anon has no privilege on ai_tool_calls'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace)
      and proc.proname in ('ai_record_tool_call', 'ai_claim_tool_call', 'ai_finish_tool_call', 'ai_link_tool_calls')
      and has_function_privilege('authenticated', proc.oid, 'execute')
      and not has_function_privilege('anon', proc.oid, 'execute')
      and not has_function_privilege('public', proc.oid, 'execute')
  ),
  8::bigint,
  'tool call RPCs and private bodies are executable by authenticated only'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'app_private'::regnamespace
      and proc.proname in ('ai_record_tool_call', 'ai_claim_tool_call', 'ai_finish_tool_call', 'ai_link_tool_calls')
      and proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  4::bigint,
  'private tool call RPCs are security definer with a fixed search_path'
);
select is(
  (
    select count(*)::bigint
    from pg_proc proc
    where proc.pronamespace = 'public'::regnamespace
      and proc.proname in ('ai_record_tool_call', 'ai_claim_tool_call', 'ai_finish_tool_call', 'ai_link_tool_calls')
      and not proc.prosecdef
      and proc.proconfig = array['search_path=pg_catalog, public, app_private']
  ),
  4::bigint,
  'public tool call wrappers are security invoker'
);

-- Sahip (A) olarak kayıt.
do $$
begin
  perform set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select lives_ok(
  $$
    insert into tool_ids (label, id)
    select 'pending1', id
    from public.ai_record_tool_call(
      '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
      'toolu_pending1', 'create_task', 1, 'approval', 'pending', 'fp-pending1',
      '{"title": "Spor"}'::jsonb, '{"summary": "Görev ekle: Spor"}'::jsonb, now() + interval '10 minutes'
    )
  $$,
  'owner can record a pending approval tool call'
);
select is(
  (
    select status || ':' || risk || ':' || user_id || ':' || (expires_at > now())::text || ':' || (decided_at is null)::text
    from public.ai_tool_calls
    where id = (select id from tool_ids where label = 'pending1')
  ),
  'pending:approval:80000000-0000-0000-0000-000000000001:true:true',
  'pending tool call is stored for the caller with its expiry'
);

insert into tool_ids (label, id)
select 'running1', id
from public.ai_record_tool_call(
  '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
  'toolu_running1', 'add_water', null, 'direct', 'running', 'fp-running1',
  '{"amount_ml": 250}'::jsonb, null, now() + interval '10 minutes'
);

select is(
  (
    select tool_version || ':' || preview::text || ':' || (expires_at is null)::text
    from public.ai_tool_calls
    where id = (select id from tool_ids where label = 'running1')
  ),
  '1:{}:true',
  'running tool call defaults version and preview and ignores expires_at'
);

insert into tool_ids (label, id)
select label, id
from (
  select 'running2' as label, (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'complete_task', 2, 'direct', 'running', 'fp-running2', '{"task_id": "x"}'::jsonb, '{}'::jsonb, null
  )).id
  union all
  select 'pending2', (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'delete_task', 1, 'approval', 'pending', 'fp-pending2', '{"task_id": "y"}'::jsonb, '{}'::jsonb, now() + interval '10 minutes'
  )).id
) as recorded;

select is(
  (select count(*)::bigint from public.ai_tool_calls),
  4::bigint,
  'owner sees own tool calls'
);

select throws_ok(
  $$
    insert into public.ai_tool_calls (user_id, thread_id, user_message_id, tool_name, risk, status, fingerprint)
    values (
      '80000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
      'create_task', 'direct', 'applied', 'forged'
    )
  $$,
  '42501', null, 'owner cannot insert tool calls directly'
);
select throws_ok(
  $$update public.ai_tool_calls set status = 'applied'$$,
  '42501', null, 'owner cannot update tool calls directly'
);
select throws_ok(
  $$delete from public.ai_tool_calls$$,
  '42501', null, 'owner cannot delete tool calls directly'
);

-- Sahiplik: başkasının sohbeti/mesajı, yanlış sohbet ya da asistan mesajı reddedilir.
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000b01', '80000000-0000-0000-0000-000000002101',
    null, 'create_task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  'P0002', null, 'owner cannot record on another user thread and message'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000002101',
    null, 'create_task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  'P0002', null, 'owner cannot attach another user message to an own thread'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a02', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  'P0002', null, 'user message must belong to the given thread'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001102',
    null, 'create_task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  'P0002', null, 'an assistant message cannot be the user message'
);

-- Başlangıç durumu ve kısıtlar.
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'applied', 'fp', null, null, null
  )$$,
  '22023', null, 'a tool call cannot start as applied'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'approval', 'pending', 'fp', null, null, null
  )$$,
  '22023', null, 'a pending tool call needs expires_at'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'approval', 'pending', 'fp', null, null, now() - interval '1 second'
  )$$,
  '22023', null, 'a pending tool call cannot already be expired'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'pending', 'fp', null, null, now() + interval '1 minute'
  )$$,
  '22023', null, 'only approval-risk tool calls can wait for approval'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'auto', 'running', 'fp', null, null, null
  )$$,
  '22023', null, 'an unknown risk is rejected'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'Create-Task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  '22023', null, 'tool name must be lowercase snake case'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, repeat('a', 65), 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  '22023', null, 'tool name longer than 64 characters is rejected'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'running', repeat('f', 65), null, null, null
  )$$,
  '22023', null, 'fingerprint longer than 64 characters is rejected'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    repeat('t', 101), 'create_task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  '22023', null, 'provider tool use id longer than 100 characters is rejected'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'running', 'fp', jsonb_build_object('title', repeat('a', 9000)), null, null
  )$$,
  '22023', null, 'args above 8 KB are rejected'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'running', 'fp', null, jsonb_build_object('summary', repeat('a', 9000)), null
  )$$,
  '22023', null, 'preview above 8 KB is rejected'
);

-- Durum makinesi: onay, çift sahiplenme, geçersiz geçişler.
select is(
  (
    select status || ':' || (decided_at is not null)::text || ':' || (undo_started_at is null)::text
    from public.ai_claim_tool_call((select id from tool_ids where label = 'pending1'), 'pending', 'running')
  ),
  'running:true:true',
  'approving a pending tool call claims it as running'
);
select is(
  (select count(*)::bigint from public.ai_claim_tool_call((select id from tool_ids where label = 'pending1'), 'pending', 'running')),
  0::bigint,
  'a second claim of the same tool call returns nothing'
);
select throws_ok(
  $$select * from public.ai_claim_tool_call((select id from tool_ids where label = 'pending1'), 'running', 'applied')$$,
  '22023', null, 'claim rejects running -> applied'
);
select throws_ok(
  $$select * from public.ai_claim_tool_call((select id from tool_ids where label = 'pending2'), 'pending', 'undoing')$$,
  '22023', null, 'claim rejects pending -> undoing'
);
select throws_ok(
  $$select * from public.ai_claim_tool_call((select id from tool_ids where label = 'pending2'), null, 'running')$$,
  '22023', null, 'claim rejects a null source status'
);

select is(
  (
    select status || ':' || (applied_at is not null)::text || ':' || (undo ->> 'task_id') || ':' || (undo_expires_at > now())::text
      || ':' || (result ->> 'task_id')
    from public.ai_finish_tool_call(
      (select id from tool_ids where label = 'pending1'), 'applied',
      '{"task_id": "t-1"}'::jsonb, '{"task_id": "t-1"}'::jsonb, null, now() + interval '10 minutes'
    )
  ),
  'applied:true:t-1:true:t-1',
  'finishing a running tool call as applied stores result and undo'
);
select throws_ok(
  $$select public.ai_finish_tool_call((select id from tool_ids where label = 'pending1'), 'applied', null, null, null, null)$$,
  '22023', null, 'an applied tool call cannot be finished again'
);
select throws_ok(
  $$select public.ai_finish_tool_call((select id from tool_ids where label = 'running1'), 'running', null, null, null, null)$$,
  '22023', null, 'finish rejects an unknown target status'
);
select throws_ok(
  $$select public.ai_finish_tool_call((select id from tool_ids where label = 'running1'), 'applied', null, '{"x": 1}'::jsonb, null, null)$$,
  '22023', null, 'undo data needs an undo expiry'
);
select throws_ok(
  $$select public.ai_finish_tool_call('80000000-0000-0000-0000-00000000ffff', 'applied', null, null, null, null)$$,
  'P0002', null, 'finishing an unknown tool call is not found'
);

select is(
  (
    select status || ':' || error_code || ':' || (undo is null)::text
    from public.ai_finish_tool_call((select id from tool_ids where label = 'running1'), 'failed', null, null, 'provider_timeout', null)
  ),
  'failed:provider_timeout:true',
  'finishing a running tool call as failed stores a short error code'
);
select throws_ok(
  $$select public.ai_finish_tool_call((select id from tool_ids where label = 'running2'), 'failed', null, null, 'Task not found for id x', null)$$,
  '22023', null, 'raw error text is rejected as an error code'
);
select throws_ok(
  $$select public.ai_finish_tool_call(
    (select id from tool_ids where label = 'running2'), 'applied', jsonb_build_object('x', repeat('a', 9000)), null, null, null
  )$$,
  '22023', null, 'result above 8 KB is rejected'
);
select is(
  (
    select status || ':' || (undo is null)::text || ':' || (undo_expires_at is null)::text
    from public.ai_finish_tool_call(
      (select id from tool_ids where label = 'running2'), 'applied', '{"ok": true}'::jsonb, null, null, now() + interval '10 minutes'
    )
  ),
  'applied:true:true',
  'an applied tool call without undo data has no undo window'
);
select is(
  (select count(*)::bigint from public.ai_claim_tool_call((select id from tool_ids where label = 'running2'), 'applied', 'undoing')),
  0::bigint,
  'a tool call without undo data cannot be undone'
);

-- Geri alma: applied -> undoing -> undo_failed -> undoing -> undone.
select is(
  (
    select status || ':' || (undo_started_at = now())::text
    from public.ai_claim_tool_call((select id from tool_ids where label = 'pending1'), 'applied', 'undoing')
  ),
  'undoing:true',
  'an applied tool call with undo data can be claimed for undo and records when the undo started'
);
select is(
  (
    select status || ':' || error_code || ':' || (undo is not null)::text
    from public.ai_finish_tool_call((select id from tool_ids where label = 'pending1'), 'undo_failed', null, null, 'google_503', null)
  ),
  'undo_failed:google_503:true',
  'a failed undo keeps the undo data for a retry'
);
select is(
  (
    select status || ':' || (undo_started_at = now())::text
    from public.ai_claim_tool_call((select id from tool_ids where label = 'pending1'), 'undo_failed', 'undoing')
  ),
  'undoing:true',
  'a failed undo can be retried while the undo window is open and restarts the undo clock'
);
select is(
  (
    select status || ':' || (undo is null)::text || ':' || (undone_at is not null)::text || ':' || (error_code is null)::text
      || ':' || (result ->> 'task_id')
    from public.ai_finish_tool_call((select id from tool_ids where label = 'pending1'), 'undone', null, null, null, null)
  ),
  'undone:true:true:true:t-1',
  'finishing an undo clears undo data and keeps the original result'
);

-- Red ve süre dolması.
select is(
  (
    select status || ':' || (decided_at is not null)::text
    from public.ai_claim_tool_call((select id from tool_ids where label = 'pending2'), 'pending', 'rejected')
  ),
  'rejected:true',
  'a pending tool call can be rejected'
);

insert into tool_ids (label, id)
select label, id
from (
  select 'pending3' as label, (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'delete_task', 1, 'approval', 'pending', 'fp-pending3', '{"task_id": "z"}'::jsonb, '{}'::jsonb, now() + interval '10 minutes'
  )).id
  union all
  select 'running3', (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'running', 'fp-running3', '{"title": "Kitap"}'::jsonb, '{}'::jsonb, null
  )).id
) as recorded;

do $$
begin
  perform public.ai_finish_tool_call(
    (select id from tool_ids where label = 'running3'), 'applied',
    '{"task_id": "t-3"}'::jsonb, '{"task_id": "t-3"}'::jsonb, null, now() + interval '10 minutes'
  );
end;
$$;

reset role;
update public.ai_tool_calls
set expires_at = now() - interval '1 minute'
where id = (select id from tool_ids where label = 'pending3');
update public.ai_tool_calls
set undo_expires_at = now() - interval '1 minute'
where id = (select id from tool_ids where label = 'running3');
set role authenticated;

select is(
  (select count(*)::bigint from public.ai_claim_tool_call((select id from tool_ids where label = 'pending3'), 'pending', 'running')),
  0::bigint,
  'an expired pending tool call cannot be approved'
);
select is(
  (select count(*)::bigint from public.ai_claim_tool_call((select id from tool_ids where label = 'pending3'), 'pending', 'rejected')),
  0::bigint,
  'an expired pending tool call cannot be rejected'
);
select is(
  (select count(*)::bigint from public.ai_claim_tool_call((select id from tool_ids where label = 'running3'), 'applied', 'undoing')),
  0::bigint,
  'an applied tool call cannot be undone after its undo window'
);

-- Bağlama: kullanıcı mesajının bütün bağsız satırları aynı sohbetteki asistan cevabına bağlanır.
insert into tool_ids (label, id)
select label, id
from (
  select 'pending4' as label, (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'delete_task', 1, 'approval', 'pending', 'fp-pending4', '{"task_id": "w"}'::jsonb, '{}'::jsonb, now() + interval '10 minutes'
  )).id
  union all
  select 'running4', (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_event', 1, 'direct', 'running', 'fp-running4', '{"title": "Toplantı"}'::jsonb, '{}'::jsonb, null
  )).id
  union all
  select 'running5', (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001101',
    null, 'create_task', 1, 'direct', 'running', 'fp-running5', '{"title": "Yürüyüş"}'::jsonb, '{}'::jsonb, null
  )).id
  union all
  select 'u2row', (public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a02', '80000000-0000-0000-0000-000000001201',
    null, 'list_events', 1, 'direct', 'running', 'fp-u2row', '{"day": "2026-11-12"}'::jsonb, '{}'::jsonb, null
  )).id
) as recorded;

do $$
begin
  perform public.ai_finish_tool_call(
    (select id from tool_ids where label = 'running5'), 'applied',
    '{"task_id": "t-5"}'::jsonb, '{"task_id": "t-5"}'::jsonb, null, now() + interval '10 minutes'
  );
end;
$$;

select is(
  (
    select count(*)::bigint
    from public.ai_tool_calls
    where user_message_id = '80000000-0000-0000-0000-000000001101'
      and fingerprint = 'fp-running4'
  ),
  1::bigint,
  'tool calls can be looked up by user message and fingerprint'
);
select throws_ok(
  $$select public.ai_link_tool_calls('80000000-0000-0000-0000-000000001101', '80000000-0000-0000-0000-000000001202')$$,
  'P0002', null, 'link rejects an assistant message from another thread'
);
select throws_ok(
  $$select public.ai_link_tool_calls('80000000-0000-0000-0000-000000001101', '80000000-0000-0000-0000-000000001103')$$,
  'P0002', null, 'link rejects a user message as the assistant message'
);
select throws_ok(
  $$select public.ai_link_tool_calls('80000000-0000-0000-0000-000000001101', '80000000-0000-0000-0000-000000002102')$$,
  'P0002', null, 'link rejects another user assistant message'
);
select is(
  public.ai_link_tool_calls('80000000-0000-0000-0000-000000001101', '80000000-0000-0000-0000-000000001102'),
  9,
  'link attaches every unlinked tool call of the user message'
);
select is(
  public.ai_link_tool_calls('80000000-0000-0000-0000-000000001101', '80000000-0000-0000-0000-000000001102'),
  0,
  'linking again attaches nothing'
);
select is(
  (
    select count(*)::bigint
    from public.ai_tool_calls
    where assistant_message_id = '80000000-0000-0000-0000-000000001102'
  ),
  9::bigint,
  'linked tool calls point at the assistant message'
);

-- Başka kullanıcı (B) A'nın satırlarını göremez ve değiştiremez.
do $$
begin
  perform set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000002', false);
end;
$$;

select is(
  (select count(*)::bigint from public.ai_tool_calls),
  0::bigint,
  'another user sees no tool calls of the owner'
);
select is(
  (select count(*)::bigint from public.ai_claim_tool_call((select id from tool_ids where label = 'pending4'), 'pending', 'running')),
  0::bigint,
  'another user cannot approve the owner tool call'
);
select throws_ok(
  $$select public.ai_finish_tool_call((select id from tool_ids where label = 'running4'), 'applied', null, null, null, null)$$,
  'P0002', null, 'another user cannot finish the owner tool call'
);
select throws_ok(
  $$select public.ai_link_tool_calls('80000000-0000-0000-0000-000000001103', '80000000-0000-0000-0000-000000001102')$$,
  'P0002', null, 'another user cannot link the owner messages'
);
select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001103',
    null, 'create_task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  'P0002', null, 'another user cannot record on the owner thread'
);

-- B'nin kendi bitmiş satırı A'nın temizliğinden etkilenmez.
insert into tool_ids (label, id)
select 'b_failed', id
from public.ai_record_tool_call(
  '80000000-0000-0000-0000-000000000b01', '80000000-0000-0000-0000-000000002101',
  null, 'create_task', 1, 'direct', 'running', 'fp-b', '{"title": "B"}'::jsonb, '{}'::jsonb, null
);
do $$
begin
  perform public.ai_finish_tool_call((select id from tool_ids where label = 'b_failed'), 'failed', null, null, 'provider_error', null);
end;
$$;

-- Tembel temizlik: A'nın yeni kaydı, artık çalıştırılamayacak/geri alınamayacak satırlarda args/undo'yu siler.
do $$
begin
  perform set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000001', false);
end;
$$;

insert into tool_ids (label, id)
select 'cleanup_trigger', id
from public.ai_record_tool_call(
  '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001103',
  null, 'add_water', 1, 'direct', 'running', 'fp-cleanup', '{"amount_ml": 200}'::jsonb, '{}'::jsonb, null
);

select is(
  (
    select string_agg(
      tool_ids.label || '=' || call.status || ':' || (call.args is not null)::text || ':' || (call.undo is not null)::text,
      ',' order by tool_ids.label
    )
    from tool_ids
    join public.ai_tool_calls call on call.id = tool_ids.id
    where tool_ids.label in (
      'pending1', 'pending2', 'pending3', 'pending4', 'running1', 'running2', 'running3', 'running4', 'running5'
    )
  ),
  'pending1=undone:false:false,pending2=rejected:false:false,pending3=expired:false:false,pending4=pending:true:false,'
    || 'running1=failed:false:false,running2=applied:false:false,running3=applied:false:false,'
    || 'running4=running:true:false,running5=applied:true:true',
  'lazy cleanup clears args and undo only where they can no longer be used'
);
select is(
  (
    select (preview ->> 'summary') || ':' || (result ->> 'task_id')
    from public.ai_tool_calls
    where id = (select id from tool_ids where label = 'pending1')
  ),
  'Görev ekle: Spor:t-1',
  'lazy cleanup keeps preview and result'
);

-- Idempotency: aynı kullanıcı mesajı + parmak izi için tek etkin satır.
insert into tool_ids (label, id)
select 'dup_a', id
from public.ai_record_tool_call(
  '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001103',
  null, 'create_task', 1, 'approval', 'pending', 'fp-dup', null, '{}'::jsonb, now() + interval '10 minutes'
);

select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001103',
    null, 'create_task', 1, 'direct', 'running', 'fp-dup', null, null, null
  )$$,
  '23505', null, 'an active tool call with the same fingerprint cannot be recorded twice'
);

reset role;
update public.ai_tool_calls
set expires_at = now() - interval '1 minute'
where id = (select id from tool_ids where label = 'dup_a');
set role authenticated;

select lives_ok(
  $$
    insert into tool_ids (label, id)
    select 'dup_b', id
    from public.ai_record_tool_call(
      '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001103',
      null, 'create_task', 1, 'direct', 'running', 'fp-dup', null, null, null
    )
  $$,
  'an expired pending card does not block a new attempt'
);
select is(
  (select status from public.ai_tool_calls where id = (select id from tool_ids where label = 'dup_a')),
  'expired',
  'the expired card is stored as expired'
);

do $$
begin
  perform public.ai_finish_tool_call((select id from tool_ids where label = 'dup_b'), 'failed', null, null, 'provider_error', null);
end;
$$;

select lives_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a01', '80000000-0000-0000-0000-000000001103',
    null, 'create_task', 1, 'direct', 'running', 'fp-dup', null, null, null
  )$$,
  'a failed attempt can be retried'
);

reset role;

select throws_ok(
  $$update public.ai_tool_calls set status = 'undoing', undo_started_at = null where id = (select id from tool_ids where label = 'running5')$$,
  '23514', null, 'an undoing tool call needs undo_started_at'
);

select is(
  (select (args is not null)::text || ':' || status from public.ai_tool_calls where id = (select id from tool_ids where label = 'b_failed')),
  'true:failed',
  'lazy cleanup only touches the caller rows'
);

-- Cascade: asistan mesajı silinince bağ kopar, kullanıcı mesajı ya da sohbet silinince satırlar gider.
delete from public.ai_messages
where id = '80000000-0000-0000-0000-000000001102';

select is(
  (
    select count(*)::bigint
    from public.ai_tool_calls
    where user_message_id = '80000000-0000-0000-0000-000000001101'
      and assistant_message_id is null
  ),
  9::bigint,
  'deleting the assistant message keeps tool calls and clears the link'
);

delete from public.ai_messages
where id = '80000000-0000-0000-0000-000000001201';

select is(
  (select count(*)::bigint from public.ai_tool_calls where id = (select id from tool_ids where label = 'u2row')),
  0::bigint,
  'deleting the user message deletes its tool calls'
);

do $$
begin
  perform set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select lives_ok(
  $$delete from public.ai_threads where id = '80000000-0000-0000-0000-000000000a01'$$,
  'owner can delete a thread with tool calls'
);

reset role;

select is(
  (select count(*)::bigint from public.ai_tool_calls where thread_id = '80000000-0000-0000-0000-000000000a01'),
  0::bigint,
  'deleting the thread deletes its tool calls'
);

do $$
begin
  perform set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000003', false);
  perform public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000c01', '80000000-0000-0000-0000-000000003101',
    null, 'create_task', 1, 'direct', 'running', 'fp-c', '{"title": "C"}'::jsonb, '{}'::jsonb, null
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select is(
  (select count(*)::bigint from public.ai_tool_calls where user_id = '80000000-0000-0000-0000-000000000003'),
  1::bigint,
  'cascade user has a tool call before deletion'
);

delete from auth.users
where id = '80000000-0000-0000-0000-000000000003';

select is(
  (select count(*)::bigint from public.ai_tool_calls where user_id = '80000000-0000-0000-0000-000000000003'),
  0::bigint,
  'deleting the auth user deletes the tool calls'
);

-- ai_logs: ai_action route_type'ı ve araç döngüsü sayaçları.
select ok(
  (
    select bool_and(convalidated)
    from pg_constraint
    where conrelid = 'public.ai_logs'::regclass
      and conname in ('ai_logs_route_type_check', 'ai_logs_tool_counts_check')
    having count(*) = 2
  ),
  'ai_logs route type and tool counter checks are validated'
);

do $$
begin
  perform set_config('request.jwt.claim.sub', '80000000-0000-0000-0000-000000000001', false);
end;
$$;
set role authenticated;

select lives_ok(
  $$
    insert into public.ai_logs (
      user_id, thread_id, route, route_type, success, tool_calls, tool_writes, tool_failures, iterations
    ) values (
      '80000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000a02', '/api/ai/chat', 'ai_action',
      true, 3, 2, 1, 2
    )
  $$,
  'ai_logs accepts ai_action rows with tool counters'
);
select lives_ok(
  $$
    insert into public.ai_logs (user_id, route_type, success)
    values ('80000000-0000-0000-0000-000000000001', 'normal_chat', true)
  $$,
  'ai_logs keeps accepting existing route types without tool counters'
);
select throws_ok(
  $$
    insert into public.ai_logs (user_id, route_type, success, tool_calls)
    values ('80000000-0000-0000-0000-000000000001', 'ai_action', false, -1)
  $$,
  '23514', null, 'ai_logs rejects negative tool counters'
);
select throws_ok(
  $$
    insert into public.ai_logs (user_id, route_type, success)
    values ('80000000-0000-0000-0000-000000000001', 'ai_unknown', false)
  $$,
  '23514', null, 'ai_logs still rejects unknown route types'
);

-- Oturumsuz çağrılar ve anon rolü.
do $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select throws_ok(
  $$select public.ai_record_tool_call(
    '80000000-0000-0000-0000-000000000a02', '80000000-0000-0000-0000-000000001202',
    null, 'create_task', 1, 'direct', 'running', 'fp', null, null, null
  )$$,
  '42501', null, 'tool call RPCs require an authenticated user'
);

reset role;
set role anon;

select throws_ok(
  $$select * from public.ai_claim_tool_call('80000000-0000-0000-0000-00000000ffff', 'pending', 'running')$$,
  '42501', null, 'anon cannot execute tool call RPCs'
);
select throws_ok(
  $$select count(*) from public.ai_tool_calls$$,
  '42501', null, 'anon cannot read ai_tool_calls'
);

reset role;

do $$
begin
  delete from auth.users
  where id in (
    '80000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000002'
  );
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

select * from finish();
