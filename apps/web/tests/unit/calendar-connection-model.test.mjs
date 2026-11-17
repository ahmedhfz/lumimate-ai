import assert from "node:assert/strict";
import test from "node:test";

import {
  calendarDisconnectToast,
  calendarReauthReason,
  calendarReturnToast,
  calendarRowView,
  disabledCalendarConnection,
  isSafeConnectUrl,
  parseCalendarConnection,
  readCalendarReturn,
  revokeFailedFromResponse,
} from "../../components/settings/calendar-connection-model.ts";

// Ayarlar → AI → Bağlantılar (Google Takvim): GET cevabı → satır metni/eylemi, OAuth dönüşü (?calendar=) → toast,
// bağlanma adresi denetimi.

const ORIGIN = "https://lumimate.example";

function connection(overrides = {}) {
  return { enabled: true, status: "not_connected", email: null, lastError: null, ...overrides };
}

test("calendar: GET cevabı doğrulanır; özellik kapalıysa diğer alanlara bakılmaz", () => {
  assert.deepEqual(parseCalendarConnection({ enabled: false }), disabledCalendarConnection);
  assert.deepEqual(parseCalendarConnection({ enabled: false, status: "bozuk" }), disabledCalendarConnection);
  assert.deepEqual(
    parseCalendarConnection({ enabled: true, status: "active", email: "  ad@ornek.com ", lastError: null }),
    { enabled: true, status: "active", email: "ad@ornek.com", lastError: null },
  );
  assert.deepEqual(
    parseCalendarConnection({ enabled: true, status: "needs_reauth", email: "", lastError: "invalid_grant" }),
    { enabled: true, status: "needs_reauth", email: null, lastError: "invalid_grant" },
  );
  // Eksik e-posta / hata alanı null sayılır.
  assert.deepEqual(parseCalendarConnection({ enabled: true, status: "not_connected" }), connection());
});

test("calendar: beklenmeyen GET cevabı null (ekran okuma hatası gösterir, tahmin yazmaz)", () => {
  for (const value of [null, undefined, "x", 1, {}, { enabled: "true" }, { enabled: true }, { enabled: true, status: "connected" }]) {
    assert.equal(parseCalendarConnection(value), null, JSON.stringify(value));
  }
});

test("calendar: bağlı değil → kısa açıklama + Bağla", () => {
  const view = calendarRowView(connection());
  assert.equal(view.action, "connect");
  assert.equal(view.actionLabel, "Bağla");
  assert.equal(view.actionName, "Bağla: Google Takvim");
  assert.equal(view.tone, "neutral");
  assert.equal(view.detail, "Etkinliklerin Plan ve Bugün'de görünür; Lumi onayınla takvimine yazar.");
  assert.equal(view.srStatus, "Bağlı değil");
  assert.equal(view.secondary, null);
});

test("calendar: bağlı → hesap e-postası + Bağlantıyı kes; e-posta yoksa yalnız 'Bağlı'", () => {
  const view = calendarRowView(connection({ status: "active", email: "ad@ornek.com" }));
  assert.equal(view.action, "disconnect");
  assert.equal(view.actionLabel, "Bağlantıyı kes");
  assert.equal(view.actionName, "Bağlantıyı kes: Google Takvim");
  assert.equal(view.detail, "ad@ornek.com");
  assert.equal(view.srStatus, "Bağlı");
  assert.equal(view.tone, "neutral");

  const noEmail = calendarRowView(connection({ status: "active" }));
  assert.equal(noEmail.detail, "Bağlı");
  assert.equal(noEmail.srStatus, null, "görünür metin durumu söylüyor; ekran okuyucuya iki kez okunmaz");
  assert.equal(view.secondary, null, "bağlıyken tek eylem: Bağlantıyı kes");
});

test("calendar: yeniden bağlanmalı → uyarı tonu, kısa neden + Yeniden bağla; ikincil, sakin 'Bağlantıyı kaldır'", () => {
  const view = calendarRowView(connection({ status: "needs_reauth", email: "ad@ornek.com", lastError: "invalid_grant" }));
  assert.equal(view.action, "reconnect");
  assert.equal(view.actionLabel, "Yeniden bağla");
  assert.equal(view.actionName, "Yeniden bağla: Google Takvim");
  assert.equal(view.tone, "warn");
  assert.equal(view.srStatus, "Yeniden bağlanmalı");
  assert.equal(view.detail, "Google'daki izin kaldırılmış ya da süresi dolmuş.");
  // Kaydı tamamen kaldırmak isteyen için kesme onayı panelini açan ikincil eylem.
  assert.deepEqual(view.secondary, { action: "disconnect", label: "Bağlantıyı kaldır", name: "Bağlantıyı kaldır: Google Takvim" });

  assert.equal(calendarReauthReason("scope_missing"), "Takvim izinlerinden biri eksik.");
  assert.equal(calendarReauthReason("decrypt_failed"), "Bağlantının yenilenmesi gerekiyor.");
  assert.equal(calendarReauthReason(null), "Bağlantının yenilenmesi gerekiyor.");
  assert.equal(calendarReauthReason("bilinmeyen_kod"), "Bağlantının yenilenmesi gerekiyor.");
});

