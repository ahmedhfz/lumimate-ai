import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import logoIcon from "@/components/icons/logo-icon-128.webp";
import { SettingsApplier } from "@/components/layout/SettingsApplier";
import { AppBackground } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import styles from "./privacy.module.css";

// Gizlilik politikası: oturum gerektirmez (dashboard layout'unun dışında; proxy yalnız oturum çerezini tazeler) ve statik
// üretilir. Google Takvim OAuth onay ekranındaki "privacy policy" bağlantısı bu adrestir (docs/GOOGLE_CALENDAR_INTEGRATION.md).
// Metindeki her olgu koddan doğrulanır; veri akışı değişirse (yeni tablo, yeni sağlayıcı, yeni Google kapsamı) bu sayfa ve
// tarih birlikte güncellenir. /privacy buraya kalıcı yönlenir (next.config.ts).

export const metadata: Metadata = {
  title: "Gizlilik politikası",
  description: "LumiMate AI hangi verileri tutar, kimlerle işler ve verilerini nasıl sildirebilirsin.",
};

const CONTACT_EMAIL = "ahmedhfz.dev@gmail.com";
const LAST_UPDATED = "23 Kasım 2026";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-baslik`} className={styles.section}>
      <h2 id={`${id}-baslik`} className="lm-h2">
        {title}
      </h2>
      {children}
    </section>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className={styles.link} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function MailLink() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className={styles.link}>
      {CONTACT_EMAIL}
    </a>
  );
}

export default function PrivacyPage() {
  return (
    <div className={cn("lm-root", styles.root)}>
      <SettingsApplier />
      <AppBackground />
      <main className={styles.main} aria-labelledby="gizlilik-baslik">
        <Link href="/" className={cn("lm-btn2 glass-control lm-hv", styles.back)} aria-label="LumiMate'e dön">
          <SolarIcon name="alt-arrow-left" size={19} className={styles.backArrow} />
          {/* 128 px raster (AuthShell ile aynı kaynak); süs, ad yanındaki metinde. */}
          <img src={logoIcon.src} alt="" width={22} height={22} className={styles.backLogo} />
          LumiMate
        </Link>

        <div className={styles.head}>
          <h1 id="gizlilik-baslik" className="lm-h1">
            Gizlilik politikası
          </h1>
          <p className="lm-sub">Son güncelleme: {LAST_UPDATED}</p>
        </div>

        <p className={styles.lead}>
          LumiMate AI; görevlerini, beslenmeni ve yapay zekâ asistanı Lumi&apos;yi bir araya getiren kişisel bir
          uygulamadır. Tek bir geliştirici tarafından, kendisi ve yakın çevresi için işletilir. Bu sayfa hangi verilerini
          tuttuğunu, bunları kimlerin işlediğini ve nasıl sildirebileceğini anlatır.
        </p>

        <div className={cn("glass-card", styles.doc)}>
          <Section id="kisaca" title="Kısaca">
            <ul>
              <li>
                Verilerin yalnız uygulamanın çalışması için kullanılır. Satılmaz, reklam için kullanılmaz; uygulamada
                reklam ya da üçüncü taraf analiz aracı yoktur.
              </li>
              <li>
                Lumi ile konuştuğunda ve öğün analiz ettirdiğinde ilgili içerik, cevabı üretmek için yapay zekâ
                sağlayıcısı Anthropic&apos;e (Claude) gönderilir.
              </li>
              <li>
                Google Takvim&apos;i bağlarsan (birden çok Google hesabı bağlayabilirsin), Lumi&apos;den bir şey
                istediğinde ve Plan ya da Bugün ekranını açtığında okunur. İzin verirsen Lumi Google Görevler&apos;ini de
                görebilir. Takvimdeki ve Google Görevler&apos;deki her değişiklik önce senin onayını ister.
              </li>
              <li>
                Hesabını ve bütün verilerini sildirmek için <MailLink /> adresine yazman yeterli.
              </li>
            </ul>
          </Section>

          <Section id="veriler" title="Hangi verileri tutuyoruz">
            <ul>
              <li>
                <strong>Hesap:</strong> e-posta adresin, adın ve şifren (şifre düz metin olarak saklanmaz). Google ile
                giriş yaparsan Google&apos;ın paylaştığı ad, e-posta ve profil fotoğrafı bağlantısı.
              </li>
              <li>
                <strong>Görevler:</strong> başlık, açıklama, tarih ve saat, öncelik, etiket, tekrar kuralı ve tamamlanma
                durumu; bunlardan hesaplanan seri, XP ve rank.
              </li>
              <li>
                <strong>Tanışma ve tercihler:</strong> ilk açılıştaki cevapların ve Lumi&apos;nin sana nasıl
                davranacağına dair tercihlerin (ör. konuşma tonu, planlama tarzı).
              </li>
              <li>
                <strong>Beslenme:</strong> cinsiyet, doğum tarihi, boy, hareket düzeyi ve hedefin; kalori, besin öğesi
                ve su hedeflerin; öğün kayıtların (öğün için yazdığın metin dahil), kendi yemek listen, kilo ve su
                kayıtların. Bunlar sağlıkla ilgili veridir.
              </li>
              <li>
                <strong>Lumi (asistan):</strong> sohbetlerin (mesajların ve Lumi&apos;nin cevapları), Lumi&apos;nin
                yaptığı ya da onayını bekleyen işlemlerin kartları, kendin kaydettiğin bellek notları (“bunu hatırla”)
                ve günlük kullanım sayın. Ayrıca her istek için mesaj içeriği taşımayan teknik bir kayıt tutulur
                (süre, model, token sayısı, hata türü).
              </li>
              <li>
                <strong>Bildirimler:</strong> bildirim tercihlerin (saatler, sessiz saatler) ve bildirimleri açtığın
                tarayıcının bildirim aboneliği.
              </li>
              <li>
                <strong>Google Takvim ve Google Görevler</strong> (bağlarsan): bağladığın her Google hesabı için hesap
                kimliği, e-posta adresi, verdiğin izinler, şifrelenmiş erişim anahtarı, varsayılan hesap olup olmadığı ve
                Plan ile Bugün&apos;de hangi takvimlerinin gösterileceği. Ayrıntılar aşağıda.
              </li>
              <li>
                <strong>Hava durumu şehri</strong> (seçersen): şehrin adı, ili, ülkesi ve yaklaşık 1 km&apos;ye yuvarlanmış
                konumu. Cihazının konumu (GPS) alınmaz.
              </li>
              <li>
                <strong>Kullanım olayları:</strong> tanışmayı tamamlamak gibi birkaç uygulama içi olay; ad ya da e-posta
                gibi kişisel bilgi içermez.
              </li>
            </ul>
            <p>
              Öğün, tabak ve besin etiketi fotoğrafları analiz için Anthropic&apos;e gönderilir ama saklanmaz;
              kaydettiğinde yalnız sonuç (yemek adı ve besin değerleri) tutulur. “Sesle söyle”de konuşmayı metne tarayıcının kendisi
              çevirir; Chrome gibi bazı tarayıcılar bunun için sesi kendi sunucularına gönderir. LumiMate ses kaydı
              almaz, yalnız ortaya çıkan metni kullanır.
            </p>
          </Section>

          <Section id="cihaz" title="Cihazında tutulanlar">
            <ul>
              <li>
                Çerezler: giriş için oturum çerezleri ve Google Takvim bağlanırken kullanılan 10 dakikalık bir güvenlik
                çerezi. Reklam ya da takip çerezi yoktur.
              </li>
              <li>Görünüm ayarların (tema, yoğunluk): yalnız bu tarayıcıda.</li>
              <li>
                İnternetsiz çalışabilmek için son verilerin (Plan ve Bugün&apos;de gösterilen takvim etkinlikleri
                dahil) ve henüz gönderilmemiş değişikliklerin bu cihazda tutulur; çıkış yaptığında silinir.
              </li>
            </ul>
          </Section>

          <Section id="kullanim" title="Verilerini nasıl kullanıyoruz">
            <p>
              Verilerin yalnız sana uygulamanın özelliklerini sunmak için kullanılır: görevlerini ve beslenmeni
              göstermek, hedeflerini hesaplamak, hatırlatma göndermek ve Lumi&apos;nin cevaplarını üretmek. Uygulamada
              yalnız kendi verilerini görürsün; veritabanında her kayıt sahibine bağlıdır ve erişim kurallarıyla yalnız
              ona açılır. Bağlantılar HTTPS ile şifrelidir.
            </p>
            <p>
              Geliştirici, hizmeti işletmek için veritabanına yönetici olarak erişebilir; verilerine yalnız senin
              isteğinle ya da güvenlik veya yasal bir zorunluluk olduğunda bakar.
            </p>
          </Section>

          <Section id="hizmetler" title="Verilerini işleyen hizmetler">
            <ul>
              <li>
                <strong>Supabase:</strong> veritabanı ve hesap girişi; doğrulama ve şifre yenileme e-postaları da
                buradan gönderilir. Veriler Londra (Birleşik Krallık) bölgesinde tutulur.
              </li>
              <li>
                <strong>Vercel:</strong> uygulamanın barındırılması; sunucu tarafı işlemler Londra bölgesinde çalışır.
                İstekler, IP adresi gibi teknik bilgilerle birlikte Vercel altyapısından geçer.
              </li>
              <li>
                <strong>Anthropic (ABD):</strong> Lumi&apos;nin cevapları ve öğün analizi. Lumi&apos;ye yazdığında
                mesajın, son 10 mesajlık sohbet geçmişi, bugünkü görevlerin, haftalık özetin ve ilerlemen (seri, XP),
                tercihlerin, bellek notların, Google Takvim bağlıysa bağlı Google hesaplarının e-posta adresleri ve
                Lumi&apos;nin o soru için baktığı görev, beslenme, takvim, Google Görevler ya da hava durumu bilgileri
                (hava için şehrin adı) gönderilir. Öğün analizinde yazdığın metin ya da fotoğraf, o günün öğünleri, kendi yemek listen ve
                geçmiş porsiyonların gönderilir. Anthropic&apos;in ticari koşullarına göre API üzerinden gönderilen
                veriler varsayılan olarak model eğitiminde kullanılmaz.
              </li>
              <li>
                <strong>Sentry:</strong> hata izleme. Hata raporlarından kullanıcı kimliği, e-posta, istek içeriği ve
                çerezler çıkarılır; sohbet ve öğün metinleri rapora eklenmez.
              </li>
              <li>
                <strong>Google:</strong> Google ile giriş; bağlarsan Google Takvim ve izin verirsen Google Görevler.
              </li>
              <li>
                <strong>Open Food Facts:</strong> barkod okuttuğunda ürün bilgisi bu açık veritabanından, yalnız barkod
                numarasıyla ve sunucumuz üzerinden sorgulanır.
              </li>
              <li>
                <strong>Open-Meteo:</strong> hava durumu tahmini ve şehir arama. Sunucumuz üzerinden yalnız şehrin
                yaklaşık konumu ya da aradığın yer adı gönderilir; hesabın ya da IP adresin gönderilmez.
              </li>
              <li>
                <strong>Tarayıcının bildirim servisi</strong> (ör. Google, Mozilla, Apple): bildirimleri cihazına
                ulaştırır; bildirim içeriği şifreli gider.
              </li>
            </ul>
          </Section>

          <Section id="google-takvim" title="Google Takvim ve Google Görevler">
            <p>
              Google Takvim bağlantısı isteğe bağlıdır; Ayarlar › AI › Bağlantılar&apos;dan kurulur. Amacı,
              etkinliklerini Plan ve Bugün ekranlarında görevlerinin yanında göstermek ve Lumi&apos;nin takviminle
              (izin verirsen Google Görevler&apos;inle de) ilgili sana yardım edebilmesidir.
            </p>
            <p>
              En çok üç Google hesabı bağlayabilirsin; her hesap ayrı bir izindir. Biri varsayılan hesaptır:
              Lumi&apos;ye hesap söylemezsen ekleme varsayılan hesapta yapılır. Varsayılan hesabı Ayarlar&apos;dan
              değiştirebilirsin.
            </p>

            <h3 className={styles.sub}>İstenen izinler</h3>
            <ul>
              <li>Takvim listeni görme.</li>
              <li>Takvimlerindeki etkinlikleri görme, ekleme, değiştirme ve silme.</li>
              <li>
                Google Görevler&apos;deki görevlerini görme, ekleme, değiştirme ve silme (isteğe bağlı). İzin ekranında
                bu izni vermezsen takvim yine çalışır, yalnız Lumi Google görevlerine erişemez; izni sonradan
                Ayarlar&apos;dan ekleyebilirsin. Lumi bu izinle yalnız görevleri listeler, görev ekler, görevi tamamlandı
                ya da yeniden açık işaretler ve geri aldığın eklemeyi siler.
              </li>
              <li>
                Google hesabının e-posta adresi ve kimliği: bağlantıyı doğru hesaba bağlamak, Ayarlar&apos;da hangi
                hesapların bağlı olduğunu göstermek ve Lumi&apos;nin hesaplarını birbirinden ayırt edebilmesi için.
              </li>
            </ul>

            <h3 className={styles.sub}>Ne zaman ve ne okunur</h3>
            <p>
              Bağlı hesaplarının takvimleri iki durumda okunur: sen Lumi&apos;ye bir şey yazdığında ve Lumi cevap için
              takvime bakması gerektiğinde; ve Plan ya da Bugün ekranı açıkken, Ayarlar&apos;da seçtiğin takvimlerin
              (her hesapta varsayılan olarak ana takvimin) etkinliklerini göstermek için (açık ekranda en sık birkaç
              dakikada bir). Arka planda eşitleme ya da sürekli izleme yoktur.
            </p>
            <p>
              Plan ve Bugün için yalnız etkinliğin başlığı, zamanı, konumu, tekrarlayıp tekrarlamadığı, davete
              yanıtın ve Google Takvim&apos;deki bağlantısı alınır; notlar, katılımcılar ve toplantı bağlantıları
              Google&apos;dan hiç istenmez. Bu ekranlarda gösterilen etkinlikler Anthropic&apos;e gönderilmez.
            </p>
            <p>
              Google&apos;da görünür olarak seçtiğin takvimlerin ve ana takvimin okunur: etkinliklerin başlığı, zamanı,
              konumu, notu
              (kısaltılmış) ve takvim adı. Bu bilgiler Lumi&apos;nin cevabı üretebilmesi için Anthropic&apos;e
              gönderilir. Göndermeden önce bağlantılar ve e-posta adresleri gizlenir; katılımcıların e-postaları
              gönderilmez, yalnız sayıları gider.
            </p>
            <p>
              Google Takvim bağlıyken Lumi&apos;ye her yazdığında, hesaplarını ayırt edebilmesi için bağlı Google
              hesaplarının e-posta adresleri, hangisinin varsayılan olduğu, hangisinin yeniden bağlanması gerektiği ve
              hangisinde Google Görevler izni olduğu da Anthropic&apos;e gönderilir. Bununla takvim ya da görev içeriği
              gitmez; içerik yalnız Lumi o soru için takvime ya da görevlerine baktığında gider.
            </p>

            <h3 className={styles.sub}>Google Görevler</h3>
            <p>
              Google Görevler izni verdiysen Lumi, sen Google görevlerinle ilgili bir şey istediğinde görev listelerini
              ve bir listedeki görevleri okur: liste adı, görevin başlığı, notu (kısaltılmış), bitiş tarihi ve tamamlanıp
              tamamlanmadığı. Bu bilgiler cevabı üretebilmesi için Anthropic&apos;e gönderilir; göndermeden önce
              bağlantılar ve e-posta adresleri gizlenir. Google görevlerin Plan ve Bugün&apos;de gösterilmez ve LumiMate
              veritabanına kopyalanmaz.
            </p>

            <h3 className={styles.sub}>Değişiklikler her seferinde onayınla</h3>
            <p>
              Lumi takvimine etkinlik eklemeden, değiştirmeden ya da silmeden, Google Görevler&apos;e görev eklemeden
              ya da bir görevi tamamlandı işaretlemeden önce her seferinde ne yapacağını ve hangi hesaba yazacağını gösteren
              bir onay kartı açar; sen onaylamadan hiçbir değişiklik yapılmaz. Kimseye davet ya da e-posta gönderilmez.
              Lumi&apos;nin eklediği etkinliklere, LumiMate&apos;ten geldiklerini gösteren görünmez bir işaret konur.
            </p>

            <h3 className={styles.sub}>Ne saklanır</h3>
            <p>
              Takvimin ve Google görevlerin LumiMate veritabanına kopyalanmaz; veritabanında yalnız bağlı hesapların,
              hangisinin varsayılan olduğu ve hangi takvimlerinin Plan ve Bugün&apos;de gösterileceği tutulur. Plan ve
              Bugün&apos;de gösterilen etkinlikler internetsiz de görünebilsin diye yalnız bu cihazda saklanır; hesabı
              kaldırdığında ya da çıkış yaptığında silinir. Lumi&apos;nin takvim ve Google görevleri hakkındaki
              cevapları ve onay kartları (kartta gördüğün etkinlik ya da görev bilgileri ve hangi hesaba yazıldığı
              gibi) sohbet geçmişinin parçası olarak saklanır; sohbeti sildiğinde bunlar da silinir. İşlemi yapmak ve
              geri alabilmek için gereken ham bilgiler, işlem kapandıktan sonraki ilk temizlikte silinir.
            </p>
            <p>
              Google&apos;ın her hesap için verdiği yenileme anahtarı (refresh token) sunucuda AES-256-GCM ile
              şifrelenerek saklanır; çözmek için gereken anahtar yalnız uygulama sunucusundadır. Kısa ömürlü erişim anahtarı hiç saklanmaz.
            </p>

            <h3 className={styles.sub}>Bağlantıyı kaldırmak</h3>
            <p>
              Bağlantı hesap başına kaldırılır: Ayarlar › AI › Bağlantılar&apos;da bir hesabın “Kaldır” düğmesi o hesabın
              iznini Google&apos;da iptal eder, anahtarını ve takvim seçimini veritabanından siler; o hesabın etkinlikleri
              Plan ve Bugün&apos;den ve bu cihazdan kalkar. Diğer hesapların bağlantısı sürer. Google&apos;daki iptal
              başarısız olursa anahtar yine silinir ve uygulama seni o hesabın Google izinleri sayfasına yönlendirir.
              İzni istediğin zaman{" "}
              <ExternalLink href="https://myaccount.google.com/permissions">
                Google hesap izinleri sayfasından
              </ExternalLink>{" "}
              kendin de kaldırabilirsin.
            </p>

            <h3 className={styles.sub}>Google&apos;ın kurallarına uyum</h3>
            <p>
              LumiMate AI&apos;ın Google API&apos;lerinden aldığı bilgileri kullanması ve başka bir uygulamaya aktarması,
              Sınırlı Kullanım (Limited Use) şartları dahil{" "}
              <ExternalLink href="https://developers.google.com/terms/api-services-user-data-policy">
                Google API Services User Data Policy
              </ExternalLink>
              &apos;ye uygundur. Google&apos;dan gelen veriler yalnız takvimini Plan ve Bugün&apos;de sana göstermek ve
              Lumi&apos;nin takviminle ve Google görevlerinle ilgili sana yardım etmesi için kullanılır: satılmaz, reklam için kullanılmaz, yapay zekâ modeli oluşturmak, eğitmek ya da
              geliştirmek için kullanılmaz ve bu amaçlarla kimseye aktarılmaz. Bu verileri, senin açık iznin, güvenlik ya
              da yasal zorunluluk dışında kimse okumaz.
            </p>
          </Section>

          <Section id="silme" title="Saklama ve silme">
            <ul>
              <li>Verilerin hesabın açık olduğu sürece tutulur.</li>
              <li>
                Görevlerini, öğün, kilo ve su kayıtlarını, sohbetlerini ve bellek notlarını uygulamada tek tek
                silebilirsin. Silinen sohbet, içindeki mesajlar ve işlem kartlarıyla birlikte hemen silinir. Görevler ve
                bellek notları geri alınabilsin diye önce silinmiş olarak işaretlenir; hesabın silindiğinde tamamen
                kaldırılır.
              </li>
              <li>
                Uygulamada henüz hesap silme düğmesi yok. Hesabını ve bütün verilerini sildirmek için kayıtlı e-posta
                adresinden <MailLink /> adresine yaz. Hesabın silindiğinde veritabanındaki bütün kayıtların silinir.
                Google Takvim bağlıysa önce Ayarlar&apos;dan bağlı Google hesaplarını kaldırmanı öneririz; kaldırmazsan
                izni her hesabın Google hesap izinleri sayfasından kaldırabilirsin.
              </li>
              <li>
                Hata kayıtları Sentry&apos;de, sunucu kayıtları Vercel&apos;de bu hizmetlerin kendi saklama süreleri
                boyunca durur.
              </li>
            </ul>
          </Section>

          <Section id="iletisim" title="İletişim">
            <p>
              Sorun, istek ya da silme talebi için: <MailLink />. Bu metin değişirse üstteki tarih güncellenir.
            </p>
          </Section>
        </div>
      </main>
    </div>
  );
}
