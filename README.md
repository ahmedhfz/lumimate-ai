# LumiMate Ürün Planı

LumiMate sadece bir görev takip uygulaması değildir.

Uzun vadeli yön:

> Kullanıcının görevlerini, rutinini, enerjisini, ilerlemesini ve geçmiş davranışlarını anlayan; ona bugün ne yapması gerektiğini netleştiren AI destekli günlük planlama sistemi.

Ana değer görevleri göstermek değildir. Ana değer; karar yorgunluğunu azaltmak, dağınık görevleri net bir günlük plana çevirmek, XP/rank/streak ile sürekliliği desteklemek ve kullanıcının gerçek bağlamına göre yönlendirme yapmaktır.

## Mevcut Branch

```txt
feature/next-ui-rebuild
```

## Mevcut Ürün Odağı

Şu anki ana öncelik:

> Gemini Today assistant cevap kalitesini gerçek senaryolarla iyileştirmek ve production auth/security son kontrollerini tamamlamak.

Core Stabilization fazı kapanmış durumda. Gemini destekli Today asistanı, gerçek Supabase task/progress akışı, 6 haneli OTP auth ekranları ve Google OAuth başlangıç akışı aynı ürün akışında birleşti. Main'e almadan önce odak; AI cevap kalitesini iyileştirmek ve production auth/security ayarlarını kontrollü şekilde tamamlamaktır. Calendar, payment, native mobile, advanced analytics veya büyük redesign işleri bu core loop üzerinden yeterli kullanım sinyali alınmadan başlatılmamalıdır.

## Mevcut Durum

### Tamamlananlar

Ürün / UI:

- Dashboard yapısı var.
- Today, Plan, Reports, Streak, Suggestions ve Settings sayfaları var.
- Görev ekleme, düzenleme, silme ve tamamlama UI'ı var.
- Today sayfasında asistan kartı ve hızlı prompt butonları var.
- Today asistanı sayfa açılışında bugünün son sohbet geçmişini geri yükleyebiliyor.

Auth / Veri:

- Supabase auth bağlı.
- Signup verify ve forgot-password akışları 6 haneli OTP ile uygulama içinde tamamlanıyor.
- Login ve signup ekranlarında Google OAuth akışı `signInWithOAuth` ile başlatılıyor.
- Dashboard oturum kontrolüyle korunuyor.
- Kullanıcı bootstrap akışı var.
- Görevler, görev etiketleri, profil ve rank verileri Supabase'de tutuluyor.
- Raporlar gerçek tamamlanan görev verilerinden hesaplanıyor.
- Streak değerleri tamamlanan görev günlerinden hesaplanıyor.

Backend / Database:

- Temel Supabase şeması var.
- RLS policy'leri var.
- Rank seed verileri var.
- Kullanıcı bootstrap RPC'si var.
- Varsayılan görev etiketi bootstrap akışı var.
- Görev ekleme, düzenleme, silme ve tamamlama işlemleri Supabase RPC fonksiyonlarıyla yapılıyor.
- XP/rank/streak ilerlemesi database logic tarafında yeniden hesaplanıyor.
- AI tabloları mevcut: `ai_threads`, `ai_messages`.
- AI chat RLS/grant hardening migration'ları hosted Supabase migration history ile hizalıdır.

## Aktif Faz Durumu

### Gemini Today Assistant MVP

Branch adı `integration/main-unification`. İlk gerçek AI entegrasyon kodu, Supabase dashboard verisi ve yenilenmiş auth akışları aynı integration branch üzerinde main'e hazırlık için birleştirildi.

Mevcut asistan davranışı:

- Today asistanı artık `/api/ai/chat` endpoint'ine gerçek request atıyor.
- Hızlı promptlar ve kullanıcı input'u aynı server-side Gemini akışını kullanıyor.
- Gemini API key sadece server tarafındaki `GEMINI_API_KEY` env değişkeninden okunuyor.
- Varsayılan model `gemini-2.5-flash`; gerekirse `GEMINI_MODEL` ile değiştirilebilir.
- Kullanıcı mesajı ve asistan cevabı `ai_messages` tablosuna yazılıyor.
- Today için kullanıcı başına günlük `ai_threads` kaydı oluşturuluyor veya tekrar kullanılıyor.
- Sayfa açılışında bugünün son 10 user/assistant mesajı transcript'e geri yükleniyor.
- UI'da loading, error, disabled send state ve 360px scrollable sohbet alanı var.
- Asistan görevleri otomatik değiştirmiyor; öneri ve yönlendirme üretiyor.

## Bu Fazın Durumu

Gemini Today assistant MVP kod tarafında tamamlandı ve main öncesi integration branch'e alındı.

