"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { preload } from "react-dom";
import { useLumiSuggestions } from "@/components/layout/LumiIsland";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { ErrorNotice, PageTitle } from "@/components/ui/glass";
import { getTodayDateKey, type TaskFormValues } from "@/lib/task-data";
import {
  useDashboardAnalytics,
  useReportAnalyticsAge,
  useDashboardProfile,
  useDashboardProfileReload,
  useDashboardTasks,
} from "@/lib/use-dashboard-data";
import { cn } from "@/lib/utils";
import { InsightsCard } from "./InsightsCard";
import { ProgressCard } from "./ProgressCard";
import { RankSkeleton, StreakSkeleton, WeekSkeleton } from "./ProgressSkeletons";
import { RankCard } from "./RankCard";
import { StreakCard, streakFlameSrc } from "./StreakCard";
import { WeekCard } from "./WeekCard";
import { buildInsightRows, buildRankView, summarizeLastSevenDays } from "./progress-model";
import styles from "./progress.module.css";

/** Elle yeniden deneme: idle → retrying → done (done iken veri hâlâ yoksa deneme başarısız olmuştur). */
type RetryPhase = "idle" | "retrying" | "done";

// İlerleme (SPEC §2): seri, rank/XP, son 7 gün, içgörüler ve bellek tek akışta. Eski Seri, Raporlar ve
// Öneriler sayfaları buraya yönlenir. Veri: useDashboardAnalytics (get_task_dashboard_analytics),
// useDashboardProfile (XP/rank), useLumiSuggestions (buildSuggestions), GET /api/ai/memories.
// Boş "Son 7 gün" kartındaki görev ekleme, Bugün/Plan'daki gibi görev panelini (TaskFormModal, bugün tarihli) açar.
// Düzen: seri (kandil + boncuk zinciri) ve rank (XP tüpü) kartsız, zeminde; altında Son 7 gün ve İçgörüler kartları.
// ≤1100 tek kolon (seri ve rank ilk ekranda birlikte), >1100 iki kolon: Seri | XP, Son 7 gün | İçgörüler.
export function ProgressScreen() {
  // Seri bölümü analitik gelince takılır; alev görseli sayfa açılırken (SSR <head>'de) önden istenir.
  preload(streakFlameSrc, { as: "image", fetchPriority: "high" });
  const { analytics, loading, reload } = useDashboardAnalytics();
  // Seri ve XP gösterildiği için verinin yaşı çevrimdışı şeridine bildirilir ("Son güncelleme …").
  useReportAnalyticsAge();
  const profile = useDashboardProfile();
  const reloadProfile = useDashboardProfileReload();
  const { ready: suggestionsReady, suggestions } = useLumiSuggestions();
  const { loading: tasksLoading, saveTask } = useDashboardTasks();
  const [createOpen, setCreateOpen] = useState(false);

  // Yeniden denerken hata kartı (ve odaktaki "Tekrar dene") DOM'da kalır; iskelete dönmez. Başarıda odak gelen kartın
  // başlığına taşınır, başarısızlıkta düğmede kalır ve durum bölgesi sonucu duyurur.
  const [analyticsRetry, setAnalyticsRetry] = useState<RetryPhase>("idle");
  const [profileRetry, setProfileRetry] = useState<RetryPhase>("idle");
  const focusAfterRetry = useRef<{ streak: boolean; rank: boolean }>({ streak: false, rank: false });
  const streakHeadingRef = useRef<HTMLHeadingElement>(null);
  const rankHeadingRef = useRef<HTMLHeadingElement>(null);

  const week = useMemo(() => {
    if (!analytics) return null;
    // Analitiğin "bugün"ü (RPC p_today = son 10 günün sonu); sayfa gece yarısını geçse de seriyle aynı pencere.
    const todayKey = analytics.streak.days.at(-1)?.date ?? getTodayDateKey();
    return summarizeLastSevenDays(analytics.reports.days, todayKey);
  }, [analytics]);
  // profile.incomplete: profiles/ranks okunamadı; XP ve rank alanları varsayılan değerdir, gösterilmez.
  const profileFailed = profile?.incomplete === true;
  const rank = useMemo(() => (profile && !profile.incomplete ? buildRankView(profile) : null), [profile]);

  const analyticsInitialLoading = !analytics && loading && analyticsRetry !== "retrying";
  const analyticsFailed = !analytics && !analyticsInitialLoading;
  // Öneriler görevlerden gelir; görevler ilk kez yüklenirken satırlar sonradan araya girip kartı zıplatmasın diye
  // içgörüler ikisi de hazır olunca gösterilir. Görevler yüklenemezse (ready değil, loading bitti) önerisiz gösterilir.
  const insightsPending = analyticsInitialLoading || (!suggestionsReady && tasksLoading);
  const rows = insightsPending
    ? null
    : buildInsightRows(week, rank, suggestionsReady ? suggestions : [], { streakShown: Boolean(analytics) });
  const retrying = analyticsRetry === "retrying" || profileRetry === "retrying";
  const busy = insightsPending || !profile || retrying;
  const notice = busy
    ? "İlerleme yükleniyor"
    : [
        analyticsRetry === "done" && !analytics ? "Seri ve haftalık rapor yine yüklenemedi." : "",
        profileRetry === "done" && profileFailed ? "XP ve rank yine yüklenemedi." : "",
      ]
        .filter(Boolean)
        .join(" ");

  // Başarılı yeniden denemede hata kartı (ve odaktaki düğme) kalkar; odak body'ye düşmesin diye gelen kartın başlığına
  // taşınır. Kullanıcı bu arada başka bir öğeye geçtiyse odağı çalmaz.
  // Veri gelince deneme durumu sıfırlanır: sonradan arka planda düşen bir yenileme "yine yüklenemedi" diye duyurulmaz.
  useEffect(() => {
    if (!analytics) return;
    setAnalyticsRetry("idle");
    if (!focusAfterRetry.current.streak) return;
    focusAfterRetry.current.streak = false;
    if (isFocusLost()) streakHeadingRef.current?.focus();
  }, [analytics]);

  useEffect(() => {
    if (!profile || profile.incomplete) return;
    setProfileRetry("idle");
    if (!focusAfterRetry.current.rank) return;
    focusAfterRetry.current.rank = false;
    if (isFocusLost()) rankHeadingRef.current?.focus();
  }, [profile]);

  const retryAnalytics = () => {
    if (analyticsRetry === "retrying") return;
    focusAfterRetry.current.streak = true;
    setAnalyticsRetry("retrying");
    void reload().finally(() => setAnalyticsRetry((phase) => (phase === "retrying" ? "done" : phase)));
  };

  const handleCreate = async (values: TaskFormValues) => {
    const result = await saveTask(values);
    if (!result.ok) throw new Error(result.error);
    setCreateOpen(false);
  };
  // Hiç XP yoksa (hiç görev tamamlanmadı) ilk görev dili; profil bilinmiyorsa genel ifade.
  const addTaskLabel = rank && rank.totalXp === 0 ? "İlk görevini ekle" : "Görev ekle";

  const retryProfile = () => {
    if (profileRetry === "retrying") return;
    focusAfterRetry.current.rank = true;
    setProfileRetry("retrying");
    void reloadProfile().finally(() => setProfileRetry((phase) => (phase === "retrying" ? "done" : phase)));
  };

  return (
    <main aria-labelledby="progress-title" aria-busy={busy} data-mood="progress" className={cn("lm-ambient", styles.page)}>
      <PageTitle id="progress-title" title="İlerleme" className="lm-rise" />
      {/* Canlı bölge hep DOM'da durur, yalnız metni değişir (sonradan eklenen bölge çoğu ekran okuyucuda duyurulmaz). */}
      <p role="status" className="sr-only">
        {notice}
      </p>

      <div className={styles.grid} data-analytics-error={analyticsFailed || undefined}>
        {analytics ? (
          <StreakCard streak={analytics.streak} headingRef={streakHeadingRef} />
        ) : analyticsInitialLoading ? (
          <StreakSkeleton />
        ) : (
          <LoadErrorCard
            label="İlerleme verileri"
            title="Seri ve haftalık rapor yüklenemedi."
            retrying={analyticsRetry === "retrying"}
            onRetry={retryAnalytics}
            className={styles.full}
          />
        )}

        {!profile ? (
          <RankSkeleton />
        ) : profileFailed ? (
          <LoadErrorCard
            label="XP ve rank"
            title="XP ve rank yüklenemedi."
            retrying={profileRetry === "retrying"}
            onRetry={retryProfile}
          />
        ) : (
          <RankCard profile={profile} headingRef={rankHeadingRef} />
        )}

        {week ? (
          <WeekCard week={week} onAddTask={() => setCreateOpen(true)} addTaskLabel={addTaskLabel} />
        ) : analyticsInitialLoading ? (
          <WeekSkeleton />
        ) : null}

        <InsightsCard rows={rows} analyticsFailed={analyticsFailed} />
      </div>

      <TaskFormModal
        open={createOpen}
        mode="create"
        defaultDate={getTodayDateKey()}
        onClose={() => setCreateOpen(false)}
        onSubmit={handleCreate}
      />
    </main>
  );
}

function isFocusLost() {
  const active = document.activeElement;
  return !active || active === document.body;
}

function LoadErrorCard({
  label,
  title,
  retrying,
  onRetry,
  className,
}: {
  label: string;
  title: string;
  retrying: boolean;
  onRetry: () => void;
  className?: string;
}) {
  return (
    // Ortak hata notu; kartı (ızgara yeri, köşe, iç boşluk) İlerleme kartı verir.
    <ProgressCard aria-label={label} className={cn(styles.errorCard, className)}>
      <ErrorNotice surface="none" title={title} onRetry={onRetry} retrying={retrying} className="w-full" />
    </ProgressCard>
  );
}
