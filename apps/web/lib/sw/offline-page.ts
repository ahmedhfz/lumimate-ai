import { OFFLINE_ART_PATH } from "./rules";

// Çevrimdışı sayfası: önbellekte bu adresin kabuğu yokken (ilk kurulumdan hemen sonra ağsız açılış, hiç açılmamış
// sayfa, giriş ekranı) tarayıcının hata sayfası yerine gösterilir. Worker üretir; kendi içinde tamdır (satır içi stil,
// görsel önbellekten: `OFFLINE_ART_PATH` ön önbellektedir; yoksa yeri boş kalır, düzen kaymaz). Uygulamanın stil
// dosyaları önbellekte varsa yalnız yazı tipi için bağlanır (Inter); yoksa sistem yazı tipiyle açılır. Görünüm ayarı
// (Aydınlık/Karanlık/Sistem) ilk boyama betiğiyle aynı kuralla okunur.
//
// Görsel kopuk sinyal kavisleridir (3D, iki temada aynı): 136 css px genişlikte gösterilir; daha küçükte "Wi-Fi açık"
// gibi okunabiliyordu.
//
// "Yeniden dene" aynı adrese bağlantıdır (JS gerekmez); bağlantı gelince (`online` olayı) sayfa kendiliğinden yenilenir.

export type OfflinePageOptions = {
  /** Yeniden denenecek adres (aynı origin yol + sorgu). */
  retryHref: string;
  /** Önbellekte açılabilen başka bir kabuk (Bugün) varsa ona dönüş bağlantısı. */
  homeHref: string | null;
  /** Bu adres bir dashboard sayfasıysa (kabuğu henüz yok) metin onu söyler. */
  appPage: boolean;
  /** Önbellekteki kabuğun stil dosyaları (yalnız aynı origin `/_next/static/…css`). */
  stylesheets?: readonly string[];
  /** Kabuğun <html> sınıfı (yazı tipi değişkeni). */
  htmlClass?: string;
};

/** Görünüm ayarı + otomatik yenileme. CSP bu betiğe özetiyle izin verir (`offlinePageCsp`). */
export const OFFLINE_PAGE_SCRIPT =
  '(function(){var d=document.documentElement;try{var s=JSON.parse(localStorage.getItem("lumimate:settings")||"{}")||{},a=s.appearanceMode;' +
  'if(a!=="Ayd\\u0131nl\\u0131k"&&a!=="Karanl\\u0131k")a=matchMedia("(prefers-color-scheme: dark)").matches?"Karanl\\u0131k":"Ayd\\u0131nl\\u0131k";' +
  'd.setAttribute("data-theme",a==="Karanl\\u0131k"?"dark":"light");var m=document.querySelector(\'meta[name="theme-color"]\');' +
  'if(m)m.setAttribute("content",a==="Karanl\\u0131k"?"#0b0e1c":"#f7f3ff")}catch(e){}' +
  'addEventListener("online",function(){location.reload()})})();';

function escapeHtml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

/** Yalnız aynı origin yol kabul edilir ("/" ile başlar, "//" ve ters bölü yok); değilse Bugün. */
export function safeAppHref(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/dashboard/today";
  return value;
}

function safeStylesheet(value: string): string | null {
  return /^\/_next\/static\/[A-Za-z0-9_\-./~%@]+\.css(?:\?[A-Za-z0-9_\-=&.%]*)?$/u.test(value) && !value.includes("..") ? value : null;
}

function safeClass(value: string | undefined): string {
  return (value ?? "").replace(/[^A-Za-z0-9_\- ]+/gu, "").trim().slice(0, 200);
}

