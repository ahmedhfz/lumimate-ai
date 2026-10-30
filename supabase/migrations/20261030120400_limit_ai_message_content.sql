-- ai_messages: içerik uzunluğu veritabanında da sınırlanır ve authenticated yalnız chat route'unun yazdığı kolonlara
-- insert edebilir. Kullanıcı kendi thread'ine Data API üzerinden doğrudan yazabildiği için dev içerik hem depoya hem de
-- geçmiş olarak modele (sağlayıcı maliyeti) gidebiliyordu; id/created_at elle verilerek geçmişin sırası da
-- değiştirilebiliyordu.
-- Sınırlar: kullanıcı 1200 (apps/web/lib/ai/today-assistant.ts MAX_USER_MESSAGE_LENGTH; route yeni mesajı bununla keser),
-- asistan 64000 (16000 max_tokens tavanının üstünde pay). Hosted'daki mevcut satırlar bu sınırların çok altında
-- olduğundan doğrulama geçer; NOT VALID + VALIDATE doğrulamayı yazmaları bloklamayan kilitle yapar.

alter table public.ai_messages
  drop constraint if exists ai_messages_content_length_check;

alter table public.ai_messages
  add constraint ai_messages_content_length_check
  check (char_length(content) <= case when role = 'user' then 1200 else 64000 end) not valid;

alter table public.ai_messages validate constraint ai_messages_content_length_check;

-- Route'un insert ettiği kolonlar (apps/web/app/api/ai/chat/route.ts); id ve created_at varsayılandan gelir.
-- Asistan insert'indeki `.select('id')` için tablo düzeyindeki SELECT yetkisi korunur.
revoke insert on public.ai_messages from authenticated;
grant insert (thread_id, user_id, role, content, model, token_count, metadata) on public.ai_messages to authenticated;
