// Bellek API'sinin istemciye dönen görünümü (saf; istemci de içe aktarır). Sözleşme: GET/POST/PUT/PATCH /api/ai/memory,
// GET/POST /api/ai/memory/versions.

import {
  MEMORY_HARD_LIMIT,
  MEMORY_SOFT_LIMIT,
  groupMemoryLines,
  isMemorySection,
  parseMemoryChanges,
  type MemoryChange,
  type MemoryLine,
  type MemorySection,
} from "./document.ts";

export type MemorySectionView = { section: MemorySection; lines: string[] };

export type MemoryView = {
  /** Belgenin düz metni (Ayarlar'daki düzenleyici bunu açar). */
  content: string;
  sections: MemorySectionView[];
  lineCount: number;
  /** Karakter sayısı ve sınırlar (düzenleyicide sayaç). */
  length: number;
  softLimit: number;
  hardLimit: number;
  /** Sürüm denetimli yazma için (PUT/restore `expectedVersion`). */
  version: number;
  enabled: boolean;
  /** Eski kayıtlar henüz tek belgeye taşınmadı (içerik onların ham görünümüdür; ilk açılışta POST migrate). */
  needsMigration: boolean;
  updatedAt: string | null;
};

export type MemoryVersionSource = "chat" | "explicit_command" | "settings" | "migration" | "undo" | "restore";

export type MemoryVersionView = {
  version: number;
  source: MemoryVersionSource;
  createdAt: string;
  changes: MemoryChange[];
};

export function toMemoryView(state: {
  content: string;
  lines: readonly MemoryLine[];
  version: number;
  enabled: boolean;
  needsMigration: boolean;
  updatedAt: string | null;
}): MemoryView {
  return {
    content: state.content,
    sections: groupMemoryLines(state.lines),
    lineCount: state.lines.length,
    length: state.content.length,
    softLimit: MEMORY_SOFT_LIMIT,
    hardLimit: MEMORY_HARD_LIMIT,
    version: state.version,
    enabled: state.enabled,
    needsMigration: state.needsMigration,
    updatedAt: state.updatedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Sunucu cevabını savunmacı okur (istemci). */
export function parseMemoryView(raw: unknown): MemoryView | null {
  if (!isRecord(raw) || typeof raw.content !== "string" || typeof raw.version !== "number" || !Array.isArray(raw.sections)) {
    return null;
  }
  const sections = raw.sections.flatMap((item): MemorySectionView[] => {
    if (!isRecord(item) || !isMemorySection(item.section) || !Array.isArray(item.lines)) return [];
    const lines = item.lines.filter((line): line is string => typeof line === "string" && line.trim().length > 0);
    return lines.length > 0 ? [{ section: item.section, lines }] : [];
  });
  return {
    content: raw.content,
    sections,
    lineCount: sections.reduce((total, section) => total + section.lines.length, 0),
    length: typeof raw.length === "number" ? raw.length : raw.content.length,
    softLimit: typeof raw.softLimit === "number" ? raw.softLimit : MEMORY_SOFT_LIMIT,
    hardLimit: typeof raw.hardLimit === "number" ? raw.hardLimit : MEMORY_HARD_LIMIT,
    version: raw.version,
    enabled: raw.enabled !== false,
    needsMigration: raw.needsMigration === true,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}

const SOURCES = new Set<MemoryVersionSource>(["chat", "explicit_command", "settings", "migration", "undo", "restore"]);

export function parseMemoryVersions(raw: unknown): MemoryVersionView[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): MemoryVersionView[] => {
    if (!isRecord(item) || typeof item.version !== "number" || typeof item.createdAt !== "string") return [];
    if (!SOURCES.has(item.source as MemoryVersionSource)) return [];
    return [
      {
        version: item.version,
        source: item.source as MemoryVersionSource,
        createdAt: item.createdAt,
        changes: parseMemoryChanges(item.changes),
      },
    ];
  });
}

/** Sürüm geçmişinde kaynağın etiketi. */
export const MEMORY_SOURCE_LABELS: Record<MemoryVersionSource, string> = {
  chat: "Sohbette Lumi",
  explicit_command: "“Bunu hatırla / unut”",
  settings: "Sen düzenledin",
  migration: "Tek belgeye taşındı",
  undo: "Geri alındı",
  restore: "Geri yüklendi",
};
