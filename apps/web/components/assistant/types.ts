// Asistan (Lumi sohbeti) istemci tipleri. Sunucu sözleşmesi: GET/POST /api/ai/chat (POST akışı lib/ai/chat-sse.ts),
// POST/PATCH/DELETE /api/ai/chat/threads, GET /api/ai/usage, POST /api/ai/actions/{id} (eylem kartı kararları).

import type { ActionView } from "@/lib/ai/tools/action-view";
import type { WebSource } from "@/lib/ai/web-sources";

export type { ChatUsageSummary } from "@/lib/ai/chat-sse";
export type { WebSource };

export type ChatMemoryAction = {
  label: string;
  content: string;
  kind: "remember" | "forget";
};

/**
 * Kullanıcı balonunun altındaki not. send: mesaj sunucuya ulaşmadı ya da kaydedilmedi ("Gönderilemedi").
 * reply: mesaj kayıtlı ama cevap gelmedi ("Yanıt alınamadı"). stopped: kullanıcı durdurdu. "Tekrar dene" aynı metni
 * `mode` kipinde gönderir.
 */
export type ChatFailure = {
  kind: "send" | "reply" | "stopped";
  message: string;
  /** false: tekrar denemek işe yaramaz (ör. sağlayıcı reddi, günlük limit); "Tekrar dene" gösterilmez. */
  retryable: boolean;
  /**
   * retry: mesaj kayıtlı ve cevapsızsa yeniden yazılmaz; cevabı bu arada kaydedildiyse sunucu onu hak harcamadan döner;
   * kayıtlı değilse yazılır. regenerate: son kullanıcı mesajına yeni cevap ("Yeniden yanıtla" kesildiyse).
   */
  mode: "retry" | "regenerate";
};

export type ChatMessage = {
  /** Balonun anahtarı. Geçmişten gelende kaydın id'si; bu oturumda gelen cevapta yerel id (akış boyunca sabit). */
  id: string;
  /** Bu oturumda gelen cevabın kayıt id'si (yerel id'den farklıysa). */
  serverId?: string;
  role: "user" | "assistant";
  content: string;
  /** Sunucu kayıt zamanı (geçmişten gelen mesajlarda). */
  createdAt?: string;
  /** Lumi cevabı akışla geliyor: metin parça parça büyür. */
  streaming?: boolean;
  /** Akış kullanıcı tarafından durduruldu: kısmi metin "Durduruldu" notuyla kalır. */
  stopped?: boolean;
  memoryAction?: ChatMemoryAction;
  /** Açık bellek komutunun cevabı (yeniden yanıtlanamaz). */
  memoryReply?: boolean;
  /**
   * Bu cevabın eylem kartları (görev ekledi, su yazdı, onay bekliyor…): akışta geldikçe id ile tekilleşir, geçmişte
   * cevapla birlikte gelir. Kartlı cevap yeniden yanıtlanamaz (yapılan iş ikinci kez yapılmasın).
   */
  actions?: ActionView[];
  /** Cevap web aramasına dayanıyorsa kaynakları (balonun altında "Kaynaklar"); `done` ve geçmişle gelir. */
  sources?: WebSource[];
  failure?: ChatFailure;
};

export type ChatThread = {
  id: string;
  title: string | null;
  /** YYYY-MM-DD (Europe/Istanbul) */
  threadDate: string;
  createdAt: string;
  updatedAt: string;
};

export type ThreadDateGroup = {
  date: string;
  label: string;
  threads: ChatThread[];
};

/** Boş sohbetin ilk (kaydedilmeyen) Lumi mesajı: açılışta bugünün özeti, "Yeni sohbet"te kısa karşılama. */
export type GreetingKind = "greet" | "fresh";

/**
 * Cevap bekleme durumu. waiting: istek gitti, ilk metin parçası gelmedi ("Lumi düşünüyor"). streaming: metin akıyor.
 * remote: cevap bu sayfanın isteği dışında üretiliyor (sayfadan çıkılıp dönüldü, bağlantı koptu); geçmiş kısa aralıkla
 * yeniden okunur ("Lumi hâlâ yanıtlıyor").
 */
export type ChatPendingPhase = "waiting" | "streaming" | "remote";

export type ChatPending = {
  phase: ChatPendingPhase;
  startedAt: number;
  /** Lumi bir araç çalıştırıyor: yazıyor göstergesinin metni ("Görevlere bakıyor…"); metin akınca ya da bitince kalkar. */
  toolLabel?: string;
};

export type MemoryItem = {
  id: string;
  type: string;
  content: string;
};
