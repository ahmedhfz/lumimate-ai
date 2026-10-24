// Asistan (Lumi sohbeti) istemci tipleri. Sunucu sözleşmesi: GET/POST /api/ai/chat, POST /api/ai/chat/threads.

export type ChatMemoryAction = {
  label: string;
  content: string;
  kind: "remember" | "forget";
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Yeni gelen cevap: daktilo efektiyle yazılır (hareketi azalt açıkken anında). */
  animate?: boolean;
  memoryAction?: ChatMemoryAction;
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

export type MemoryItem = {
  id: string;
  type: string;
  content: string;
};
