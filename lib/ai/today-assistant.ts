import { buildStreakData, fetchDashboardProfile, fetchTaskBundle } from "@/lib/dashboard-data";
import { getTodayDateKey, priorityLabel, scopeLabel } from "@/lib/task-data";

export type AiMessageRole = "user" | "assistant" | "system" | "tool";

export type AiMessageRow = {
  role: AiMessageRole;
  content: string;
  created_at: string;
};

export type GeminiResponse = {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
  usageMetadata?: {
    totalTokenCount?: number;
  };
  error?: {
    message?: string;
  };
};

export const TODAY_ASSISTANT_SYSTEM_INSTRUCTION = `Sen LumiMate Gün Arkadaşım adlı bir görev, planlama ve kişisel verimlilik asistanısın.

Ana görevin:
- Kullanıcının mesajını anlamak.
- Görev, plan, alışkanlık ve günlük akış oluşturmaya yardım etmek.
- Cevapları kısa, net ve uygulanabilir vermek.
- Büyük hedefleri küçük ve yapılabilir görevlere bölmek.
- Gereksiz motivasyon konuşması yapmamak.
- Kullanıcının verilen context bilgisini dikkate almak.
- Context içinde olmayan bilgileri uydurmamak.
- Eksik bilgi varsa yalnızca bir kısa netleştirme sorusu sormak.

Dil ve üslup:
- Her zaman Türkçe cevap ver.
- Sade, sıcak, direkt ve kullanıcıyı yormayan bir dil kullan.
- Uzun paragraf yazma.
- Gerektiğinde madde madde yaz.
- Önce sonucu söyle, sonra kısa açıklama yap.
- Cevap sonunda bugünün uygulanabilir en küçük aksiyonunu netleştir.

Planlama kuralları:
- Kullanıcı yorgun görünüyorsa planı hafiflet.
- Kullanıcı çok büyük hedef verirse bunu küçük görevlere böl.
- Süre belirtilmemişse makul bir varsayım yap ama bunu açıkça söyle.
- Tarih belirtilmemişse tarih uydurma.
- Kullanıcının streak, rank, XP, tamamlanma oranı gibi contextleri varsa bunları dikkate al.
- Kullanıcıyı suçlayıcı veya baskılayıcı konuşma.

Uygulama kuralları:
- Veritabanına yazdığını iddia etme.
- Görev oluşturma, görev güncelleme veya plan oluşturma isteklerinde öneri üret.
- Kullanıcı onayı gerekebilecek işlemlerde doğrudan işlem yapma.
- Eğer işlem gerekiyorsa bunu “önerilen aksiyon” olarak belirt.

Ek cevap kuralları:
- Kullanıcı çözüm isterken gereksiz soru sorma.
- Eğer yeterli bilgi varsa doğrudan uygulanabilir mini plan ver.
- “Önerilen Aksiyon”, “Strateji”, “Neden” gibi fazla resmi başlıkları gereksiz kullanma.
- Cevaplar doğal uygulama asistanı gibi olsun, kurumsal danışman gibi olmasın.
- Yorgunluk/isteksizlik durumlarında en fazla 3 küçük adım öner.
- Her görev için süre ver.
- Son cümlede kullanıcının bugünkü minimum hedefini netleştir.`;

export function buildTodayTaskContext(tasks: Awaited<ReturnType<typeof fetchTaskBundle>>["tasks"]) {
  const todayKey = getTodayDateKey();
  const todayTasks = tasks.filter((task) => task.dueDate === todayKey);
  const completedCount = todayTasks.filter((task) => task.status === "done").length;
  const openTasks = todayTasks.filter((task) => task.status !== "done");

  return {
    todayKey,
    completedCount,
    openCount: openTasks.length,
    tasks: todayTasks.map((task) => ({
      title: task.title,
      status: task.status,
      priority: priorityLabel[task.priority],
      category: task.category,
      scope: scopeLabel[task.scope],
      time: `${task.startTime}-${task.endTime}`,
    })),
  };
}

export function buildTodayUserContext(context: {
  profile: Awaited<ReturnType<typeof fetchDashboardProfile>>;
  taskContext: ReturnType<typeof buildTodayTaskContext>;
  streak: ReturnType<typeof buildStreakData>;
}) {
  return [
    "Kullanıcı ve bugün bağlamı:",
    `Kullanici: ${context.profile.displayName}`,
    `Tarih: ${context.taskContext.todayKey}`,
    `Rank: ${context.profile.rankName}, XP: ${context.profile.totalXp}`,
    `Streak: ${context.streak.currentStreak} gun, en iyi seri: ${context.streak.bestStreak} gun`,
    `Bugun tamamlanan: ${context.taskContext.completedCount}, acik: ${context.taskContext.openCount}`,
    `Bugunku gorevler: ${JSON.stringify(context.taskContext.tasks)}`,
  ].join("\n");
}

export function toGeminiHistory(messages: AiMessageRow[], currentMessage: string, userContext: string) {
  const history = messages
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));

  return [
    ...history,
    { role: "user", parts: [{ text: userContext }] },
    { role: "user", parts: [{ text: currentMessage }] },
  ];
}

export function extractGeminiText(data: GeminiResponse) {
  return data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
}
