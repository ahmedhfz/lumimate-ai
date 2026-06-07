# Current Status

Son güncelleme: 2026-06-07

Bu dosya repo ve ürünün güncel durum özetidir. Kalıcı mimari detayları `ARCHITECTURE.md`, canlı/env doğrulamaları `ENVIRONMENT_STATUS.md`, phase yönü `ROADMAP.md` içinde tutulur.

## Aktif Çalışma Yönü

- MVP stabilization devam ediyor.
- Phase 2 görsel/product polish büyük ölçüde designer-owned veya paralel ilerleyebilir.
- Aktif engineering odağı business logic, stability, AI/context/memory/observability ve mevcut MVP flow'larının sağlamlaştırılmasıdır.
- Büyük visual redesign veya UI overhaul açıkça istenmedikçe yapılmayacak.
- Gelecek ürün alanları `FUTURE_PRODUCT_AREAS.md` içinde backlog seviyesinde tutulacak.

## Tamamlanmış Ana Sistemler

- Next.js 15 App Router tabanlı web app.
- Supabase Auth tabanlı login, signup, verify email, forgot/reset password ve OAuth callback route'ları.
- Server-side dashboard route protection ve geçerli session için root/login dashboard redirect.
- Today, Plan, Streak, Reports, Suggestions ve Settings dashboard route'ları.
- Task list, CRUD, completion ve undo akışları.
- Task completion sonrası XP/rank/streak etkisini RPC üzerinden yöneten Supabase data layer.
- Phase 3.7.1 Data Integrity Lockdown migration: task direct write grant/policy yüzeyi kapatıldı; profile progress alanları system-owned kalacak şekilde client update yetkisi daraltıldı.
- Task-derived Reports, Streak ve Suggestions yüzeyleri.
- Server-side Gemini chat route'u.
- AI chat thread/message persistence.
- Today AI chat içinde açılır/kapanır gün gruplu sohbet geçmişi, geçmiş thread seçimi, aynı gün çoklu sohbet ve ilk mesajdan türetilen konu başlığı desteği.
- Context-aware AI chat builder.
- Explicit Memory v1: sadece açık hatırla/unut komutları ve Settings içinden manuel memory yönetimi.
- `ai_logs` tablosu ile AI observability MVP.
- Sentry runtime exception monitoring kurulumu.
- Playwright AI chat/memory/observability smoke test altyapısı.
- Responsive dashboard layout: desktop sidebar, mobile floating navigation.

## Kısmen Mevcut / Eksik Sistemler

- Habits, goals, daily check-ins, daily plans ve daily plan blocks schema içinde var; görünür user-facing flow doğrulanmış değil.
- Daily plan generation görünür ürün akışı olarak mevcut değil.
- Settings içinde AI/bellek yönetimi Supabase-backed; appearance/density tercihleri localStorage-backed.
- Rank seed SVG asset path'leri referanslıyor; `public/assets/rank` altında gerçek rank SVG seti yok.
- AI tool calling production-ready değil; yalnızca plan dokümanı var.
- Subscription/pricing/payment yok.
- Onboarding flow ürün backlog'unda; mevcut MVP route setinde doğrulanmış ayrı onboarding yok.
- Native mobile, finance, health ve partner rewards implementation yok.

## Public Beta Öncesi Blockerlar

- Supabase leaked password protection ayarı public beta öncesi dashboard üzerinden açılmalı veya bilinçli risk olarak kabul edilmeli.
- Hosted migration history ile lokal legacy migration dosyaları arasındaki `001`-`008` baseline farkı yeni ortam bootstrap öncesi ayrıca temizlenmeli/netleştirilmeli.
- Rank asset stratejisi çözülmeli veya seed/UI fallback uyumu netleştirilmeli.

## Son Kapanan Beta Riskleri

- Production signup, login, verify email mailbox teslimi, forgot/reset başlangıcı ve Google OAuth callback akışı 2026-06-06 smoke/manual doğrulama ile geçti.
- Task create/edit/delete/complete/undo ve XP/rank/streak etkisi 2026-06-06 E2E kullanıcıyla doğrulandı.
- `/api/ai/chat` authenticated/unauthenticated guard, explicit memory, auth session redirect ve `ai_logs` smoke 2026-06-07 `npm.cmd run test:e2e` ile 19/19 geçti.
- Vercel Production env key adları ve `feature/mobile-ready-refactor` Preview branch-scoped env key adları 2026-06-06 kontrol edildi.
- Supabase hosted project status ve advisors 2026-06-06 Supabase MCP ile yeniden doğrulandı.

## Teknik Borçlar

- `lib/dashboard-data.ts` hâlâ reports, streak ve suggestions builder'ları için compatibility/facade yükü taşıyor.
- Reports/streak/suggestions logic'i ileride dedicated feature module'lerine ayrılmalı.
- Settings persistence kararı netleştirilmeli: tüm user preference'lar Supabase-backed mi kalacak, local-only mi ayrılacak?
- Bazı auth UI error path'leri provider `error.message` fallback gösterebilir; production öncesi sade client mesajlarına çekilmeli.
- Habit/goal schema görünür UI'dan önce geldi; product scope netleşmeden genişletilmemeli.
- AI cevap kalitesi sadece build ile değil, senaryo bazlı Playwright/manual QA ile izlenmeli.
- Sentry client bundle etkisi takip edilmeli.
- `npm audit` uyarıları dependency upgrade task'ı olarak ayrıca ele alınmalı.

## Sıradaki Önerilen Task'lar

1. Public beta auth smoke testi: e-posta teslimi, Google OAuth, forgot/reset ve dashboard redirect.
2. Task CRUD/completion/progress smoke testi: gerçek kullanıcıyla Today ve Plan akışları.
3. AI QA tekrarı: chat, explicit memory, `ai_logs` ve Sentry scrubber guard'ları.
4. Settings persistence kararını netleştir ve gerekiyorsa küçük migration/task planı çıkar.
5. Rank asset stratejisini ürün kararı olarak netleştir: gerçek SVG seti mi, fallback badge mi?
