-- Adds explicit user memory storage for Phase 3.5.
-- Memory rows are user-owned personal data, so RLS remains the primary boundary.

create table if not exists public.user_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (
    type in (
      'preference',
      'behavior_pattern',
      'long_term_goal',
      'communication_style',
      'constraint'
    )
  ),
  content text not null check (char_length(btrim(content)) between 1 and 300),
  importance integer not null default 3 check (importance between 1 and 5),
  source text not null default 'explicit_user' check (
    source in (
      'explicit_user',
      'assistant_suggested',
      'manual_seed'
    )
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

drop trigger if exists set_user_memories_updated_at on public.user_memories;
create trigger set_user_memories_updated_at
before update on public.user_memories
for each row execute function public.set_updated_at();

create unique index if not exists user_memories_active_unique_idx
  on public.user_memories (user_id, type, lower(btrim(content)))
  where deleted_at is null;

create index if not exists user_memories_active_rank_idx
  on public.user_memories (user_id, importance desc, updated_at desc)
  where deleted_at is null;

alter table public.user_memories enable row level security;

-- Public schema Data API erişimi grant ister; RLS satır sınırını ayrıca uygular.
revoke all on public.user_memories from anon;
revoke all on public.user_memories from authenticated;

grant select, insert, update on public.user_memories to authenticated;

drop policy if exists "user_memories_select_own" on public.user_memories;
drop policy if exists "user_memories_insert_own" on public.user_memories;
drop policy if exists "user_memories_update_own" on public.user_memories;

-- Memory kişisel veri olduğu için tüm işlemler current auth user ownership'üne bağlıdır.
create policy "user_memories_select_own"
on public.user_memories
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "user_memories_insert_own"
on public.user_memories
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "user_memories_update_own"
on public.user_memories
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
