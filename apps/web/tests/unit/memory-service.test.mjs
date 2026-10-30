import assert from "node:assert/strict";
import test from "node:test";

import { classifyMemoryType, containsSensitiveMemoryContent } from "../../lib/ai/memory-service.ts";

test("hassas içerik koruması Türkçe harfle başlayan/biten ve ekli kelimeleri yakalar", () => {
  for (const content of [
    "Wi-Fi şifre abc123",
    "şifre: kedi42",
    "şifrem kedi",
    "Şifremi unutma",
    "kredi kartı son dört 1234",
    "kredi kartım",
    "kimlik numarası bende",
    "TC kimlik no",
    "her sabah ilaç alıyorum",
    "İlacımı akşam içerim",
    "maaş günüm ayın 15'i",
    "sağlık sorunum var",
    "sağlığım iyi değil",
    "IBAN bilgim",
    "API KEY şu",
    "PRIVATE KEY dosyada",
    "SIFRE kedi",
    "ILAC saatim",
    "api-key: sk-123",
    "access_token şu",
    "12345678901",
  ]) {
    assert.equal(containsSensitiveMemoryContent(content), true, content);
  }
});

test("hassas içerik koruması gündelik tercihleri reddetmez", () => {
  for (const content of [
    "sabah koşmayı severim",
    "kısa cevap ver",
    "sağlıklı beslenmek istiyorum",
    "akşamları kitap okurum",
    "toplantıları öğleden sonraya koy",
  ]) {
    assert.equal(containsSensitiveMemoryContent(content), false, content);
  }
});

test("memory tipi Türkçe harfli kelimelerle doğru sınıflanır", () => {
  const cases = [
    ["kısa cevap ver", "communication_style"],
    ["DIREKT konuş", "communication_style"],
    ["üslup samimi olsun", "communication_style"],
    ["sabah toplantılarından kaçın", "constraint"],
    ["bildirim olmasın", "constraint"],
    ["amaç İngilizce öğrenmek", "long_term_goal"],
    ["öğrenmek istediğim konu Rust", "long_term_goal"],
    ["yoğun günlerde plan küçük olsun", "behavior_pattern"],
    ["alışkanlık takibi önemli", "behavior_pattern"],
    ["tek görev ile çalışırım", "behavior_pattern"],
    ["kahveyi şekersiz içerim", "preference"],
  ];

  for (const [content, type] of cases) {
    assert.equal(classifyMemoryType(content), type, content);
  }
});

test("sınıflandırma tam kelime eşler; kök başka kelimenin içinde ya da başında geçmez", () => {
  // "kullanma" kökü "kullanmak istiyorum"u kısıt saymaz; "ton" "tonlarca"ya, "kısa" "kısaltma"ya takılmaz.
  assert.equal(classifyMemoryType("Notion kullanmak istiyorum"), "preference");
  assert.equal(classifyMemoryType("tonlarca kitap okurum"), "preference");
  assert.equal(classifyMemoryType("kısaltmaları severim"), "preference");
});
