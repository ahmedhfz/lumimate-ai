"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { assistantHref, LumiOrb } from "@/components/layout/LumiIsland";
import { useMediaQuery } from "@/components/onboarding/intro-hooks";
import { cn } from "@/lib/utils";

type PreviewMessage = { id: string; role: "user" | "assistant"; content: string };

type ChatHistoryResponse = {
  messages?: { id: string; role: string; content: string }[];
};

type PreviewState =
  | { status: "loading" }
  | { status: "error" }
  /** compactFrom: 1360 px altında (kart içeriği kadar uzar) yalnız bu sıradan sonraki mesajlar gösterilir. */
  | { status: "ready"; messages: PreviewMessage[]; compactFrom: number };

/**
 * 1360 px ve üstünde kart üç kolonlu satırın boyuna uzar: son mesajlar alanı doldurur, sığmayan eskiler üstten
 * solarak kırpılır (tek kısa mesajda kartın üstü boş kalmaz).
 */
const WIDE_PREVIEW_COUNT = 4;

/**
 * Lumi cevabındaki **kalın** biçim (Asistan'daki ChatMessages renderInline ile aynı kural: kapanmayan ** sona kadar
 * kalın, boş vurgu yazılmaz). Önizleme ile Asistan aynı mesajı aynı gösterir; ham yıldız görünmez.
 */
function renderBold(text: string) {
  return text.split("**").map((part, index) => {
    if (index % 2 === 0) return part;
    return part ? (
      <strong key={index} className="font-[650]">
        {part}
      </strong>
    ) : null;
  });
}

/**
 * P3 "Lumi · Gün Arkadaşın" kartı. Sohbetin kendisi Asistan sekmesinde; burada bugünkü sohbetin son mesajları
 * salt okunur önizlenir (GET /api/ai/chat, AI çağrısı yok) ve "Lumi'ye yaz" Asistan'ı açar.
 * Yalnız 768 px ve üstünde görünür; dar ekranda istek de atılmaz.
 */
export function TodayLumiCard({ todayKey, className }: { todayKey: string; className?: string }) {
  const visible = useMediaQuery("(min-width: 768px)");
  const [state, setState] = useState<PreviewState>({ status: "loading" });

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    fetch(`/api/ai/chat?${new URLSearchParams({ date: todayKey }).toString()}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json().catch(() => ({}))) as ChatHistoryResponse;
        const messages = (data.messages ?? []).filter(
          (message): message is PreviewMessage =>
            (message.role === "user" || message.role === "assistant") && typeof message.content === "string",
        );
        // Dar düzende (kart içeriği kadar) son mesaj; son mesaj kullanıcınınsa ondan önceki Lumi cevabı da (P3 miniMsgs).
        const shown = messages.slice(-WIDE_PREVIEW_COUNT);
        const compactCount = shown.at(-1)?.role === "user" ? 2 : 1;
        setState({ status: "ready", messages: shown, compactFrom: Math.max(0, shown.length - compactCount) });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ status: "error" });
      });
    return () => controller.abort();
  }, [todayKey, visible]);

  return (
    <section
      aria-label="Lumi ile son sohbet"
      className={cn("glass-card lm-rise flex-[1_1_auto] flex-col gap-[12px] rounded-[30px] p-[calc(18px*var(--dS))]", className)}
      style={{ animationDelay: "180ms" }}
    >
      <div className="flex items-center gap-[10px]">
        <LumiOrb size={36} />
        <div className="min-w-0 flex-1">
          <h2 className="lm-h2">Lumi</h2>
          <p className="lm-mut m-0 mt-px text-[12px] font-semibold">Gün Arkadaşın</p>
        </div>
        <Link href={assistantHref} aria-label="Asistanı aç" className="lm-ib glass-tint lm-hv text-[var(--pri-text)]">
          <SolarIcon name="arrow-right-up" size={18} />
        </Link>
      </div>

      {/* ≥1360: alan kartın boyuna katkı vermez (contain: size), kalan yüksekliği doldurur; taşan eski mesajlar üstte solar. */}
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col justify-end gap-[8px]",
          "min-[1360px]:min-h-[104px] min-[1360px]:overflow-hidden min-[1360px]:[contain:size]",
          "min-[1360px]:[-webkit-mask-image:linear-gradient(to_bottom,transparent,#000_36px)]",
          "min-[1360px]:[mask-image:linear-gradient(to_bottom,transparent,#000_36px)]",
        )}
      >
        {state.status === "loading" ? (
          <div role="status" className="flex flex-col gap-[8px]">
            <span className="sr-only">Sohbet yükleniyor…</span>
            <span aria-hidden="true" className="h-[64px] w-[90%] rounded-[18px] bg-lm-track motion-safe:animate-pulse" />
          </div>
        ) : state.status === "error" ? (
          <p className="lm-mut m-0 text-[14px] font-medium leading-5">Sohbet önizlemesi yüklenemedi.</p>
        ) : state.messages.length === 0 ? (
          <p
            className="glass-tint m-0 max-w-[94%] self-start rounded-[18px_18px_18px_6px] px-[13px] py-[10px] text-[14px] leading-5"
            style={{ boxShadow: "inset 0 1px 0 var(--glass-hi)" }}
          >
            Bugün henüz konuşmadık. Günü sadeleştirmek ya da bir görevi küçültmek için bana yazabilirsin.
          </p>
        ) : (
          state.messages.map((message, index) => {
            // line-clamp display:-webkit-box ister; gizli mesaj geniş düzende aynı display ile geri gelir.
            const wideOnly = index < state.compactFrom && "hidden min-[1360px]:[display:-webkit-box]";
            return message.role === "user" ? (
              <p
                key={message.id}
                className={cn(
                  "m-0 line-clamp-3 max-w-[86%] flex-none self-end whitespace-pre-line break-words rounded-[18px_18px_6px_18px] bg-[var(--pri)] px-[13px] py-[10px] text-[14px] font-medium leading-5 text-[var(--on-pri)]",
                  wideOnly,
                )}
                style={{ boxShadow: "0 12px 24px -14px rgba(109, 74, 255, 0.8)" }}
              >
                <span className="sr-only">Sen: </span>
                {message.content}
              </p>
            ) : (
              <p
                key={message.id}
                className={cn(
                  "glass-tint m-0 line-clamp-6 max-w-[94%] flex-none self-start whitespace-pre-line break-words rounded-[18px_18px_18px_6px] px-[13px] py-[10px] text-[14px] leading-5",
                  wideOnly,
                )}
                style={{ boxShadow: "inset 0 1px 0 var(--glass-hi)" }}
              >
                <span className="sr-only">Lumi: </span>
                {renderBold(message.content)}
              </p>
            );
          })
        )}
      </div>

      {/* Komut paletinin "Ara" butonu gibi: alan görünümlü bağlantı, yazma Asistan'da. */}
      <Link
        href={assistantHref}
        aria-label="Asistan'da Lumi'ye yaz"
        className="glass-tint lm-hv flex h-[52px] items-center gap-[8px] rounded-full pl-[16px] pr-[4px] text-left"
      >
        <span className="lm-mut min-w-0 flex-1 truncate text-[15px]">Lumi&apos;ye yaz…</span>
        <span
          aria-hidden="true"
          className="grid h-[44px] w-[44px] flex-none place-items-center rounded-full bg-[var(--pri)] text-[var(--on-pri)]"
        >
          <SolarIcon name="plane" variant="bold" size={17} />
        </span>
      </Link>
    </section>
  );
}
