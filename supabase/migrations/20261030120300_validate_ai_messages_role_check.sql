-- ai_messages_role_check 20260614165445'te NOT VALID eklenmişti; yeni satırlar zaten kontrol ediliyor.
-- Hosted'daki eski satırlar yalnız 'user' ve 'assistant' olduğundan doğrulama güvenle geçer ve kısıt
-- artık bütün satırlar için garanti olur (SHARE UPDATE EXCLUSIVE kilidi; yazmaları bloklamaz).
alter table public.ai_messages validate constraint ai_messages_role_check;
