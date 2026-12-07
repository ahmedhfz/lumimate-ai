# Veritabanı Yedeği

Son güncelleme: 2026-12-07

Canlı Supabase veritabanının (`rvxruspxuqgcdtsqfigh`) günlük, şifreli yedeği ve geri yükleme yolu.
Supabase ücretsiz planı otomatik yedek almaz; Supabase'in kendi belgesi ücretsiz projelere düzenli
dışa aktarma ve site dışında saklama önerir ([Database Backups](https://supabase.com/docs/guides/platform/backups)).
Bu belge kurulumun, geri yüklemenin ve risklerin tek kaynağıdır; canlıdaki kurulum durumu
`ENVIRONMENT_STATUS.md` > Veritabanı Yedeği bölümündedir.

## Bir bakışta

| Konu | Karar |
| --- | --- |
| Zamanlama | `.github/workflows/db-backup.yml`, her gün 02:41 UTC (05:41 İstanbul); Actions'tan elle de tetiklenir |
| Bağlantı | Salt-okunur `lumimate_backup` rolü (`BYPASSRLS` + `pg_read_all_data`), Supavisor session pooler (5432) |
| Döküm | `pg_dump` 17, tek ve tutarlı anlık görüntü (exported snapshot): şema, uygulama verisi, kullanıcılar (auth), envanter |
| Şifreleme | `age`, yalnız açık anahtar(lar)a. Özel anahtar GitHub'da hiç durmaz |
| Saklama | İş akışı artifact'ı: günlük 14 gün, pazar 63 gün, ayın 1'i 365 gün (depo üst sınırı şu an 90; aşağıda) |
| Doğrulama | Dökümdeki satır sayıları = veritabanı sayıları; geçici yerel Supabase'e geri yükleme, satır sayıları ve yapı/yetki parmak izi birebir |
| Fark etme | Başarısız çalışma GitHub e-postası; isteğe bağlı Healthchecks.io uyarısı (hiç çalışmazsa da haber verir) |

## Tasarım ve gerekçe

**Neden `supabase db dump` değil, salt-okunur rol ve doğrudan `pg_dump`?** CLI'nin `db dump`'ı
dökümü `postgres` rolüne geçerek alır (CLI v2.109.1 `pkg/migration/scripts/dump_*.sh`: `--role "postgres"`),
yani GitHub'daki sır veritabanının tam yazma ve silme yetkisini taşırdı. Supabase'in
[sorun giderme rehberi](https://supabase.com/docs/guides/troubleshooting/pg_dump-fails-with-query-would-be-affected-by-row-level-security-policy-1d5783)
yedek için `bypassrls` + `pg_read_all_data` + `default_transaction_read_only` taşıyan ayrı bir rolü
ve `pg_dump`'ın doğrudan çağrılmasını anlatıyor. Sır sızarsa saldırgan yine bütün veriyi okuyabilir
(aşağıda Riskler), ama tablolara yazma yetkisi olmadığı için uygulama verisini silemez ve değiştiremez.
`scripts/backup/dump.sh` CLI'nin şema listelerini ve şema dökümü dönüşümlerini birebir kullanır; dosyalar
CLI çıktısıyla aynı biçimdedir (farklar: yorum satırları korunur, boş platform tabloları yazılmaz).

**Araştırma notundaki "`db dump` `auth`'u dışlar" iddiası:** yarı doğru. CLI kaynağına göre (v2.109.1)
şema dökümü `auth`, `storage`, `cron`, `vault` gibi Supabase'in yönettiği şemaları dışlar, ama
`--data-only` dökümü `auth` ve `storage` verisini içerir ("Data dump includes auth, storage, etc. for
migrating to new project"). Auth şemasının yapısı Supabase'indir, yeni projede zaten vardır; yedeklenmesi
gereken verisidir. Bu repoda `auth` şemasında uygulamaya ait nesne (ör. `auth.users` üzerinde tetikleyici)
yok; dolayısıyla şema dökümünün `auth`'u dışlaması bir şey kaybettirmiyor.

**Tek anlık görüntü.** Bir `psql` oturumu `pg_export_snapshot()` ile görüntüyü dışa aktarır ve döküm
bitene kadar açık tutar; şema, veri, satır sayıları ve envanter aynı görüntüden alınır. Bu yüzden
"dökümdeki satır sayısı = veritabanındaki satır sayısı" kesin eşitlikle denetlenebilir. Supavisor'ın
transaction modunda (6543) çalışmaz; session modu (5432) gerekir.

**Saklama yeri.** Depo özel (`gh repo view --json visibility`: `PRIVATE`, 2026-11-16). Seçenekler:

| Seçenek | Artı | Eksi | Karar |
| --- | --- | --- | --- |
| İş akışı artifact'ı | Yeni hesap ve yetki yok (`contents: read` yeter); `retention-days` ile budama kendiliğinden; depo özel | Depo üst sınırı (şu an 90 gün, en çok 400); ücretsiz planda 500 MB ortak alan; depoyla aynı hesapta | **Seçildi** |
| Ayrı özel depo | Süresiz saklama, depodan bağımsız | Yazma yetkili ayrı jeton/deploy key; git geçmişi silinmediği için budama ancak geçmişi yeniden yazmakla olur | Elendi |
| Release ekleri | Boyut sınırı geniş | İş akışına kod deposunda `contents: write` gerekir; etiket ve release kalabalığı | Elendi |
| Harici nesne deposu (R2, B2, S3) | GitHub dışında ikinci kopya | Yeni hesap ve kimlik bilgisi; ücret riski | Şimdilik yok; aşağıda "Çevrimdışı kopya" önerisi |

Artifact'ları yalnız depoya erişimi olan görebilir; yine de dosya şifreli olduğu için GitHub hesabı ele
geçirilse bile içerik özel anahtar olmadan okunamaz.

**Her çalışmada geri yükleme denemesi.** Yedek, iş akışında geçici bir yerel Supabase veritabanına
(`supabase db start`, migration'sız) yüklenir; satır sayıları ve uygulama şemalarının yapı/yetki parmak izi
(tablolar, kolonlar, kısıtlar, indeksler, fonksiyon gövdeleri, RLS politikaları, tablo/kolon/fonksiyon
yetkileri, varsayılan yetkiler) yedektekiyle birebir karşılaştırılır. Doğrulaması geçmeyen döküm de
saklanır (adı `-UNVERIFIED` ile biter) ama çalışma başarısız olur.

## Yedeğin içeriği

Artifact içinde tek dosya vardır: `lumimate-db-<UTC zaman>-<daily|weekly|monthly|manual>.tar.gz.age`.
Açılınca:

| Dosya | İçerik |
| --- | --- |
| `schema.sql` | Uygulama şemaları (`public`, `app_private`, `app_push`, `app_api` ...): tablolar, fonksiyonlar, RLS, yetkiler, varsayılan yetkiler, uzantı kurulumları |
| `data.sql` | Aynı şemaların bütün satırları (`COPY`; tetikleyiciler kapalı yüklenir) |
| `platform-data.sql` | `auth` (kullanıcılar, kimlikler, MFA/passkey), `storage` ve `supabase_functions` verisi; yalnız dolu tablolar |
| `meta/manifest.tsv` | Zaman, sunucu sürümü, döküm rolü, Auth/Storage şema sürümü, tablo ve satır sayısı, doğrulama sonucu, iş akışı bağlantısı |
| `meta/counts.tsv` | Anlık görüntüdeki tablo başına satır sayısı |
| `meta/objects.tsv`, `meta/fingerprint.sql` | Yapı/yetki parmak izi ve onu üreten sorgu |
| `meta/migrations.tsv` | Canlının migration geçmişi (`supabase_migrations.schema_migrations`) |
| `meta/extensions.tsv` | Uzantılar ve sürümleri |
| `meta/cron-jobs.sql` | pg_cron işleri, yeniden kurmak için çalıştırılabilir SQL |
| `meta/vault-secret-names.txt` | Vault sırlarının yalnız adları |
| `meta/truncate-app-tables.sql` | Migration'la kurulmuş hedefte uygulama tablolarını boşaltır (ör. migration'ın eklediği `public.ranks`) |
| `SHA256SUMS` | Bütün dosyaların özeti |

**Yedekte bilerek olmayanlar** (geri yüklemede elle kurulur):

- Vault sır değerleri (`lumimate_push_dispatch_url`, `lumimate_push_dispatch_secret`): projenin anahtarıyla
  şifrelidir, başka projede açılmaz. Değerler: `ENVIRONMENT_STATUS.md` > Bildirimler (hosted kurulum).
- Oturumlar, yenileme belirteçleri, tek kullanımlık kodlar, PKCE/WebAuthn ara durumları ve IP'li Auth
  denetim kaydı (`auth.sessions`, `refresh_tokens`, `mfa_amr_claims`, `mfa_challenges`, `one_time_tokens`,
  `flow_state`, `audit_log_entries`, `webauthn_challenges`, `oauth_client_states`). Geri yüklemeden sonra
  herkes yeniden giriş yapar.
- pg_cron çalışma geçmişi ve pg_net kuyruğu; `realtime` ve Supabase'in iç şemaları.
- Supabase Auth ayarları (Site URL, yönlendirme adresleri, Google sağlayıcısı, SMTP, şifre kuralları),
  API anahtarları, Storage dosyaları (uygulama Storage kullanmıyor), rol parolaları, Vercel ve GitHub ortam
  değerleri. Liste `ENVIRONMENT_STATUS.md`'de.

## Kurulum (bir kez)

Sırasıyla; 1-4 merge'den önce yapılırsa ilk zamanlanmış çalışma hatasız geçer. Komutlar PowerShell içindir
(proje kökünde). Parola elle yazılmaz, ekrana basılmaz ve komut geçmişine düşmez; yalnız oturumdaki
değişkende durur.

1. **age anahtarı.** `winget install --id FiloSottile.age -e` (ya da `github.com/FiloSottile/age` sürümleri).
   Varsayılan (X25519, `age1...`) anahtar kullanın: Ubuntu'daki `age` 1.1 post-quantum (`age1pq1...`) ve
   eklenti (ör. `age1yubikey1...`) alıcılarını tanımaz; iş akışı "Validate age recipients" adımında durur.

   ```powershell
   age-keygen -o lumimate-yedek-anahtari.txt     # "Public key: age1..." satırını yazar
   ```

   Özel anahtar dosyasını parola yöneticisine koyun ve repodan uzak tutun. Anahtar kaybolursa bütün yedekler
   okunamaz: ikinci bir anahtar üretip (ör. kâğıda basılı ya da başka cihazda) iki açık anahtarı birlikte
   alıcı yapmak önerilir; ikisinden biri yeter.

2. **Yedek rolü.** Supabase Dashboard > SQL Editor'da (rol adı sabit; parola ayrı adımda):

   ```sql
   create role lumimate_backup with login bypassrls connection limit 5;
   grant pg_read_all_data to lumimate_backup;
   alter role lumimate_backup set default_transaction_read_only = on;
   ```

   Parola yerelde üretilir; SQL düzenleyicisine düz parola değil SCRAM özeti gider (sorgu geçmişine ve
   günlüklere düşmesin):

   ```powershell
   $pw = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
   $pw | node scripts/backup/scram-verifier.mjs
   ```

   Çıkan `SCRAM-SHA-256$4096:...` satırıyla SQL Editor'da:
   `alter role lumimate_backup with password 'SCRAM-SHA-256$4096:...';`

3. **Bağlantı sırrı.** Session pooler adresi Dashboard > Connect > Session pooler'dadır (2026-11-16'da
   yerel CLI bağlantısında `aws-1-eu-west-2.pooler.supabase.com:5432`). Pooler'da kullanıcı adı
   `rol.proje-ref` biçimindedir. Aynı PowerShell oturumunda:

   ```powershell
   gh secret set BACKUP_DATABASE_URL --repo ahmedhfz/lumimate-ai --body "postgresql://lumimate_backup.rvxruspxuqgcdtsqfigh:$pw@aws-1-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require"
   Remove-Variable pw
   ```

4. **Açık anahtar(lar).** Gizli değildir; Actions değişkeni olarak (satır başına bir anahtar):

   ```powershell
   gh variable set BACKUP_AGE_RECIPIENTS --repo ahmedhfz/lumimate-ai --body "age1...birinci...`nage1...ikinci..."
   ```

5. **Bildirim.** GitHub > Settings > Notifications > Actions'ta "Notify on failed workflows only" ve
   e-posta açık olmalı. Zamanlanmış iş akışının bildirimi, iş akışındaki `cron` satırını en son değiştiren
   kullanıcıya gider ([GitHub belgesi](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)).

6. **İsteğe bağlı: daha uzun saklama.** Depo ayarı artifact ve günlük saklamayı birlikte belirler (şu an 90,
   en çok 400 gün). 90'da kalırsa aylık yedek de 90 günde silinir (upload-artifact süreyi uyarıyla sınıra indirir).
   Uzatmak için: `gh api -X PUT repos/ahmedhfz/lumimate-ai/actions/permissions/artifact-and-log-retention -F days=400`
   ya da Settings > Actions > General > Artifact and log retention.

7. **İsteğe bağlı: "hiç çalışmadı" uyarısı.** GitHub iş akışı hiç başlamazsa (devre dışı, kota, kesinti)
   e-posta gelmez. Healthchecks.io'da (ücretsiz plan) süresi 1 gün, tolerans 2 saat olan bir kontrol açıp
   ping adresini sır yapın: `gh secret set BACKUP_HEARTBEAT_URL --repo ahmedhfz/lumimate-ai`. İş akışı
   başarıda adrese, başarısızlıkta `/fail` ekiyle istek atar.

8. **İlk çalışma.** Merge'den sonra: `gh workflow run db-backup.yml --repo ahmedhfz/lumimate-ai`, ardından
   `gh run watch --repo ahmedhfz/lumimate-ai`. Özet sayfasında tablo ve satır sayıları, şifreli dosyanın
   boyutu ve SHA-256'sı görünür. Sonra "Yerel geri yükleme provası"nı bir kez yapın: özel anahtarın gerçekten
   açtığını yalnız bu kanıtlar.

## Geri yükleme

### Yedeği indirme ve açma

```powershell
gh run list --repo ahmedhfz/lumimate-ai --workflow db-backup.yml --limit 10
gh run view <run-id> --repo ahmedhfz/lumimate-ai        # artifact adı "Artifacts" altında
gh run download <run-id> --repo ahmedhfz/lumimate-ai -n <artifact-adı> --dir yedek
mkdir yedek-acik
age -d -i C:\yol\lumimate-yedek-anahtari.txt -o yedek\yedek.tar.gz yedek\<ad>.tar.gz.age
tar -xzf yedek\yedek.tar.gz -C yedek-acik
```

Ardından Git Bash'te: `cd yedek-acik && sha256sum -c SHA256SUMS && cat meta/manifest.tsv`. Açılmış klasör
düz metindir (bütün kişisel veri): işiniz bitince silin, repoya ya da senkronlanan bir klasöre koymayın.

### Yerel geri yükleme provası (ayda bir önerilir; tek tek kayıt kurtarmak için de)

Docker Desktop açıkken, Git Bash'te repo kökünden:

```bash
SUPABASE_BIN="npx --yes supabase@2.109.1" bash scripts/backup/restore-check.sh /c/yol/yedek-acik --keep
```

Betik boş bir yerel Supabase veritabanı açar (proje `lumimate-restore-check`, port 54360; yerel
geliştirme veritabanına dokunmaz: portta başka bir PostgreSQL varsa ya da hedef boş değilse durur), yedeği
yükler, sayıları ve parmak izini karşılaştırır. `--keep` ile veritabanı açık kalır:
`postgresql://postgres:postgres@127.0.0.1:54360/postgres`. Kapatma komutunu betik yazdırır.

Uyarı "Platform verisi ... atlandı" derse canlı Auth yereldeki CLI'nin Auth sürümünden yenidir; uygulama
verisi yine yüklenir ve denetlenir. Auth verisini de yüklemek için canlının sürümünü verin; değer,
`supabase link` yapılmış kopyada `supabase/.temp/gotrue-version` dosyasındadır:
`RESTORE_GOTRUE_VERSION=v2.190.0 SUPABASE_BIN=... bash scripts/backup/restore-check.sh ...`.

### Canlıya geri yükleme

Canlıya yazmak geri dönüşsüzdür: önce yerel provayla yedeği doğrulayın, sonra adımları sırayla izleyin.
Bağlantı `postgres` rolüyle, session pooler'dan yapılır (veritabanı parolası Dashboard'un Database
ayarlarından sıfırlanabilir).
Dosyalar `SET session_replication_role = replica` ile başlar; Supabase'de `postgres` rolü bunu ayarlayabilir
([Supabase geri yükleme rehberi](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)).

**A) Proje kayboldu ya da yeni proje (önerilen yol: migration + veri).**

1. Yeni proje açın (ücretsiz organizasyonda iki etkin proje sınırı var; gerekirse diğerini duraklatın),
   bölge `eu-west-2`. Postgres ana sürümü `meta/manifest.tsv`'deki `server_version`'dan yeniyse geri
   yükleme yine çalışır, ama sonraki yedekler için iş akışındaki `postgresql-client-17` sürümü yükseltilir.
2. `meta/migrations.tsv`'deki sürüm listesini `supabase/migrations/` ile karşılaştırın; eşleştiği commit'e
   geçin. Canlı repodan ilerideyse (migration önce canlıya uygulanıp sonra merge ediliyorsa) o dalı kullanın;
   hiçbiri tutmuyorsa B yoluna geçin.
3. `npx supabase@2.109.1 link --project-ref <yeni-ref>`, `npx supabase@2.109.1 db push --dry-run`, sonra
   `npx supabase@2.109.1 db push`. Şema, yetkiler ve pg_cron işleri migration'lardan kurulur.
4. Veriyi tek transaction'da yükleyin (Git Bash, `psql` 17 ya da üstü):

   ```bash
   psql "postgresql://postgres.<yeni-ref>:<parola>@<pooler-host>:5432/postgres?sslmode=require" \
     -X -v ON_ERROR_STOP=1 --single-transaction \
     -f yedek-acik/meta/truncate-app-tables.sql -f yedek-acik/platform-data.sql -f yedek-acik/data.sql
   ```

5. Elle kurulanlar: Vault sırları; Auth ayarları (Site URL `https://app.lumimateai.com`, yönlendirme
   adresleri, Google sağlayıcısı ve GCP'deki dönüş adresi, SMTP, en kısa şifre 6); Vercel'de
   `NEXT_PUBLIC_SUPABASE_URL` ve `NEXT_PUBLIC_SUPABASE_ANON_KEY` (yeni proje) ile yeniden yayın; GitHub'daki
   aynı adlı release smoke sırları; yeni projede yedek rolü (Kurulum 2-3).
6. Korunanlar: e-posta şifreleri (bcrypt özetleri `auth.users`'ta), Google kimlik bağlantıları, kişisel API
   anahtarları ve takvim adresleri (belirteç özetleri, düz SHA-256), Google Takvim/Görevler hesap bağlantıları
   (Vercel'deki `INTEGRATION_TOKEN_KEY` aynı kaldıkça), push abonelikleri (VAPID anahtarları aynı kaldıkça),
   ajan test hesabı işareti (`app_private.agent_test_accounts`). Oturumlar korunmaz; herkes yeniden giriş yapar.

**B) Migration'lar canlıyla eşleşmiyorsa (`schema.sql` ile).** Boş hedefte, aynı bağlantıyla `psql`'de
(`\gexec` psql komutudur, SQL Editor'da çalışmaz):

```sql
-- 1. postgres rolünün public'teki varsayılan yetkilerini temizle: tablolar yalnız yedekteki GRANT'ları
--    alsın (yeni projelerin anon/authenticated'a otomatik verdiği yetkiler karışmasın).
SELECT DISTINCT format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON %s FROM %s',
         n.nspname,
         CASE d.defaclobjtype WHEN 'r' THEN 'TABLES' WHEN 'S' THEN 'SEQUENCES' WHEN 'f' THEN 'FUNCTIONS' WHEN 'T' THEN 'TYPES' END,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END)
FROM pg_default_acl d
JOIN pg_namespace n ON n.oid = d.defaclnamespace
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
WHERE d.defaclrole = 'postgres'::regrole AND n.nspname = 'public' AND d.defaclobjtype IN ('r', 'S', 'f', 'T')
\gexec
```

Sonra `psql ... --single-transaction -f schema.sql -f platform-data.sql -f data.sql`, ardından
`psql ... -f meta/cron-jobs.sql` ve migration geçmişini işaretleyin (yoksa sonraki `db push` hepsini
yeniden uygulamaya çalışır): `npx supabase@2.109.1 migration repair --status applied <meta/migrations.tsv'deki sürümler>`.
`schema.sql` `supabase_admin` sahipliği yüzünden yetki hatası verirse, Supabase rehberindeki gibi ilgili
`ALTER ... OWNER TO "supabase_admin"` satırları yorum satırı yapılır. 5. ve 6. maddeler A ile aynı.
Bu yol her yedekte iş akışında yerel olarak denenir.

**Proje duruyor, veri bozuldu.** Önce yerel provayla (`--keep`) yedeği açın ve gereken satırları oradan
alın; canlıya yalnız o satırları yazın. Bütün uygulama verisini yedeğe döndürmek (`truncate-app-tables.sql` +
`data.sql`) yedekten sonraki bütün yazmaları siler; `auth` verisi canlıda duruyorsa `platform-data.sql`
yüklenmez.

## Doğrulama ve uyarı

- **Döküm adımı** (`dump.sh`) başarısız olur: bağlantı ya da `pg_dump` hatası, kapanmamış `COPY` bloğu,
  dökümdeki satır sayılarının anlık görüntüdeki sayılardan farklı olması, uygulama şemalarında 30'dan az
  tablo (`BACKUP_MIN_APP_TABLES`), `auth.users` ya da `public.profiles` boşsa (`BACKUP_REQUIRE_ROWS`).
  Bağlantı yazma yetkili bir rolle yapılıyorsa yedeği durdurmadan uyarır.
- **Geri yükleme denemesi** (`restore-check.sh`) başarısız olur: `SHA256SUMS` tutmazsa, yükleme hatası,
  satır sayısı ya da yapı/yetki parmak izi farkı. Canlı Auth'un yerelde olmayan kolonları varsa platform
  verisini uyarıyla atlar (başarısız saymaz).
- Herhangi bir adım başarısızsa son adım çalışmayı kırmızıya çevirir: e-posta gelir. Döküm alınabildiyse
  şifreli dosya yine yüklenir.
- Kontrol: `gh run list --repo ahmedhfz/lumimate-ai --workflow db-backup.yml`.

## Riskler

- **Yedeğin içeriği bütün kişisel veridir:** görevler, öğünler ve tarifler, kilo ve su kayıtları, asistan
  sohbetleri, hafıza belgesi ve revizyonları, haftalık değerlendirmeler, bildirim tercihleri, e-posta
  adresleri, şifre özetleri (bcrypt), Google kimlik bilgileri (ad, e-posta, avatar), kişisel API anahtarı ve
  takvim adresi belirteç özetleri, push abonelik uç noktaları, `INTEGRATION_TOKEN_KEY` ile şifreli Google
  Takvim/Görevler yenileme belirteçleri (birden çok hesap), AI kullanım kayıtları. Açılmış yedek bu yüzden
  kalıcı olarak hiçbir yerde tutulmaz.
- **Özel anahtar kaybolursa** bütün yedekler kalıcı olarak okunamaz (kurtarma yolu yok). İkinci alıcı
  anahtar ve parola yöneticisi bunu önler. **Özel anahtar sızarsa** saldırganın ayrıca GitHub erişimi
  gerekir; yine de anahtarı döndürün (yeni anahtarı alıcılara ekleyin, eskisini çıkarın; eski yedekler eski
  anahtarla açılmaya devam eder, süreleri dolunca biter).
- **`BACKUP_DATABASE_URL` sızarsa** bütün veri okunabilir (rol RLS'i atlar). Parolayı hemen değiştirin
  (Kurulum 2-3; değişiklikten sonra pooler bağlantıları ~15 sn hata verebilir) ya da rolü `drop role`.
  Supabase'in belirttiği kalan yazma yolları: oturumda salt-okunur varsayılanı kapatabilir, `PUBLIC`'e
  açık fonksiyonlarla pg_net kuyruğuna istek ve büyük nesne (large object) yazabilir. Bağlantı sınırı 5.
- **GitHub hesabı ele geçirilirse** yedekler silinebilir (okunamaz). **Çevrimdışı kopya:** ayda bir son
  aylık yedeği (`gh run download <run-id> -n <ad>`) şifreli hâliyle GitHub dışındaki bir diske kopyalamak
  bu riski ve 400 gün sınırını kapatır.
- **Kota:** ücretsiz planda artifact + Packages için 500 MB ve ayda yaklaşık 2.000 Actions dakikası. Bir
  çalışma tahminen 4-6 dakika (Supabase imajlarının indirilmesi dahil; ilk çalışmalarda ölçülmeli). Şifreli
  dosya 100 MB'ı geçerse iş akışı uyarır. Ödeme yöntemi tanımlıysa aşım ücretlenebilir.
- **Postgres ana sürüm yükseltmesi** (projede elle yapılırsa) `pg_dump` 17'yi bozar: iş akışı hata verir;
  kurulum adımında istemci sürümü yükseltilir.
- **Supabase CLI sürümü** değişirse (`pr-ci.yml` ile birlikte 2.109.1) `dump.sh`'deki şema listeleri CLI'nin
  `pkg/migration/dump.go`'suyla karşılaştırılmalı.
- **Ücretsiz projenin duraklatılması:** günlük yedek sorgusunun "etkinlik" sayılıp sayılmadığı belirsiz;
  duraklatmaya karşı güvence olarak görülmemeli.
- Canlıdaki fonksiyon gövdeleri Windows'tan uygulanmış migration'larda `\r\n` içerebilir (yerel denemede
  görüldü); yedek bunları bayt bayt korur, etkisi yoktur.

## Bakım

- Aylık: bir yedeği yerelde açıp `restore-check.sh` ile prova edin.
- Yedek rolü parolasını yılda bir ya da şüphede döndürün (Kurulum 2-3, aynı rol).
- Yeni bir platform tablosu geçici veri tutuyorsa (oturum, belirteç) `dump.sh`'deki `platform_excluded_tables`'a eklenir.
- `internal_schemas` dışındaki her şema uygulama şeması sayılır ve kendiliğinden yedeğe girer (bugün `public`,
  `app_private`, `app_push`, `app_api`); yeni uygulama şeması ve tablosu için değişiklik gerekmez. Supabase
  canlıya bu listede olmayan bir iç şema eklerse o da uygulama şeması sanılır: listeye eklenir.
- Uygulama tablo sayısı belirgin azalırsa `BACKUP_MIN_APP_TABLES` eşiği güncellenir.
