# Future Product Areas

Son güncelleme: 2026-10-19

Bu dosya şu an build edilmeyecek ama unutulmaması gereken ürün alanlarını backlog seviyesinde tutar. Buradaki maddeler uygulanmış sistem gibi yazılmamalı.

## Scope Kuralı

- Bu dosyadaki alanlar roadmap/backlog seviyesindedir.
- Açık kullanıcı talebi, ürün kararı ve küçük doğrulanabilir task planı olmadan implementation'a çevrilmez.
- Mevcut MVP stabilitesi bu alanlardan daha önceliklidir.

## Alanlar

| Alan | Şu anki durum | Not |
| --- | --- | --- |
| Onboarding | Backlog | İlk kullanıcı aktivasyonu ve değer anı netleşince tasarlanmalı |
| Subscription / pricing / payment | Backlog | Public beta öncesi şart değil; ödeme altyapısı eklenmeden ürün değeri doğrulanmalı |
| Habit & goal user-facing flows | Schema kısmen mevcut, görünür flow yok | Product scope netleşmeden UI/API genişletilmemeli |
| Daily planning | Schema kısmen mevcut, generation flow yok | AI daily planning MVP loop stabil olduktan sonra düşünülmeli |
| Native mobile | Uzun vadeli yön | Expo bootstrap hazır; auth/API/deep link/design entegrasyonu ayrı fazda planlanmalı. Beslenme mobilde yok, PWA kullanılır (`NUTRITION_PLAN.md`) |
| Finance integration | Uzun vadeli fikir | Güvenlik, regülasyon ve veri hassasiyeti yüksek; MVP işi değil |
| Health integration | Beslenme takibi kapsamda; diğer entegrasyonlar uzun vadeli fikir | Beslenme (kalori) takibi kullanıcının kendi hesabı için 2026-10-19'da kapsama alındı (`DECISIONS.md`, `NUTRITION_PLAN.md`). Giyilebilir cihaz/sağlık uygulaması senkronu gibi diğer entegrasyonlar hassas veri ve izin modeli gerektirir; MVP işi değil |
| Partner rewards / rank-based discounts | Uzun vadeli fikir | Rank sistemi olgunlaşmadan reward ekonomisi kurulmaz |

## Agent Notu

Bu alanlardan biri kullanıcı isteğinde geçerse önce şunu netleştir:

1. Bu gerçekten şimdi build edilecek küçük MVP işi mi?
2. Yoksa roadmap/backlog notu mu?
3. Mevcut business logic, auth, RLS, monitoring ve cost etkisi nedir?
