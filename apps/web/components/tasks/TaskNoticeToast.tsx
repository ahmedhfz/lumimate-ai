"use client";

import { useEffect } from "react";
import { useToast } from "@/components/ui/glass";
import { useOptionalDashboardTasks, type TaskNotice } from "@/lib/use-dashboard-data";

// Her bildirim bir kez gösterilir: köprü birden çok yerde bağlı olsa da (kabuktaki görev paneli ve sayfanın
// TaskUndoToast'ı) ya da sayfa değişip yeniden bağlansa da aynı hata ikinci kez çıkmaz.
const announcedNotices = new WeakSet<TaskNotice>();

/**
 * Veri katmanının kaydetme hatası bildirimini (`taskNotice`) genel toast'a bağlar: "Görev eklenemedi · Tekrar dene".
 * Görsel öğe render etmez. Kaydetme iyimser olduğu için panel çoktan kapanmıştır; hata yalnız buradan duyurulur.
 * Kabuktaki TaskFormModal her dashboard sayfasında bağlı olduğu için kullanıcı başka sayfaya geçse de görünür.
 */
export function TaskNoticeToast() {
  const tasks = useOptionalDashboardTasks();
  const { showToast } = useToast();
  const notice = tasks?.taskNotice ?? null;
  const dismissTaskNotice = tasks?.dismissTaskNotice;

  useEffect(() => {
    if (!notice || !dismissTaskNotice || announcedNotices.has(notice)) return;
    announcedNotices.add(notice);
    showToast({
      text: notice.text,
      kind: "error",
      onRetry: notice.retry,
      onClose: () => dismissTaskNotice(notice.id),
    });
  }, [notice, dismissTaskNotice, showToast]);

  return null;
}
