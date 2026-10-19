# LumiMate AI

## Amaç ve sahiplik

Bu depo LumiMate AI ürününün web ve mobile uygulamalarını, ortak paketlerini
ve Supabase şemasını birlikte yöneten npm workspaces/Turbo monoreposudur.
Uygulama davranışının kaynağı kod ve manifestlerdir; dokümantasyon bunları
özetler.

## Kaynaklar ve repo haritası

- Workspace sınırları ve komutlar: kök `package.json`, her workspace'in
  `package.json` dosyası ve Turbo yapılandırması.
- Runtime sürümleri: `.nvmrc`, package manifestleri ve `package-lock.json`;
  bu dosyada sürüm numarası sabitlemeyin.
- Uygulamalar: `apps/web`, `apps/mobile`; ortak kod: `packages/*`.
- Veritabanı/migration kaynağı: `supabase/migrations/` ve ilgili doğrulama
  scriptleri.
- Doküman yönlendirmesi: `docs/DOCS_INDEX.md`, mimari: `docs/ARCHITECTURE.md`.
  `docs/CURRENT_STATUS.md` tarihe bağlı bağlamdır; kod, manifest veya hosted
  durum ile çelişirse güncel kaynakları yeniden doğrulayın. Her task'ta bütün
  status/decision belgelerini okumak gerekmez; görev türüne göre yönlendirin.

## Çalışma ve sınırlar

Kök `package.json` içindeki `dev`, `dev:web`, `dev:mobile`, `build`, `lint`,
`typecheck`, `test`, `test:schema`, `test:e2e` ve `env:check:*` komutları
kanoniktir; runtime sürümlerini bu dosyalar dışında sabitlemeyin. İlgili
workspace komutları için o workspace manifestini kullanın.

Supabase migration'ları CLI ve `supabase/migrations/` üzerinden yürür; geçmiş
uygulama sırasını veya history'yi sessizce yeniden yazmayın. RLS/RPC sahiplik
sınırlarını koruyun. Public client env ile server/private secret env'i ayırın;
private key veya service-role değerini web/mobile bundle'ına taşımayın.

`docs/AGENT_MISSIONS.md` yalnızca task açıkça belirli bir mission adlandırırsa
uygulanır. Roadmap, karar ve operasyon raporlarını görevin gerektirdiği kadar
okuyun; bunları her değişiklik için zorunlu checklist'e dönüştürmeyin.

## Kanonik dokümantasyon

Belge seçimi `docs/DOCS_INDEX.md` üzerinden yapılır. Mimari ve veri akışı için
`docs/ARCHITECTURE.md`, ortam/hosted durum için `docs/ENVIRONMENT_STATUS.md`,
AI kapsamı için ilgili `docs/AI_*` belgeleri kullanılır. Belirli bir davranış
değiştiğinde onu açıklayan belgeyi güncelleyin; tarihli status raporunu ürün
otoritesi olarak kullanmayın.