- `/api/ai/chat` route'u var ve build çıktısında görünüyor.
- Gemini API key sadece server-side `GEMINI_API_KEY` üzerinden okunuyor.
- `GEMINI_MODEL` varsayılan olarak `gemini-2.5-flash`.
- Asistan anlamlı kullanıcı context'i alıyor:
  - profil
  - bugünkü görevler
  - açık görevler
  - tamamlanan görevler
  - mevcut XP
  - mevcut rank
  - mevcut streak
- Kullanıcı mesajları ve asistan cevapları `ai_messages` tablosuna kaydediliyor.
- Günlük thread `ai_threads` içinde oluşturuluyor veya tekrar kullanılıyor.
- Today UI loading, error ve disabled-send state'lerini gösteriyor.
- Auth'lu manuel smoke testte mesaj yazma, history yükleme ve refresh sonrası son 10 mesajı geri getirme akışı doğrulandı.
- `npm.cmd run lint` ve `npm.cmd run build` geçti.

## Hemen Sonraki İşler

### 1. AI Cevap Kalitesi

- Yoğun gün, boş gün ve tüm görevlerin tamamlandığı gün senaryoları test edilmeli.
- Asistanın görev uydurmadığı ve kısa kaldığı manuel olarak kontrol edilmeli.
- "Bugünümü sadeleştir" cevabı tek uygulanabilir aksiyona indirgenmeli.

### 2. Auth / Security Backlog

- Supabase leaked password protection production öncesi Dashboard'dan açılmalı.
- Google OAuth provider ayarları Supabase Dashboard ve Google Cloud tarafında doğrulanmalı.
- Google OAuth için `https://lumimateai.com/auth/callback`, localhost 3000 ve localhost 3001 redirect izinleri ortam bazında kontrol edilmeli.
- 6 haneli signup/recovery OTP akışı gerçek e-posta ile smoke test edilmeden production tamamlanmış kabul edilmemeli.

### 3. Rank Asset Kararı

- Rank SVG'leri geri mi gelecek, yoksa fallback badge kalıcı mı olacak netleştirilmeli.

### 4. Settings Senkronizasyonu

- Appearance, density, notification, AI tone ve privacy ayarları localStorage yerine `user_settings` tablosuna taşınmalı.

### İlk AI Kullanım Senaryosu

İlk AI feature her şeyi yapmaya çalışmamalıdır. İlk başlanacak kullanım:

```txt
Bugünümü sadeleştir
```

Beklenen davranış:

- Bugünkü açık görevleri inceler.
- Aşırı yük var mı anlar.
- Bir ana görev önerir.
- Düşük öncelikli hangi görevin ertelenebileceğini söyler.
- Cevabı kısa tutar.
- Görevleri otomatik oluşturmaz, silmez veya güncellemez.

Örnek cevap tarzı:

```txt
Bugün 5 açık görevin var. Ana hedef olarak "Dashboard mobil düzenleme" görevini seçmeni öneririm.

"Logo varyasyonları" düşük öncelikli görünüyor; yarına taşıman daha mantıklı.

Bugün için net plan:
1. Ana görevi bitir
2. Bir küçük yan görevi tamamla
3. Günü fazla dağıtmadan kapat
```

## AI Kuralları

Asistan şu kurallara uymalıdır:

- Türkçe konuşmalı.
- Kısa cevap vermeli.
- Pratik olmalı.
- Görev uydurmamalı.
- Sadece verilen context'i kullanmalı.
- Database'de tamamlanmamış bir şeyi tamamlanmış gibi söylememeli.
- İlk versiyonda görevleri doğrudan değiştirmemeli.
- Aksiyon önermeli ama veri değiştirmeden önce kullanıcı onayı beklemeli.
- Yeni iş eklemek yerine iş yükünü azaltmayı öncelemeli.
- Genel üretkenlik tavsiyesi değil, bugünün uygulanabilir akışına odaklanmalı.

## Prompt Yönü

Temel system prompt fikri:

```txt
You are LumiMate, a practical AI productivity assistant.

Your job is to help the user decide what to do today based on their real task list, progress, XP, rank, streak, and recent context.

Rules:
- Reply in Turkish.
- Be concise and direct.
- Do not invent tasks.
- Use only the provided context.
- Prefer one clear next action over many options.
- If the user has too many tasks, simplify the day.
- If the user has no tasks, suggest creating one small task.
- Do not update, create, or delete tasks unless a specific tool/action is later provided.
```

## Şimdilik Başlanmayacak İşler

Günlük AI planlama loop'u ve core task/progress akışı stabil olmadan şunlara başlanmamalıdır:

- Calendar integration
- Native mobile app
- Payment system
- Subscription/paywall
- Advanced habit system
- Advanced analytics
- Extra charts
- Major dashboard redesign
- Team features
- Social features
- Marketplace features

## Sonraki Ürün Fazları

### Phase 1 - Core Stabilization

Durum: Tamamlandı.

