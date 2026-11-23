import type { SolarIconName } from "@/components/icons/solar";
import { longDateLabel, relativeDayLabel, taskEndTime } from "@/components/tasks/task-visuals";
import { sortTasksByTime } from "@/lib/features/tasks/selectors";
import type { AppTask } from "@/lib/features/tasks/types";
import { dashboardPageResults } from "@/lib/navigation";
import { goShortcutHint } from "./shortcuts";

// Komut paletinin saf sonuç modeli (CommandPalette çizer). Gruplar: Eylemler, Sayfalar, Görevler.
// Sıralama: başlık eşleşmesi (baştan ya da kelime başından 3, içinde 2) açıklama/kategori eşleşmesinin (1) önüne geçer;
// gruplar en iyi eşleşmelerine göre dizilir. Sorgu varken her zaman "+ Görev ekle: “…”" satırı vardır; hiçbir başlık
// eşleşmiyorsa en üsttedir (Enter yazılanı görev olarak ekler), eşleşen varsa en sondadır.

export type PaletteCommand =
  | { type: "href"; href: string }
  | { type: "task"; taskId: string }
  | { type: "create-task"; title: string }
  | { type: "add-meal" }
  | { type: "shortcuts" };

export type PaletteItem = {
  id: string;
  label: string;
  sub: string;
  icon: SolarIconName;
  /** Klavye kısayolu ipucu (ör. "N", "G T"). */
  hint?: string;
  command: PaletteCommand;
};

export type PaletteGroupKey = "actions" | "pages" | "tasks";

export type PaletteGroup = { key: PaletteGroupKey; label: string; items: PaletteItem[] };

type PaletteInput = {
  query: string;
  /** Aktif aralığın görevleri. */
  tasks: AppTask[];
  /** Bugünü içeren liste (aktif aralık bugünü kapsamasa da). */
  todayRangeTasks: AppTask[];
  /** todayRangeTasks hazır mı ("bugün" listesi yalnız hazırken gösterilir). */
  todayReady: boolean;
  todayKey: string;
};

const TASK_LIMIT_EMPTY = 4;
const TASK_LIMIT_QUERY = 6;

export function normalizeQuery(value: string) {
  return value.trim().toLocaleLowerCase("tr-TR");
}

/** Eşleşme puanı: başlık başta ya da bir kelimenin başında 3, başlığın içinde 2, ek metinde (açıklama, kategori) 1. */
export function matchScore(query: string, title: string, extra = ""): number {
  if (!query) return 0;
  const head = title.toLocaleLowerCase("tr-TR");
  if (head.startsWith(query) || head.includes(` ${query}`)) return 3;
  if (head.includes(query)) return 2;
  return extra.toLocaleLowerCase("tr-TR").includes(query) ? 1 : 0;
}

/** "Bugün" / "Yarın" / "Dün", diğer günler "22 Ekim Perşembe" (görev panelleriyle aynı yardımcılar). */
function dayLabel(dateKey: string, todayKey: string) {
  return relativeDayLabel(dateKey, todayKey) ?? longDateLabel(dateKey, todayKey);
}

/** Bitiş saati yoksa (ya da başlangıçla aynıysa) yalnız başlangıç: bitişsiz görevin ham endTime'ı gösterilmez. */
function taskTime(task: AppTask) {
  const end = taskEndTime(task);
  return end && end !== task.startTime ? `${task.startTime}–${end}` : task.startTime;
}

function taskItem(task: AppTask, todayKey: string): PaletteItem {
  return {
    id: `task-${task.id}`,
    label: task.title,
    sub: `${dayLabel(task.dueDate, todayKey)} · ${taskTime(task)} · ${task.category}${task.status === "done" ? " · tamamlandı" : ""}`,
    icon: "checklist-minimalistic",
    command: { type: "task", taskId: task.id },
  };
}

const fixedActions: (PaletteItem & { keywords: string })[] = [
  {
    id: "action-meal",
    label: "Öğün ekle",
    sub: "Beslenme'ye öğün kaydet",
    icon: "chef-hat-minimalistic",
    command: { type: "add-meal" },
    keywords: "beslenme yemek kalori",
  },
  {
    id: "action-shortcuts",
    label: "Klavye kısayolları",
    // Kısa tutulur: 390 px telefonda (fiziksel klavyeyle) satıra sığsın, "…" ile kesilmesin.
    sub: "Tek tuşla görev ekle, sayfa değiştir",
    icon: "lightbulb",
    hint: "?",
    command: { type: "shortcuts" },
    keywords: "kısayol tuş klavye",
  },
];

