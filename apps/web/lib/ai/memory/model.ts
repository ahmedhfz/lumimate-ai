import { createClaudeClient } from "../anthropic-client.ts";
import type { NutritionClient } from "../nutrition/common.ts";

// Bellek revizyonu ve geçişi için Anthropic istemcisi. `create` testte değiştirilir (aynı modül örneği): gerçek çağrı
// yapılmaz. Anahtar yoksa null: açık bellek komutu deterministik yola düşer, sohbet aracı "kullanılamıyor" döner.

/** Yapılandırılmış (akışsız) istek yapan en küçük istemci yüzeyi. */
export type MemoryModelClient = NutritionClient;

export const memoryModelProvider: { create(): MemoryModelClient | null } = {
  create() {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    return apiKey ? createClaudeClient(apiKey) : null;
  },
};