Amaç:

```txt
Mevcut task/progress sistemini güvenilir hale getirmek.
```

İşler:

- Task RPC fonksiyonlarını doğrula.
- Eksik DB index varsa ekle.
- Task form validation iyileştir.
- Delete confirmation ekle.
- Loading, error ve empty state'leri iyileştir.
- Today sayfasını mobilde kullanılabilir hale getir.
- Lint/build kontrollerini düzenli çalıştır.

Kapanış notu:

- Task CRUD akışı doğrulandı.
- XP/rank/streak güncellemeleri tutarlı çalışıyor.
- Refresh sonrası görev/progress verisi korunuyor.
- Today assistant temel kullanıcı akışında çalışıyor.
- Mobil görünüm temel kullanım için yeterli; kapsamlı mobile/PWA refactor sonraki faza ertelendi.
- Demo/localStorage task verisi kalmadı; görev ve progress akışı Supabase kaynaklı.

### Phase 2 - Gemini Chat MVP

Durum: Kod tarafında tamamlandı, PR ve gerçek kullanım doğrulaması aşamasında.

Amaç:

```txt
Today asistanını gerçek hale getirmek.
```

İşler:

- `/api/ai/chat` eklendi.
- Gemini server-side çağrılıyor.
- Chat mesajları kaydediliyor.
- Today sayfasına entegrasyon eklendi.
- Loading/error UI eklendi.
- Temel context injection eklendi.
- İlk AI kullanımı eklendi: "Bugünümü sadeleştir."
- Sayfa açılışında bugünün sohbet geçmişi geri yükleniyor.

Bitti sayılması için:

- Kullanıcı asistana bugün ne yapacağını sorabiliyor.
- Asistan gerçek task verisini kullanarak cevap veriyor.
- Mesajlar kalıcı olarak kaydediliyor.
- Build geçiyor.
- Auth'lu smoke test geçiyor.

### Phase 3 - AI Daily Plan

Amaç:

```txt
Görevlerden ve kullanıcı context'inden yapılandırılmış günlük plan üretmek.
```

Kullanılacak mevcut tablolar:

- `daily_plans`
- `daily_plan_blocks`

Beklenen akış:

```txt
Tasks + profile + progress + check-in
↓
Gemini
↓
Validate edilmiş JSON
↓
daily_plans + daily_plan_blocks
↓
Today sayfasında günlük akış gösterimi
```

Önemli kural:

```txt
AI planı önerir.
Backend planı validate eder.
Backend planı database'e yazar.
```

AI'dan gelen doğrulanmamış çıktı doğrudan database'e yazılmamalıdır.

### Phase 4 - Onboarding

Amaç:

```txt
Yeni kullanıcı boş veya anlamsız dashboard görmemeli.
```

Sorular:

- LumiMate'i neden kullanıyorsun?
  - İş
  - Okul
  - Kişisel disiplin
  - Alışkanlık
  - Hepsi
- Günde kaç görev ideal?
  - 3
  - 5
  - 7+
- Planlama tarzın:
  - Saat saat
  - Öncelik bazlı
  - Hafif yönlendirme
- AI tonu:
  - Net
  - Destekleyici
  - Sert
- Hatırlatma tercihi:
  - Açık
  - Kapalı

Çıktı:

- Profil güncellenir.
- User settings güncellenir.
- Varsayılan label'lar oluşturulur.
- Gerekirse ilk önerilen görevler oluşturulur.
- `onboarding_completed = true` yapılır.

### Phase 5 - Habits ve Check-ins

Amaç:

```txt
Planlamaya rutin ve enerji context'i eklemek.
```

Habit MVP:

- Habit oluştur.
- Habit'i tamamlandı olarak işaretle.
- Habit streak takip et.
- Habit progress göster.

Check-in MVP:

- Sabah check-in:
  - mood
  - energy score
  - stress score
  - focus score
  - free text
- Check-in verisini AI daily planning içinde kullan.

AI daily planning loop işe yarar hale gelmeden habit sistemi fazla büyütülmemelidir.

### Phase 6 - PWA / Mobile

Amaç:

```txt
Native mobile yazmadan önce web app'i mobil uygulama gibi kullanılabilir hale getirmek.
```

İşler:

- Today sayfasının responsive yapısını iyileştir.
- Mobile bottom navigation ekle.
- Task card'ları touch-friendly hale getir.
- PWA manifest ekle.
- Installable app desteği ekle.
- Mobil spacing ve typography iyileştir.

Karar:

```txt
Web/PWA retention kanıtlanmadan React Native / Expo başlanmamalı.
```

### Phase 7 - Notifications ve Calendar

Amaç:

```txt
Kullanıcının doğru zamanda aksiyon almasını sağlamak.
```

Sadece şunlardan sonra başlanmalı:

- AI Today assistant çalışıyor.
- AI daily plan var.
- Mobile/PWA deneyimi kabul edilebilir.

Olası feature'lar:

- Browser notifications
- Günlük planlama hatırlatması
- Görev hatırlatması
- Calendar import
- Calendar-aware planning

Calendar integration erken başlanmamalıdır.

### Phase 8 - Beta Hazırlığı

Amaç:

```txt
Gerçek kullanıcılara hazır hale gelmek.
```

Gereksinimler:

- Stabil auth
- Stabil task CRUD
- Stabil AI endpoint
- Stabil daily plan generation
- Error boundaries
- Loading skeletons
- Toast notifications
- Feedback button
- Basic analytics
- AI request logging
- AI cost tracking
- Supabase RLS review
- Supabase performance/security advisor review
- Vercel env ayrımı:
  - development
  - preview
  - production

Beta hedefi:

```txt
10 gerçek kullanıcı
```

Ölçülecekler:

- Ertesi gün geri geliyorlar mı?
- Görev tamamlıyorlar mı?
- AI asistanı kullanıyorlar mı?
- Değeri 1 dakikadan kısa sürede anlıyorlar mı?
- Uygulamayı bırakmalarına ne sebep oluyor?

### Phase 9 - Monetization

Monetization şu an uygulanmamalıdır.

Olası gelecek yapı:

Free:

- Task tracking
- Basic streak
- Basic reports
- Sınırlı AI mesajı

Plus:

- AI daily planner
- AI weekly review
- Daha fazla AI mesajı
- Habit intelligence
- Calendar-aware planning

Pro:

- Advanced memory
- Multi-device planning
- Deep reports
- Automation features
- Gerekirse team/coach mode

## Ürün Prensipleri

Koru:

- Basit günlük uygulama akışı.
- Net task odağı.
- Sakin UI.
- XP/rank/streak motivasyonu.
- Planlama asistanı olarak AI.
- Supabase destekli gerçek veri.
- Server-side AI çağrıları.
- Maliyet farkındalığı olan mimari.

Kaçın:

- Rastgele feature geliştirme.
- Core loop çalışmadan yeni feature ekleme.
- Backend işi sırasında büyük redesign.
- Native mobile'a erken geçme.
- Calendar'a erken geçme.
- Payment'a erken geçme.
- Genel tavsiye veren AI.
- Kullanıcı verisi uyduran AI.
- Kritik logic için frontend tarafında çok adımlı database mutation.

## Core Product Loop

Ürün döngüsü şu hale gelmelidir:

```txt
Kullanıcı Today sayfasını açar
↓
Mevcut görevleri ve ilerlemeyi görür
↓
AI günü sadeleştirmesine yardım eder
↓
Kullanıcı görevleri tamamlar
↓
XP/rank/streak güncellenir
↓
Raporlar ve öneriler iyileşir
↓
Ertesi gün AI daha iyi context ile yardımcı olur
```

Bir feature bu döngüyü iyileştirmiyorsa ertelenmelidir.

## Mevcut Ana Risk

Ana risk teknik değildir.

Ana risk:

```txt
Günlük AI planlama loop'u kanıtlanmadan birbirinden kopuk üretkenlik feature'ları geliştirmek.
```

Bunu engellemek için önce tek güçlü loop bitirilmelidir:

```txt
Bugünkü görevler -> AI önerisi -> kullanıcı aksiyonu -> progress update -> daha iyi yarın
```

## Bu Faz İçin Codex Çalışma Kuralları

Bu branch'te Codex ile çalışırken:

- Açıkça istenmedikçe UI yeniden tasarlanmasın.
- Alakasız sayfalar değiştirilmesin.
- Eski migration dosyaları zorunlu olmadıkça düzenlenmesin.
- Yeni migration oluşturmak tercih edilsin.
- Gemini API server-side kalsın.
- Secret değerler client'a açılmasın.
- RLS bypass edilmesin.
- Calendar, payment veya native mobile işi eklenmesin.
- Değişiklikler küçük ve review edilebilir olsun.
- Kod değişikliğinden sonra şu komutlar çalıştırılsın:

```powershell
npm.cmd run lint
npm.cmd run build
```

## Mevcut Öncelik Özeti

Öncelik sırası:

1. Gemini Today assistant cevap kalitesini gerçek senaryolarla iyileştir.
2. Auth/security backlog'u tamamla: leaked password protection + Google provider/redirect doğrulaması.
3. Settings verisini Supabase'e taşı.
4. Rank asset stratejisini netleştir.
5. AI daily plan üret.
6. Onboarding ekle.
7. Mobile/PWA iyileştir.
8. Habits/check-ins ekle.
9. Beta'ya hazırla.

Şu anki en yakın odak:

```txt
Gemini Today assistant cevap kalitesini ve production auth/security son kontrollerini tamamlamak
```