export function buildPaletteGroups({ query, tasks, todayRangeTasks, todayReady, todayKey }: PaletteInput): PaletteGroup[] {
  const q = normalizeQuery(query);
  const rawTitle = query.trim();

  // Sayfalar
  const pages = dashboardPageResults
    .map((page, index) => ({ page, index, score: q ? matchScore(q, page.title, page.description) : 0 }))
    .filter((entry) => !q || entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ page, score }) => ({
      score,
      item: {
        id: `page-${page.href}`,
        label: page.title,
        sub: page.description,
        icon: page.icon,
        hint: goShortcutHint(page.href) ?? undefined,
        command: { type: "href", href: page.href },
      } satisfies PaletteItem,
    }));

  // Görevler: sorgu yoksa bugünün açık görevleri; sorguyla aktif aralık + bugünün listesi (tekrarsız).
  // Eşit puanda bugün, sonra yaklaşan günler (yakından uzağa), en son geçmiş günler (yakından uzağa).
  const rank = (dateKey: string) => (dateKey === todayKey ? 0 : dateKey > todayKey ? 1 : 2);
  const byDay = (a: AppTask, b: AppTask) => {
    const byRank = rank(a.dueDate) - rank(b.dueDate);
    if (byRank !== 0) return byRank;
    return rank(a.dueDate) === 2 && a.dueDate !== b.dueDate ? b.dueDate.localeCompare(a.dueDate) : 0;
  };
  let taskEntries: { score: number; item: PaletteItem }[];
  if (q) {
    const seen = new Set(tasks.map((task) => task.id));
    const pool = todayRangeTasks === tasks ? tasks : [...tasks, ...todayRangeTasks.filter((task) => !seen.has(task.id))];
    taskEntries = sortTasksByTime(pool)
      .sort(byDay)
      .map((task) => ({ task, score: matchScore(q, task.title, `${task.description} ${task.category}`) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, TASK_LIMIT_QUERY)
      .map(({ task, score }) => ({ score, item: taskItem(task, todayKey) }));
  } else {
    taskEntries = todayReady
      ? sortTasksByTime(todayRangeTasks.filter((task) => task.dueDate === todayKey && task.status !== "done"))
          .slice(0, TASK_LIMIT_EMPTY)
          .map((task) => ({ score: 0, item: taskItem(task, todayKey) }))
      : [];
  }

  // Eylemler: "Görev ekle" (sorguyla "+ Görev ekle: “…”"), "Öğün ekle", "Klavye kısayolları".
  const createItem: PaletteItem = rawTitle
    ? {
        id: "action-create",
        label: `+ Görev ekle: “${rawTitle}”`,
        sub: "Görev ekleme panelini bu başlıkla aç",
        icon: "add-circle",
        command: { type: "create-task", title: rawTitle },
      }
    : {
        id: "action-create",
        label: "Görev ekle",
        sub: "Yeni görev",
        icon: "add-circle",
        hint: "N",
        command: { type: "create-task", title: "" },
      };
  const actionEntries = fixedActions
    .map(({ keywords, ...item }) => ({ item, score: q ? matchScore(q, item.label, keywords) : 0 }))
    .filter((entry) => !q || entry.score > 0);

  const best = Math.max(0, ...pages.map((e) => e.score), ...taskEntries.map((e) => e.score), ...actionEntries.map((e) => e.score));
  // Başlık eşleşmesi yoksa (yalnız açıklama/kategori ya da hiç) yazılan büyük olasılıkla yeni bir görevdir.
  const createFirst = Boolean(q) && best < 2;
  const actions = q
    ? createFirst
      ? [createItem, ...actionEntries.map((e) => e.item)]
      : [...actionEntries.map((e) => e.item), createItem]
    : [createItem, ...actionEntries.map((e) => e.item)];
  const actionScore = createFirst ? Number.POSITIVE_INFINITY : Math.max(0, ...actionEntries.map((e) => e.score));

  const groups: (PaletteGroup & { score: number; order: number })[] = [
    { key: "actions", label: "Eylemler", items: actions, score: q ? actionScore : 1, order: q ? 2 : 0 },
    { key: "pages", label: "Sayfalar", items: pages.map((e) => e.item), score: Math.max(0, ...pages.map((e) => e.score)), order: 0 },
    { key: "tasks", label: "Görevler", items: taskEntries.map((e) => e.item), score: Math.max(0, ...taskEntries.map((e) => e.score)), order: 1 },
  ];

  return groups
    .filter((group) => group.items.length > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ key, label, items }) => ({ key, label, items }));
}
