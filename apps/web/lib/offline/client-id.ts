// İstemcinin ürettiği kayıt kimliği (UUID v4). Çevrimdışı eklenen görev ve su kaydı bu kimlikle yazılır: kimlik
// cihazda baştan bellidir, yeniden denenen istek aynı kaydı bulur (create_task_with_id, add_water_log_with_id) ve
// kuyruktaki bağlı istekler (ör. eklenen görevi tamamlamak) eşleme tutmadan aynı kimliği kullanır.
// crypto.randomUUID güvenli olmayan bağlamda (LAN IP üzerinden http) yoktur; getRandomValues her bağlamda vardır.

const HEX = Array.from({ length: 256 }, (_, value) => value.toString(16).padStart(2, "0"));

export function createClientId(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();

  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => HEX[byte]);
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
