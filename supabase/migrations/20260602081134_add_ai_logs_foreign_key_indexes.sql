-- Adds covering indexes for ai_logs foreign keys flagged by the Supabase performance advisor.

create index if not exists ai_logs_thread_id_idx
  on public.ai_logs (thread_id);

create index if not exists ai_logs_message_id_idx
  on public.ai_logs (message_id);
