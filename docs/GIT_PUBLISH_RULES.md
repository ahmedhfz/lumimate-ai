# Commit, Push ve PR Kuralları

Bu doküman repoda commit, push ve PR açma davranışını netleştirir.

## Temel Kural

- Kullanıcı açıkça istemedikçe commit atma.
- Kullanıcı açıkça istemedikçe push yapma.
- Kullanıcı açıkça istemedikçe PR açma.
- Kullanıcı açıkça istemedikçe `main` branch'e PR açma.
- Commit, push veya PR istenirse işlem mevcut branch üzerinden yapılır.
- Branch değiştirme veya yeni branch açma gerekiyorsa önce kullanıcıya açıkça söyle.
- Mission prompt commit/push/PR iznini açıkça veriyorsa publish yapılabilir; aksi halde bu kural değişmez.

## Commit Öncesi Docs Kontrolü

Commit istenirse commit atmadan önce şu dosyaların güncelliğini kontrol et:

- `docs/CURRENT_STATUS.md`
- `docs/DECISIONS.md`
- ilgili domain dosyası
- `docs/ROADMAP.md`

Davranış, mimari, phase, risk veya karar değiştiyse ilgili docs önce güncellenmelidir.

Kod değişikliği docs ile çelişiyorsa:

- Docs güncellenmeli, veya
- Çelişki commit/publish raporunda açıkça belirtilmelidir.

## Commit Bölme

- Çok sayıda dosya veya farklı iş türü varsa tek commit yapma.
- Değişiklikleri anlamlı gruplara böl:
  - runtime/code değişiklikleri,
  - dokümantasyon değişiklikleri,
  - dependency veya config değişiklikleri,
  - test/QA altyapısı değişiklikleri.
- Bir commit tek bir ana amacı anlatmalı.
- Karışık worktree varsa `git add -A` kullanma; sadece ilgili dosyaları explicit stage et.

## Commit Mesajı

- Commit mesajları Türkçe, kısa ve anlaşılır olmalı.
- Mesaj teknik ama doğal yazılmalı.
- Gereksiz uzun açıklama commit başlığına yazılmamalı.

Örnek:

```text
AI docs bilgi mimarisini sadeleştir
```

## Push Sonrası Rapor

Push sonrası kullanıcıya kısa Türkçe özet ver:

- branch adı,
- commit hash'leri ve kısa açıklamaları,
- upstream durumu,
- `origin/main` veya ilgili base branch'e göre önde/geride bilgisi,
- çalıştırılan doğrulama varsa sonucu.

## PR Kuralı

- Kullanıcı açıkça PR istemedikçe PR açma.
- Kullanıcı "main'e PR aç" veya eşdeğer bir talimat vermedikçe `main` hedefli PR açma.
- PR istenirse başlık ve açıklama Türkçe yazılır.
- PR açıklaması değişen davranışı, riskleri ve çalıştırılan doğrulamayı kısa anlatır.
