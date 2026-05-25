# LumiMate Ürün Planı

LumiMate sadece bir görev takip uygulaması değildir.

Uzun vadeli yön:

> Kullanıcının görevlerini, rutinini, enerjisini, ilerlemesini ve geçmiş davranışlarını anlayan; ona bugün ne yapması gerektiğini netleştiren AI destekli günlük planlama sistemi.

Ana değer görevleri göstermek değildir. Ana değer; karar yorgunluğunu azaltmak, dağınık görevleri net bir günlük plana çevirmek, XP/rank/streak ile sürekliliği desteklemek ve kullanıcının gerçek bağlamına göre yönlendirme yapmaktır.

## Mevcut Branch

```txt
feature/gemini-api
```

## Mevcut Ürün Odağı

Şu anki ana öncelik:

> Today sayfasındaki UI-only asistanı gerçek Gemini destekli üretkenlik asistanına çevirmek.

Bu faz bitmeden alakasız feature başlanmamalıdır. Calendar, payment, native mobile, advanced analytics veya büyük redesign işleri bu aşamada ertelenmelidir.

## Mevcut Durum

### Tamamlananlar

Ürün / UI:

- Dashboard yapısı var.
- Today, Plan, Reports, Streak, Suggestions ve Settings sayfaları var.
- Görev ekleme, düzenleme, silme ve tamamlama UI'ı var.
- Today sayfasında asistan kartı ve hızlı prompt butonları var.

Auth / Veri:

- Supabase auth bağlı.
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

## Devam Eden İş

### Gemini Today Assistant MVP

Branch adı `feature/gemini-api`. İlk gerçek AI entegrasyon kodu kurulmuş durumda.

Mevcut asistan davranışı:

- Today asistanı artık `/api/ai/chat` endpoint'ine gerçek request atıyor.
- Hızlı promptlar ve kullanıcı input'u aynı server-side Gemini akışını kullanıyor.
- Gemini API key sadece server tarafındaki `GEMINI_API_KEY` env değişkeninden okunuyor.
- Varsayılan model `gemini-2.5-flash`; gerekirse `GEMINI_MODEL` ile değiştirilebilir.
- Kullanıcı mesajı ve asistan cevabı `ai_messages` tablosuna yazılıyor.
- Today için kullanıcı başına günlük `ai_threads` kaydı oluşturuluyor veya tekrar kullanılıyor.
- UI'da loading, error, disabled send state ve 360px scrollable sohbet alanı var.
- Asistan görevleri otomatik değiştirmiyor; öneri ve yönlendirme üretiyor.

## Bu Fazın Bitti Sayılması İçin Gerekenler

Gemini Today assistant MVP kod tarafında büyük ölçüde tamamlandı. Production açısından bitmiş sayılması için aşağıdakiler doğrulanmalıdır:

- `/api/ai/chat` deploy edilen ortamda başarılı cevap dönüyor.
- Gemini API key sadece server-side kullanılıyor ve client bundle'a sızmıyor.
- `GEMINI_MODEL` geçerli bir Gemini model adıyla çalışıyor.
- Asistan anlamlı kullanıcı context'i alıyor:
  - profil
  - bugünkü görevler
  - açık görevler
  - tamamlanan görevler
  - mevcut XP
  - mevcut rank
  - mevcut streak
- Kullanıcı mesajları `ai_messages` tablosuna kaydediliyor.
- Asistan cevapları `ai_messages` tablosuna kaydediliyor.
- Günlük thread `ai_threads` içinde oluşturuluyor veya tekrar kullanılıyor.
- UI'da loading state var.
- UI'da error state var.
- Asistan kısa ve net Türkçe cevap veriyor.
- Asistan context'te olmayan görevleri uydurmuyor.
- `008_ai_messages_write_access.sql` migration'ı ilgili Supabase ortamında uygulanmış durumda.
- `npm.cmd run lint` geçiyor.
- `npm.cmd run build` geçiyor.

## Hemen Sonraki İşler

### 1. Supabase ve Env Doğrulaması

- `008_ai_messages_write_access.sql` migration'ı local ve hosted Supabase ortamında uygulanmalı.
- `.env.local` ve Vercel ortamlarında `GEMINI_API_KEY` tanımlanmalı.
- Opsiyonel `GEMINI_MODEL` değeri geçerli bir model adıyla, tercihen `gemini-2.5-flash`, tutulmalı.

### 2. Canlı AI Smoke Test

- Oturum açmış kullanıcıyla Today ekranından mesaj gönder.
- UI loading ve error state'lerini kontrol et.
- `ai_threads` içinde bugünün thread kaydını doğrula.
- `ai_messages` içinde user ve assistant kayıtlarını doğrula.
- Aynı gün ikinci mesajda aynı thread'in tekrar kullanıldığını doğrula.

### 3. Sohbet Geçmişini Geri Yükle

Şu an API geçmişi Gemini context'i için okuyor, fakat Today UI sayfa açılışında önceki günlük transcript'i henüz geri yüklemiyor.

Hedef:

```txt
Sayfa açılışı -> bugünün ai_thread kaydı -> son ai_messages -> Today transcript
```

### 4. Supabase Migration Denetimi

`task_labels` tablosunun şu kullanımı destekleyip desteklemediği kontrol edilmelidir:

```sql
on conflict (user_id, lower(name))
```

Gerekli unique expression index yoksa yeni migration eklenmelidir. Eski migration dosyaları değiştirilmemelidir.

Beklenen migration fikri:

```sql
create unique index if not exists task_labels_user_lower_name_idx
on public.task_labels (user_id, lower(name));
```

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

Gemini Today assistant MVP tamamlanmadan şunlara başlanmamalıdır:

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

Bitti sayılması için:

- Task CRUD güvenilir çalışıyor.
- XP/rank/streak güncellemeleri tutarlı.
- Bariz mobil layout kırılması yok.
- Demo/localStorage task verisi kalmadı.

### Phase 2 - Gemini Chat MVP

Amaç:

```txt
Today asistanını gerçek hale getirmek.
```

İşler:

- `/api/ai/chat` ekle.
- Gemini'yi server-side çağır.
- Chat mesajlarını kaydet.
- Today sayfasına entegrasyon ekle.
- Loading/error UI ekle.
- Temel context injection ekle.
- İlk AI kullanımını ekle: "Bugünümü sadeleştir."

Bitti sayılması için:

- Kullanıcı asistana bugün ne yapacağını sorabiliyor.
- Asistan gerçek task verisini kullanarak cevap veriyor.
- Mesajlar kalıcı olarak kaydediliyor.
- Build geçiyor.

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

1. Mevcut task/progress sistemini stabilize et.
2. Gerçek Gemini chat endpoint'i oluştur.
3. Today asistanını endpoint'e bağla.
4. AI mesajlarını kaydet.
5. "Bugünümü sadeleştir" özelliğini işe yarar hale getir.
6. AI daily plan üret.
7. Onboarding ekle.
8. Mobile/PWA iyileştir.
9. Habits/check-ins ekle.
10. Beta'ya hazırla.

Şu anki en yakın odak:

```txt
Gemini destekli Today assistant MVP
```