test("calendar: görünen metinlerde teknik terim yok ve düğme adı görünür etiketle başlar", () => {
  const views = [
    calendarRowView(connection()),
    calendarRowView(connection({ status: "active", email: "ad@ornek.com" })),
    calendarRowView(connection({ status: "needs_reauth", lastError: "invalid_grant" })),
    calendarRowView(connection({ status: "needs_reauth", lastError: "scope_missing" })),
  ];
  const outcomes = ["connected", "denied", "scope_missing", "account_mismatch", "error"];
  const texts = [
    ...views.flatMap((view) => [
      view.detail,
      view.actionLabel,
      view.actionName,
      view.srStatus ?? "",
      view.secondary?.label ?? "",
      view.secondary?.name ?? "",
    ]),
    ...outcomes.map((outcome) => calendarReturnToast(outcome).text),
    calendarDisconnectToast(true).text,
    calendarDisconnectToast(false).text,
  ];
  for (const text of texts) {
    assert.doesNotMatch(text, /oauth|token|scope|grant|api|consent/i, text);
  }
  for (const view of views) {
    assert.ok(view.actionName.startsWith(view.actionLabel), view.actionName);
    if (view.secondary) assert.ok(view.secondary.name.startsWith(view.secondary.label), view.secondary.name);
  }
});

test("calendar: ?calendar= okunur, parametre diğerlerini koruyarak silinir", () => {
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=connected"), { outcome: "connected", cleanedSearch: "?tab=ai" });
  assert.deepEqual(readCalendarReturn("?calendar=denied&tab=ai"), { outcome: "denied", cleanedSearch: "?tab=ai" });
  assert.deepEqual(readCalendarReturn("?calendar=scope_missing"), { outcome: "scope_missing", cleanedSearch: "" });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=account_mismatch"), {
    outcome: "account_mismatch",
    cleanedSearch: "?tab=ai",
  });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=error"), { outcome: "error", cleanedSearch: "?tab=ai" });
  // Tanınmayan ya da boş değer: toast yok ama parametre yine silinir.
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar=bilinmeyen"), { outcome: null, cleanedSearch: "?tab=ai" });
  assert.deepEqual(readCalendarReturn("?tab=ai&calendar="), { outcome: null, cleanedSearch: "?tab=ai" });
  // Parametre yoksa hiçbir şey yapılmaz (URL'ye dokunulmaz).
  assert.equal(readCalendarReturn("?tab=ai"), null);
  assert.equal(readCalendarReturn(""), null);
});

test("calendar: dönüş sonucu → tek toast", () => {
  assert.deepEqual(calendarReturnToast("connected"), { text: "Google Takvim bağlandı", kind: "done", retry: false });
  assert.deepEqual(calendarReturnToast("denied"), { text: "Bağlantı iptal edildi", kind: "info", retry: false });

  const scope = calendarReturnToast("scope_missing");
  assert.equal(scope.kind, "error");
  assert.equal(scope.retry, true);
  // Türkçe "İ" JS'nin /i bayrağıyla "i"ye katlanmaz; büyük harfle aranır.
  assert.match(scope.text, /İki takvim izni de işaretli/);

  const mismatch = calendarReturnToast("account_mismatch");
  assert.equal(mismatch.kind, "error");
  assert.equal(mismatch.retry, false, "başka hesapla yeniden denemek işe yaramaz");
  assert.match(mismatch.text, /farklı bir LumiMate hesabı/);

  assert.deepEqual(calendarReturnToast("error"), { text: "Google Takvim bağlanamadı", kind: "error", retry: true });
});

test("calendar: bağlantı kesilince toast; Google'daki izin kaldırılamadıysa bunu da söyler", () => {
  assert.deepEqual(calendarDisconnectToast(false), { text: "Google Takvim bağlantısı kesildi", kind: "done", retry: false });
  const revokeFailed = calendarDisconnectToast(true);
  assert.equal(revokeFailed.kind, "info");
  assert.match(revokeFailed.text, /Google'daki izni/);
});

test("calendar: 'izin kaldırılamadı' notu yalnız iptal gerçekten denenip başarısız olduysa", () => {
  assert.equal(revokeFailedFromResponse({ revoked: true, revokeAttempted: true, deleted: true }), false);
  assert.equal(revokeFailedFromResponse({ revoked: false, revokeAttempted: true, deleted: true }), true);
  // Yeniden bağlanmalı durumunda anahtar zaten silinmiş: iptal edilecek bir şey yok, yanlış alarm yok.
  assert.equal(revokeFailedFromResponse({ revoked: false, revokeAttempted: false, deleted: true }), false);
  assert.equal(revokeFailedFromResponse({ revoked: false, revokeAttempted: false, deleted: false }), false);
  // Eski sunucu ya da beklenmeyen cevap: not gösterilir (fazladan not, eksik değil).
  assert.equal(revokeFailedFromResponse({ revoked: false, deleted: true }), true);
  assert.equal(revokeFailedFromResponse(null), true);
});

test("calendar: bağlanma adresi yalnız Google hesap sunucusuna (https) ya da aynı kökene gider", () => {
  assert.equal(isSafeConnectUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=x", ORIGIN), true);
  assert.equal(isSafeConnectUrl("/api/integrations/google-calendar/start", ORIGIN), true);
  assert.equal(isSafeConnectUrl(`${ORIGIN}/api/x`, ORIGIN), true);

  assert.equal(isSafeConnectUrl("", ORIGIN), false);
  assert.equal(isSafeConnectUrl("http://accounts.google.com/o/oauth2/v2/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("https://accounts.google.com.evil.example/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("https://evil.example/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("//evil.example/auth", ORIGIN), false);
  assert.equal(isSafeConnectUrl("javascript:alert(1)", ORIGIN), false);
  assert.equal(isSafeConnectUrl("data:text/html,hi", ORIGIN), false);
});
