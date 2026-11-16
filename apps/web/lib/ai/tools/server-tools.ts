// Sunucu tarafı araç blokları (Anthropic'in kendi çalıştırdığı araçlar; bu projede yalnız web araması). Saf yardımcılar:
// kirlilik taraması, arama sayımı ve fallback sınırında blok eşleşmesi. Döngü (loop.ts) bunları her model yanıtında,
// istemci araçlarını çalıştırmadan ÖNCE bütün içerik üzerinde kullanır.
//
// Blok biçimi (resmi doküman, web-search-tool / server-tools): `server_tool_use` (`srvtoolu_` önekli id, `input.query`)
// ve aynı yanıtta ya da (karışık turda) sonraki yanıtın başında `web_search_tool_result` (`tool_use_id` ile eşlenir).
// Sonuç `content`'i başarıda `web_search_result` listesi (boş olabilir), hatada tek `web_search_tool_result_error`
// nesnesidir. Ham sorgu, URL ve sonuç metni hiçbir yerde loglanmaz.

import type Anthropic from "@anthropic-ai/sdk";
import { MAX_UNCITED_WEB_SOURCES, MAX_WEB_SOURCES, toWebSource, webSourceKey, type WebSource } from "../web-sources.ts";

type Block = Anthropic.Beta.BetaContentBlock;
type TypedBlock = { type: string };

export const WEB_SEARCH_TOOL_NAME = "web_search";

/** Sunucu aracının sonuç bloğu (`web_search_tool_result`, `web_fetch_tool_result`, `mcp_tool_result`…); istemci `tool_result` değil. */
export function isServerToolResult(block: TypedBlock): boolean {
  return block.type !== "tool_result" && block.type.endsWith("_tool_result");
}

/** Sunucu aracı çağrısı ya da sonucu: metinle arasında paragraf ayrımı gerekir, istemci araç döngüsünde çalıştırılmaz. */
export function isServerToolBlock(block: TypedBlock): boolean {
  return block.type === "server_tool_use" || block.type === "mcp_tool_use" || isServerToolResult(block);
}

/**
 * Yanıt güvenilmeyen harici içerik taşıyor mu: sonuçlu web araması (boş olmayan liste) ya da tanınmayan herhangi bir
 * sunucu aracı sonucu (muhafazakâr). Hata nesnesi ve boş sonuç listesi modele harici metin vermez. Tek başına
 * `server_tool_use` (sorgu gitti, sonuç henüz yok) kirletmez: sonucu sonraki yanıtta gelince o yanıt taranır.
 */
export function carriesExternalContent(content: readonly Block[]): boolean {
  return content.some((block) => {
    if (block.type === "web_search_tool_result") return Array.isArray(block.content) && block.content.length > 0;
    return isServerToolResult(block);
  });
}

/**
 * Faturalanan arama sayısı (içerikten): başarılı her `web_search_tool_result` bir aramadır (sonuç sayısından bağımsız,
 * boş liste dahil); hata sonucu faturalanmaz. `usage.server_tool_use.web_search_requests` gelmediğinde yedek sayım.
 */
export function countWebSearches(content: readonly TypedBlock[]): number {
  return content.filter(
    (block) => block.type === "web_search_tool_result" && Array.isArray((block as { content?: unknown }).content),
  ).length;
}

/** Sonucu aynı içerikte bulunan sunucu aracı çağrılarının id'leri (fallback sınırında eşsiz çağrı atılır). */
export function pairedServerToolUseIds(content: readonly Block[]): Set<string> {
  const ids = new Set<string>();
  for (const block of content) {
    if (isServerToolResult(block) && "tool_use_id" in block && typeof block.tool_use_id === "string") ids.add(block.tool_use_id);
  }
  return ids;
}

/**
 * Cevabın kaynakları ("Kaynaklar" listesi; Anthropic web araması çıktısında kaynak gösterimini şart koşar): önce
 * metindeki alıntılar (`web_search_result_location`, görülme sırasıyla, tekil, en fazla MAX_WEB_SOURCES); cevapta hiç
 * alıntı yoksa ilk MAX_UNCITED_WEB_SOURCES arama sonucu. Yalnız http(s) adres ve kısa başlık alınır; `cited_text`,
 * `encrypted_*` ve sorgu alınmaz.
 */
export function createWebSourceCollector() {
  const cited = new Map<string, WebSource>();
  const found = new Map<string, WebSource>();

  const put = (target: Map<string, WebSource>, max: number, url: unknown, title: unknown) => {
    if (target.size >= max) return;
    const source = toWebSource(url, title);
    if (!source) return;
    const key = webSourceKey(source.url);
    if (!target.has(key)) target.set(key, source);
  };

  return {
    add(content: readonly Block[]) {
      for (const block of content) {
        if (block.type === "text") {
          for (const citation of block.citations ?? []) {
            if (citation.type === "web_search_result_location") put(cited, MAX_WEB_SOURCES, citation.url, citation.title);
          }
        } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
          for (const result of block.content) put(found, MAX_UNCITED_WEB_SOURCES, result.url, result.title);
        }
      }
    },
    list(): WebSource[] {
      return cited.size > 0 ? [...cited.values()] : [...found.values()];
    },
  };
}

/** Tur boyunca sabit `tools` dizisinde sunucu aracı (web araması) var mı. */
export function isWebSearchTool(tool: Anthropic.Beta.BetaToolUnion): boolean {
  return "type" in tool && typeof tool.type === "string" && tool.type.startsWith("web_search_");
}
