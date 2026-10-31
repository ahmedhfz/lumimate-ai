-- Data API rolleri için en az yetki.
-- anon public tablolarda hiçbir şey kullanmaz. authenticated tabloları okur; görev, etiket ve progress
-- yazmaları app_private security definer RPC'lerinden geçer, profilde yalnız kolon bazlı update kalır.
-- Eski tablolarda varsayılan ACL'den kalan TRUNCATE/REFERENCES/TRIGGER/MAINTAIN ve kullanılmayan DML
-- yetkileri burada kaldırılır. PostgREST bunları üretmese de gereksiz ayrıcalık olarak duruyorlardı.

revoke all on all tables in schema public from anon;

revoke truncate, references, trigger, maintain on all tables in schema public from authenticated;

-- Web bu tablolara doğrudan yazmaz (AI bağlamı yalnız habits, habit_logs ve goals okur).
-- Etiket yazmaları create/update_task_with_label, varsayılan kayıtlar bootstrap_user içinde yapılır.
revoke insert, update, delete on
  public.goals,
  public.habits,
  public.habit_logs,
  public.daily_checkins,
  public.daily_plans,
  public.daily_plan_blocks,
  public.task_labels,
  public.task_label_links,
  public.user_settings
from authenticated;

-- Migration'la açılacak yeni tablolar anon/authenticated için hiçbir yetkiyle doğmaz; her tablo
-- ihtiyaç duyduğu yetkiyi açıkça grant eder (hosted varsayılanı zaten yalnız Dxtm veriyordu).
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
