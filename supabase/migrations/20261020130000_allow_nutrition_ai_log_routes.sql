-- /api/nutrition/parse ai_logs satırları için öğün ve etiket ayrıştırma route_type değerlerini ekler.
-- Mevcut değerler aynen korunur; eski satırlar yeni check'i zaten sağlar.

alter table public.ai_logs
  drop constraint if exists ai_logs_route_type_check,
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
      'nutrition_label'
    )
  );
