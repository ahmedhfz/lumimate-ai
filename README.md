# Gorev Takip

Gorev Takip; gunluk gorev, plan, streak, rapor, rank/XP ve onerileri sakin lila-beyaz bir dashboard icinde birlestiren Next.js uygulamasidir.

Dashboard artik demo gorev verisiyle calismaz. Auth akisi mevcut Supabase oturumu uzerinden korunur; dashboard icinde gorev, plan, rapor, streak, rank ve profil gostergeleri Supabase tablolarindan beslenir. Ayarlar ekrani bu fazda bilincli olarak bagimsiz birakilmistir ve yalnizca tarayici tercihi olarak saklanir.

## Calistirma

```powershell
npm.cmd install
npm.cmd run dev
npm.cmd run lint
npm.cmd run build
```

Gerekli ortam degiskenleri:

```txt
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

## Mevcut Veri Akisi

- `app/dashboard/layout.tsx`: Oturum kontrolunu yapar, oturum yoksa `/login` sayfasina yonlendirir ve `bootstrap_user()` RPC ile kullanici kayitlarini hazirlar.
- `lib/dashboard-data.ts`: Supabase gorev, etiket, profil, rank, rapor, streak ve oneriler icin ortak veri donusum ve CRUD katmani.
- `lib/use-dashboard-data.ts`: Client dashboard sayfalarinin kullandigi gorev/profil hooklari.
- `tasks`: Bugun ve Plan ekranlarindaki gorevlerin ana kaynagi.
- `task_labels` + `task_label_links`: Gorev kategori ve renk bilgisinin kaynagi.
- `profiles` + `ranks`: Profil, rank ve XP gostergelerinin kaynagi.
- `habit_logs`, `daily_checkins`, `streaks`, `xp_events`: Mevcut semada durur; bu fazda rapor/streak tarafinda oncelik tamamlanan gorev verisindedir.

## Supabase Migrations

- `001_core_schema.sql`: Rank, profile, settings, gorev, aliskanlik, check-in, plan, streak, XP ve AI konusma tablolarini olusturur.
- `002_rls_policies.sql`: Kullanici verileri icin RLS policylerini tanimlar.
- `003_seed_ranks.sql`: Rank 1-20 seed verisini ekler.
- `004_bootstrap_user.sql`: Ilk dashboard girisinde profil, settings ve temel streak kayitlarini olusturur.
- `005_bootstrap_default_task_labels.sql`: Demo gorev uretmeden yeni kullanici icin varsayilan gorev etiketlerini olusturur.
- `006_grant_authenticated_data_api_access.sql`: RLS policyleri aktif kalirken `authenticated` role icin Data API tablo yetkilerini verir.
- `007_task_atomic_rpc_and_progress.sql`: Gorev ekleme/duzenleme/tamamlama/silme islemlerini atomik RPC'lere alir; task tamamlaninca `xp_events`, profil XP/rank ve `streaks` birlikte guncellenir.

## Supabase Auth Domain

`supabase/config.toml` icindeki Auth `site_url` degeri `https://lumimateai.com` olarak tutulur. Redirect allow-list icinde `lumimateai.com`, `www.lumimateai.com`, `localhost:3000` ve `localhost:3001` callback adresleri vardir.

## Dashboard Sayfalari

- `today`: Bugunun gorevlerini Supabase `tasks` tablosundan okur; gorev ekleme, duzenleme, silme ve tamamlama DB'ye yazilir.
- `plan`: Haftalik/aylik plan gorunumu `tasks` tarih araligindan uretilir.
- `reports`: Haftalik KPI, grafik ve icgoruler tamamlanan gorevlerden hesaplanir.
- `streak`: Son 10 gun ve streak degeri tamamlanan gorev gunlerinden hesaplanir.
- `suggestions`: Statik oneriler yerine gercek gorev yogunlugundan hesaplanan oneriler gosterir.
- `settings`: Profil karti Supabase profil/auth bilgisinden gelir; ayar tercihleri bu fazda local kalir.

## Demo Kalintisi Temizligi

- `lib/mock-data.ts` silindi.
- `createInitialTasks` ve `taskStorageKey` kaldirildi.
- `Ahmed`, `ahmed@example.com`, `Pro Plan`, sabit rank/XP/chart/streak/suggestion verileri uygulama kodundan kaldirildi.
- Gorevler icin `localStorage` yerine Supabase `tasks` ve `task_labels` kullanilir.
- Gorev yazma akisi tarayicida cok adimli insert/update/delete yapmaz; `create_task_with_label`, `update_task_with_label`, `set_task_completion` ve `delete_task_with_progress` RPC'lerini kullanir.
- Checkbox tamamlama UI'i optimistic calisir; gorev aninda isaretlenir, DB hatasi olursa eski haline doner.
- AI chat gercek entegrasyonu bu fazda yapilmadi; Today icindeki kisa yonlendirme UI-only tutulur.

## Dogrulama

Son kontrol adimlari:

```powershell
npm.cmd run lint
npm.cmd run build
```

Supabase MCP ile canli `bootstrap_user()` fonksiyonunun varsayilan `task_labels` seed ettigi dogrulandi.
Supabase MCP ile `authenticated` role icin `tasks`, `task_labels`, `task_label_links`, `profiles` ve `ranks` tablo yetkileri dogrulandi.
Supabase MCP ile `create_task_with_label`, `update_task_with_label`, `set_task_completion`, `delete_task_with_progress` RPC execute yetkileri ve `xp_events_task_completed_unique_idx` index'i dogrulandi.