const STYLE = `
:root{--o-bg:linear-gradient(180deg,#f7f3ff 0%,#f4effd 55%,#f0eafb 100%);--o-ink:#17133a;--o-ink2:rgba(23,19,58,.68);--o-pri:#6d4aff;--o-on-pri:#fff;--o-tint:rgba(23,19,58,.06);--o-line:rgba(23,19,58,.08);--o-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 1px 2px rgba(42,20,140,.3),0 8px 18px -10px rgba(88,56,230,.55);color-scheme:light}
html[data-theme="dark"]{--o-bg:linear-gradient(180deg,#0b0e1c 0%,#0d1022 55%,#100f26 100%);--o-ink:#ecf0ff;--o-ink2:rgba(236,240,255,.72);--o-pri:#8670ff;--o-on-pri:#0b0e1c;--o-tint:rgba(255,255,255,.08);--o-line:rgba(255,255,255,.09);--o-shadow:inset 0 1px 0 rgba(255,255,255,.24),0 1px 2px rgba(0,0,0,.4),0 8px 18px -10px rgba(134,112,255,.5);color-scheme:dark}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{min-height:100vh;min-height:100dvh;background:var(--o-bg);background-attachment:fixed;color:var(--o-ink);font-family:var(--font-inter,Inter),ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;display:flex;align-items:center;justify-content:center;padding:calc(24px + env(safe-area-inset-top,0px)) 16px calc(24px + env(safe-area-inset-bottom,0px))}
main{width:100%;max-width:360px;display:flex;flex-direction:column;align-items:center;text-align:center}
.art{display:block;width:136px;height:auto;aspect-ratio:408/311}
h1{margin:18px 0 0;font-size:24px;line-height:30px;font-weight:600;letter-spacing:-.01em}
p{margin:8px 0 0;font-size:15px;line-height:21px;color:var(--o-ink2)}
.actions{margin-top:24px;width:100%;display:flex;flex-direction:column;gap:10px}
.btn{display:flex;align-items:center;justify-content:center;height:50px;border-radius:15px;font-size:15px;line-height:20px;font-weight:600;text-decoration:none;-webkit-tap-highlight-color:transparent;transition:transform 220ms cubic-bezier(.16,1,.3,1)}
.btn:active{transform:scale(.96)}
.primary{background:var(--o-pri);color:var(--o-on-pri);box-shadow:var(--o-shadow)}
.secondary{height:44px;border-radius:14px;background:var(--o-tint);color:var(--o-ink);font-weight:500}
.btn:focus-visible{outline:2px solid var(--o-pri);outline-offset:3px}
@media (prefers-reduced-motion:reduce){.btn{transition:none}}
`;

export function renderOfflinePage(options: OfflinePageOptions): string {
  const retry = escapeHtml(safeAppHref(options.retryHref));
  const home = options.homeHref ? escapeHtml(safeAppHref(options.homeHref)) : null;
  const message = options.appPage
    ? "Bu sayfa bu cihazda henüz açılmadı. İnternete bağlanınca açılır."
    : "İnternete bağlanınca sayfa açılır.";
  const links = (options.stylesheets ?? [])
    .map(safeStylesheet)
    .filter((href): href is string => href !== null)
    .slice(0, 8)
    .map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`)
    .join("");
  const htmlClass = safeClass(options.htmlClass);

  return `<!doctype html>
<html lang="tr"${htmlClass ? ` class="${escapeHtml(htmlClass)}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#f7f3ff">
<title>Çevrimdışı · LumiMate AI</title>
${links}<style>${STYLE}</style>
<script>${OFFLINE_PAGE_SCRIPT}</script>
</head>
<body>
<main>
<img class="art" src="${OFFLINE_ART_PATH}" width="136" height="104" alt="">
<h1>Çevrimdışısın</h1>
<p>${message}</p>
<div class="actions">
<a class="btn primary" href="${retry}">Yeniden dene</a>
${home ? `<a class="btn secondary" href="${home}">Bugün'e dön</a>` : ""}
</div>
</main>
</body>
</html>`;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

let scriptHash: Promise<string> | null = null;

/** Betiğin CSP özeti (`'sha256-…'`). */
export function offlineScriptHash(): Promise<string> {
  scriptHash ??= crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(OFFLINE_PAGE_SCRIPT))
    .then((digest) => `'sha256-${toBase64(new Uint8Array(digest))}'`);
  return scriptHash;
}

/**
 * Sayfanın kendi CSP'si: yalnız kendi betiği (özetle), satır içi stil, aynı origin stil/ikon/yazı tipi. Form, çerçeve ve
 * bağlantı yok.
 */
export async function offlinePageCsp(): Promise<string> {
  return [
    "default-src 'none'",
    `script-src ${await offlineScriptHash()}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Kabuk HTML'inden çevrimdışı sayfası için stil dosyaları ve <html> sınıfı. */
export function shellLookFromHtml(html: string): { stylesheets: string[]; htmlClass: string } {
  const stylesheets = [...new Set([...html.matchAll(/\/_next\/static\/[A-Za-z0-9_\-./~%@]+\.css(?:\?[A-Za-z0-9_\-=&.%]*)?/gu)].map((match) => match[0]))];
  const htmlTag = html.match(/<html\b[^>]*>/iu)?.[0] ?? "";
  const htmlClass = htmlTag.match(/\sclass="([^"]*)"/iu)?.[1] ?? "";
  return { stylesheets: stylesheets.slice(0, 8), htmlClass: safeClass(htmlClass) };
}
