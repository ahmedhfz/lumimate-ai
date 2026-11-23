import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Köken (CSRF) denetimi envanteri: app/ altındaki her route handler'ı burada bilinçli olarak sınıflandırılır. Yeni bir
// route ya da yöntem eklendiğinde bu test, aşağıdaki tabloya eklenene kadar kırılır; "korunur" denen handler'da
// denetim çağrısı yoksa da kırılır. Kanonik açıklama: docs/ARCHITECTURE.md (Auth).
//
// - ORIGIN: çerezli oturumla durum değiştirir ya da kota/para harcatır. Handler `lib/security/same-origin.ts`'i
//   (`rejectCrossOriginRequest` / `isSameOriginRequest`) çağırır: Origin yoksa, "null"sa ya da başka kökense 403.
//   Davranış (403 / doğru kökende eski davranış) route'un kendi test dosyasında sınanır.
// - PUSH_GUARD: bildirim route'ları `lib/push/request-guard.ts`'i kullanır (Origin + Sec-Fetch-Site + JSON gövde).
// - READ: yalnız GET; durum değiştirmez, kota ya da para harcatmaz. Tarayıcı aynı kökenli GET'te Origin göndermeyebilir,
//   bu yüzden denetim GET'e uygulanmaz.
// - exempt(neden): çerezle yetkilendirilmez ya da veri yazmaz; neyle korunduğu nedende yazılır.

const APP_DIR = fileURLToPath(new URL("../../app/", import.meta.url));
const TESTS_DIR = fileURLToPath(new URL("./", import.meta.url));
const HTTP_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const ORIGIN = "origin";
const PUSH_GUARD = "push-guard";
const READ = "read";
const exempt = (reason) => ({ exempt: reason });

const PERSONAL_API = exempt(
  "Kişisel API: çerez taşımaz, kimlik Authorization başlığındaki kişisel anahtardır (anahtar, hız sınırı ve sahiplik " +
    "veritabanında); proxy bu yola girmez. Başka sitenin elinde anahtar yoktur.",
);

const ROUTES = {
  "api/ai/actions/[id]": { POST: ORIGIN },
  "api/ai/chat": { GET: READ, POST: ORIGIN },
  "api/ai/chat/threads": { POST: ORIGIN, PATCH: ORIGIN, DELETE: ORIGIN },
  // POST migrate bir model çağrısıdır (para harcatır); PUT/PATCH belgeyi ve anahtarı yazar.
  "api/ai/memory": { GET: READ, POST: ORIGIN, PUT: ORIGIN, PATCH: ORIGIN },
  "api/ai/memory/versions": { GET: READ, POST: ORIGIN },
  "api/ai/usage": { GET: READ },
  "api/ai/weekly-review": { POST: ORIGIN },
  "api/integrations/google-calendar": { GET: READ, PATCH: ORIGIN, DELETE: ORIGIN },
  "api/integrations/google-calendar/callback": {
    GET: exempt(
      "Google'dan dönen üst düzey GET gezinmesi (Origin uygulamanın değildir). Tek kullanımlık şifreli durum çerezi " +
        "(state + PKCE doğrulayıcısı) ve akışı başlatan kullanıcıyla eşleşme korur.",
    ),
  },
  // Google'a giden okumalar da POST + köken denetimi: kotayı karşı site harcatamaz (aynı kökenli GET Origin taşımaz).
  "api/integrations/google-calendar/calendars": { POST: ORIGIN, PUT: ORIGIN },
  "api/integrations/google-calendar/connect": { POST: ORIGIN },
  "api/integrations/google-calendar/events": { POST: ORIGIN },
  "api/nutrition/barcode": { GET: READ },
  "api/nutrition/parse": { POST: ORIGIN },
  "api/nutrition/search": { GET: READ },
  "api/onboarding/complete": { POST: ORIGIN },
  "api/product-events": { POST: ORIGIN },
  "api/push/action": { POST: PUSH_GUARD },
  "api/push/dispatch": {
    POST: exempt("Çerezsiz: pg_cron tick'i Authorization: Bearer sırrıyla çağırır; sır sabit zamanlı karşılaştırılır."),
  },
  "api/push/test": { POST: PUSH_GUARD },
  "api/user-preferences": { GET: READ, PATCH: ORIGIN },
  "api/v1/calendar/[feed]": {
    GET: exempt(
      "Çerezsiz takvim beslemesi: adresin içindeki gizli belirteçle korunur (takvim uygulamaları Origin göndermez). " +
        "Salt-okunurdur; yalnız okuma sayacı ve son okunma zamanı yazılır.",
    ),
  },
  "api/v1/tasks": { POST: PERSONAL_API },
  "api/v1/water": { POST: PERSONAL_API },
  "api/weather/location": { GET: READ, PUT: ORIGIN, DELETE: ORIGIN },
  "api/weather/places": { GET: READ },
  "auth/callback": {
    GET: exempt("Supabase giriş dönüşü (GET gezinmesi); kod, tarayıcıdaki PKCE doğrulayıcısıyla takas edilir."),
  },
  share: {
    GET: READ,
    POST: exempt(
      "Paylaş menüsü hedefi: veri okumaz ve yazmaz, yalnız uygulama içine yönlendirir. İşletim sisteminin başlattığı " +
        "gezinme POST'u Origin taşımayabilir; asıl işi service worker yapar.",
    ),
  },
};

function findRouteFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return findRouteFiles(path);
    return /^route\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

const routeKey = (file) => relative(APP_DIR, file).split(sep).slice(0, -1).join("/");

function exportedMethods(source) {
  const names = new Set();
  for (const match of source.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) names.add(match[1]);
  for (const match of source.matchAll(/export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) names.add(match[1]);
  for (const match of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) names.add(name);
    }
  }
  return [...names].filter((name) => HTTP_METHODS.has(name)).sort();
}

/** Handler'ın kendi gövdesi: `export async function POST(` bildiriminden ilk sütun-0 `}` satırına kadar. */
function handlerSource(source, method) {
  const start = source.search(new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\s*\\(`));
  if (start < 0) return null;
  const end = source.indexOf("\n}", start);
  return source.slice(start, end < 0 ? source.length : end);
}

const ROUTE_FILES = new Map(findRouteFiles(APP_DIR).map((file) => [routeKey(file), file]));

test("envanter: app/ altındaki her route handler'ı köken politikasında sınıflandırılmış; tabloda olmayan yok", () => {
  const onDisk = {};
  for (const [key, file] of ROUTE_FILES) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /export\s+\*\s+from/, `${key}: 'export * from' ile handler sınıflandırılamaz`);
    onDisk[key] = exportedMethods(source);
  }

  const inTable = Object.fromEntries(Object.entries(ROUTES).map(([key, methods]) => [key, Object.keys(methods).sort()]));
  assert.deepEqual(
    onDisk,
    inTable,
    "Yeni ya da kaldırılmış route/yöntem: same-origin-routes.test.mjs tablosunu ve docs/ARCHITECTURE.md (Auth) listesini güncelleyin.",
  );
});

test("envanter: GET dışındaki yöntemler 'okuma' sayılamaz; muafiyetlerin nedeni yazılı", () => {
  for (const [key, methods] of Object.entries(ROUTES)) {
    for (const [method, policy] of Object.entries(methods)) {
      if (policy === READ) assert.ok(method === "GET" || method === "HEAD", `${key} ${method}: yalnız GET/HEAD okuma sayılır`);
      if (typeof policy === "object") assert.ok(policy.exempt.trim().length > 20, `${key} ${method}: muafiyet nedeni eksik`);
      if (MUTATING_METHODS.has(method)) {
        assert.ok(policy === ORIGIN || policy === PUSH_GUARD || typeof policy === "object", `${key} ${method}: sınıf yok`);
      }
    }
  }
});

test("korunan handler'lar köken denetimini kendi gövdesinde çağırır", () => {
  for (const [key, methods] of Object.entries(ROUTES)) {
    const source = readFileSync(ROUTE_FILES.get(key), "utf8");
    for (const [method, policy] of Object.entries(methods)) {
      if (policy !== ORIGIN && policy !== PUSH_GUARD) continue;
      const body = handlerSource(source, method);
      const label = `${key} ${method}`;
      assert.ok(body, `${label}: handler 'export (async) function ${method}(' biçiminde olmalı`);

      if (policy === ORIGIN) {
        assert.match(source, /from\s+["']@\/lib\/security\/same-origin["']/, `${label}: same-origin içe aktarılmamış`);
        assert.match(body, /\b(?:rejectCrossOriginRequest|isSameOriginRequest)\(\s*request\b/, `${label}: köken denetimi çağrılmıyor`);
      } else {
        assert.match(source, /from\s+["']@\/lib\/push\/request-guard["']/, `${label}: request-guard içe aktarılmamış`);
        assert.match(body, /\bisSameOriginRequest\(\s*request\s*\)/, `${label}: köken denetimi çağrılmıyor`);
        assert.match(body, /\bisJsonRequest\(\s*request\s*\)/, `${label}: JSON gövde denetimi çağrılmıyor`);
      }
    }
  }
});

test("muaf yazma handler'ları çerezli Supabase oturumu kullanmaz", () => {
  for (const [key, methods] of Object.entries(ROUTES)) {
    const exemptWrites = Object.entries(methods).filter(([method, policy]) => MUTATING_METHODS.has(method) && typeof policy === "object");
    if (exemptWrites.length === 0) continue;
    const source = readFileSync(ROUTE_FILES.get(key), "utf8");
    assert.doesNotMatch(source, /from\s+["']@\/lib\/supabase\/server["']/, `${key}: muaf ama çerezli sunucu istemcisini kullanıyor`);
    assert.doesNotMatch(source, /\bcookies\(\)/, `${key}: muaf ama çerez okuyor`);
  }
});

test("her korunan route'un davranış testi var: route'u içe aktaran bir test dosyası 403 bekler", () => {
  const testSources = readdirSync(TESTS_DIR)
    .filter((name) => name.endsWith(".test.mjs"))
    .map((name) => readFileSync(join(TESTS_DIR, name), "utf8"));

  for (const [key, methods] of Object.entries(ROUTES)) {
    if (!Object.values(methods).some((policy) => policy === ORIGIN || policy === PUSH_GUARD)) continue;
    const importPath = `../../app/${key}/route.ts`;
    const covered = testSources.some((source) => source.includes(importPath) && /\b403\b/.test(source));
    assert.ok(covered, `${key}: köken denetimli ama 403 bekleyen bir route testi yok`);
  }
});
