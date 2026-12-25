# LumiMate AI Proje Bağlamı

Bu dosya ürün bağlamı için source of truth'tur. Güncel engineering durumu `CURRENT_STATUS.md`, canlı env/deployment bilgileri `ENVIRONMENT_STATUS.md`, phase yönü `ROADMAP.md` içinde tutulur.

## Ürün Özeti

LumiMate AI kişisel üretkenlik ve yaşam yönetimi dashboard'udur.

Mevcut MVP, kullanıcının günlük görevlerini yönetebildiği, ilerlemesini görebildiği, hafif XP/rank/streak döngüsü kurabildiği ve AI günlük asistanından pratik planlama desteği alabildiği bir deneyime odaklanır.

Uzun vadeli yön yapılacaklar listesinden daha geniştir: LumiMate AI zamanla kullanıcının günlük hayatını, planlarını, hedeflerini, alışkanlıklarını, ilerlemesini ve kişisel bağlamını anlayan agentic bir yaşam asistanına dönüşebilir.

## Hedef Kullanıcı

- Bugün ne yapması gerektiğini netleştirmek isteyen kişiler.
- Görevlerini, rutinlerini, hedeflerini ve ilerlemesini takip etmek isteyen kullanıcılar.
- Kalabalık enterprise aracı yerine sakin ve kişisel bir üretkenlik dashboard'u isteyen kullanıcılar.

Henüz netleşmeyenler:

- İlk spesifik müşteri segmenti.
- İlk go-to-market kanalı.
- İlk odağın öğrenci, profesyonel, founder veya genel kullanıcı olup olmadığı.

## Temel Problem

LumiMate AI günlük karar yorgunluğunu azaltmalıdır.

Ürün sadece görev saklamaz. Dağınık iş ve kişisel niyetleri net bir günlük akışa çevirir; completion, XP, rank, streak, reports ve AI yönlendirmesiyle ilerlemeyi görünür yapar.

## MVP Amacı

MVP'nin amacı güvenilir küçük günlük kullanım loop'unu sağlamlaştırmaktır:

- Authenticated kullanıcı dashboard'a girer.
- Bugünün görevlerini görür, oluşturur, düzenler, tamamlar veya geri alır.
- Progress, XP/rank/streak ve reports yüzeylerinde ilerlemeyi görür.
- AI assistant'tan kısa, bağlama duyarlı ve aksiyon odaklı destek alır.
- Memory ve observability kullanıcı güvenini zedelemeden çalışır.

## Uzun Vadeli Vizyon

Yön gösteren fikirler:

- Agentic günlük planlama.
- Habit ve goal desteğiyle daha derin personalization.
- Proactive assistant davranışı.
- Native mobile app.
- Daha geniş kişisel context ve life management otomasyonu.

Bu fikirler uygulanmış özellik değildir. Detay backlog için `FUTURE_PRODUCT_AREAS.md` okunmalı.

## Şimdilik Kapsam Dışı

- Mobile auth, gerçek API, deep link ve design entegrasyonunu tek PR'da karıştırmak.
- Finance ve health entegrasyonları (istisna: kullanıcının kendi hesabı için kalori takibi, `NUTRITION_PLAN.md`).
- Marketplace, discount veya partner reward sistemleri.
- Payment veya subscription sistemi.
- Ağır automation veya autonomous AI actions.
- Yeni büyük dashboard redesign. 2026-10 liquid glass redesign'ı kullanıcı açıkça istediği için yapıldı (`DESIGN_SYSTEM.md`).
- İstenen işle ilgisiz broad refactor.

## Ürün Prensipleri

LumiMate AI şu hissi vermeli:

- Premium.
- Temiz.
- Sakin.
- Faydalı.
- Kişisel.
- Modern.
- Güvenilir.

Şunlardan kaçınılmalı:

- Generic todo app.
- Rastgele AI wrapper.
- Kalabalık dashboard.
- AI slop.
- Çocukça gamification app.
- Dark-only hacker interface.

## Agent Notları

- Today ana günlük akıştır.
- AI assistant ürünü domine etmemeli; kullanıcının gününü desteklemeli.
- MVP stabilitesi yeni feature sayısından önemlidir.
- Repoda görünmeyen feature'ları uygulanmış gibi yazma.
- Ürün yönü ve repo durumu çelişirse çelişkiyi açıkça yaz.
- Future alanları açık talep olmadan implementation'a çevirme.
