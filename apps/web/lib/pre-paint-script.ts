import { LAUNCH_LOGO_PATH } from "@/lib/sw/rules";

// Root layout'un (app/layout.tsx) <head> başındaki ön-boyama betiği. Burada durur ki birim testi gerçek betiği sahte bir
// tarayıcı ortamında çalıştırabilsin (tests/unit/pre-paint-script.test.mjs).

/** Sayfanın tepesi: globals.css lm --bg1 (arka plan gradyanının başı ve mobil üst solma bandı); manifest.ts theme_color açık değerle aynı. */
export const themeColors = { light: "#f7f3ff", dark: "#0b0e1c" };

// Görünüm ayarlarının uygulandığı rotalar: SettingsApplier'ı bağlayan kabuklar (DashboardShell, AuthShell ve gizlilik
// sayfası). Yeni bir kabuk SettingsApplier'ı bağladığında önekini buraya da ekleyin.
export const themedPathPrefixes = [
  "/dashboard",
  "/login",
  "/signup",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/gizlilik",
];

/**
 * Açılış introsu (globals.css .lm-launch, app/layout.tsx): kurulu uygulamanın soğuk açılışında sistem açılış ekranını
 * devralan ~1,4 sn'lik katman. Betik koşullar tutarsa html'e `attribute` yazar; katman yalnız o öznitelikle görünür.
 * - Yalnız kurulu uygulamada (display-mode: standalone; iOS navigator.standalone) ve oturumun ilk belgesinde
 *   (sessionStorage `sessionKey`): yenileme, sekme değişimi, bfcache dönüşü ve sayfa içi gezinme oynatmaz.
 * - Hareketi azalt (sistem ya da uygulama ayarı) ve hızlı giriş adresleri (`?add=`: kısayol, paylaşım, bildirim) atlar.
 * - Logo `logo`dan ön yüklenir (servis worker ön önbelleğinde, lib/sw/rules.ts).
 * - Durum çubuğu (theme-color) intro boyunca açılış ekranının lilasıyla başlar; `toneAnimation` bitince (lila zemin
 *   kalkınca) temanın rengine döner. `doneAnimation` bitince (ya da iptal olursa) öznitelik kalkar, katman display:none
 *   olur ve intro animasyonu kalmaz. Olaylar hiç gelmezse son çare `fallbackMs` (betikten itibaren; ilk boyama çok
 *   gecikirse introyu yarıda keser, bu yüzden uzun).
 */
export const LAUNCH_INTRO = {
  attribute: "data-launch-intro",
  sessionKey: "lumimate:launch-intro",
  logo: LAUNCH_LOGO_PATH,
  /** manifest.ts background_color: sistem açılış ekranının zemini. */
  splashColor: "#F3EDFF",
  toneAnimation: "lmLaunchTone",
  doneAnimation: "lmLaunchDone",
  fallbackMs: 10_000,
} as const;

// Ön-boyama betiğinin theme-color etiketi. Büyük harf bilinçli: React 19, Next'in theme-color etiketlerini sahiplenirken
// DOM'daki etiketleri content + name ile eşler; farklı yazım bu etiketin onların yerine sahiplenilip kaldırılmasını önler.
const themeColorOverride = { light: themeColors.light.toUpperCase(), dark: themeColors.dark.toUpperCase() };

const intro = LAUNCH_INTRO;

// İlk boyamadan önce çalışır (beyaz/karanlık tema yanıp sönmesin):
// 1) Chromium pozitif tespit edilirse html'e lm-refract ekler (cam kırılması; Safari'de url() backdrop-filter blur'u bozar).
// 2) Temalı rotalarda lumimate:settings ayarlarını html data özniteliklerine yazar
//    (components/layout/SettingsApplier.tsx applySettings ile aynı mantık).
// 3) Açılış introsu koşulları tutarsa html[data-launch-intro] yazar, logoyu ön yükler (yukarıda LAUNCH_INTRO).
// 4) head'in başına theme-color ekler ve html[data-appearance] değiştikçe (SettingsApplier: Ayarlar, Sistem teması,
//    temasız sayfaya geçiş) rengi günceller; etiket kaldırılırsa geri koyar. İntro sürerken açılış ekranının rengi.
export const prePaintScript = `(function(){try{var d=document.documentElement,n=navigator,u=n.userAgent||"",b=(n.userAgentData&&n.userAgentData.brands)||[];if(b.some(function(x){return /Chromium/i.test(x.brand)})||(/\\bChrome\\/\\d/.test(u)&&!/CriOS|EdgiOS|FxiOS/.test(u)))d.classList.add("lm-refract");var p=${JSON.stringify(themedPathPrefixes)},l=location.pathname;if(p.some(function(x){return l===x||l.indexOf(x+"/")===0})){var s={};try{s=JSON.parse(localStorage.getItem("lumimate:settings")||"{}")||{}}catch(e){}var a=s.appearanceMode;if(a!=="Aydınlık"&&a!=="Karanlık")a=matchMedia("(prefers-color-scheme: dark)").matches?"Karanlık":"Aydınlık";d.dataset.appearance=a;d.dataset.density=s.density==="Rahat"||s.density==="Kompakt"?s.density:"Dengeli";if(s.reduceTransparency===true)d.dataset.reduceTransparency="true";if(s.reduceMotion===true)d.dataset.reduceMotion="true"}var h=document.head,q="",c;try{if(matchMedia("(display-mode: standalone)").matches||n.standalone===true){var r=sessionStorage,f=r.getItem(${JSON.stringify(intro.sessionKey)});r.setItem(${JSON.stringify(intro.sessionKey)},"1");if(!f&&d.dataset.reduceMotion!=="true"&&!matchMedia("(prefers-reduced-motion: reduce)").matches&&!/[?&]add=/.test(location.search)){q=${JSON.stringify(intro.splashColor)};d.setAttribute(${JSON.stringify(intro.attribute)},"");var g=document.createElement("link");g.rel="preload";g.as="image";g.href=${JSON.stringify(intro.logo)};g.fetchPriority="high";h.appendChild(g);var z=function(){q="";c();d.removeAttribute(${JSON.stringify(intro.attribute)});document.removeEventListener("animationend",w);document.removeEventListener("animationcancel",w)},w=function(e){if(e.animationName===${JSON.stringify(intro.toneAnimation)}){q="";c()}else if(e.animationName===${JSON.stringify(intro.doneAnimation)})z()};document.addEventListener("animationend",w);document.addEventListener("animationcancel",w);setTimeout(z,${intro.fallbackMs})}}}catch(e){}var k=${JSON.stringify(themeColorOverride)},t=document.createElement("meta");t.name="theme-color";c=function(){var v=q||(d.dataset.appearance==="Karanlık"?k.dark:k.light);if(t.content!==v)t.content=v;if(t.parentNode!==h)h.insertBefore(t,h.firstChild)};c();var o=new MutationObserver(c);o.observe(d,{attributes:true,attributeFilter:["data-appearance"]});o.observe(h,{childList:true})}catch(e){}})();`;
