"use client";

import { useId } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import type { WebSource } from "./types";

/**
 * Web aramasına dayanan Lumi cevabının kaynakları (Anthropic, web araması çıktısı kullanıcıya gösterildiğinde kaynağın
 * gösterilmesini şart koşar). Cevabın altında, eylem kartlarıyla aynı yüzey katmanında tek kart: satırlar ince çizgiyle
 * ayrılır, her satır sayfanın başlığı ve alan adıdır. Bağlantı yeni sekmede açılır (`noopener noreferrer nofollow`);
 * adresler sunucuda ve istemcide yalnız http(s) olarak doğrulanmıştır (lib/ai/web-sources.ts).
 */
export function WebSourceList({ sources, className }: { sources: WebSource[]; className?: string }) {
  const headingId = useId();

  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-[6px]", className)}>
      {/* Görünür etiket listenin adıdır (her cevapta ayrı başlık/bölge açılmaz; ekran okuyucuda gürültü olmasın). */}
      <p id={headingId} className="m-0 px-[4px] text-lm-caption font-medium text-[var(--ink2)]">
        Kaynaklar
      </p>
      <div className="relative w-full rounded-[18px]">
        {/* Lumi balonuyla aynı katman: mobilde cam kart, ≥1024 sohbet kartı içinde tint (cam içinde cam yok). */}
        <span aria-hidden="true" className="glass-card pointer-events-none absolute inset-0 rounded-[inherit] lg:hidden" />
        <span
          aria-hidden="true"
          className="glass-tint pointer-events-none absolute inset-0 hidden rounded-[inherit] shadow-[inset_0_1px_0_var(--glass-hi)] lg:block"
        />
        <ul aria-labelledby={headingId} className="relative m-0 list-none p-0">
          {sources.map((source, index) => (
            <li
              key={source.url}
              className={cn(
                "relative min-w-0",
                index > 0 &&
                  "before:absolute before:inset-x-[14px] before:top-0 before:h-px before:bg-[var(--line)] before:content-['']",
              )}
            >
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                aria-label={`${source.title}, ${source.domain} (yeni sekmede açılır)`}
                className="flex min-h-[48px] min-w-0 items-center gap-[10px] rounded-[18px] px-[14px] py-[6px] text-[var(--ink)] no-underline focus-visible:outline-offset-[-3px] [@media(hover:hover)]:hover:bg-[var(--tint)]"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  {/* Sayfa başlıkları uzun olur: iki satıra kadar (tek satırda telefonda ~33 karakterde kesiliyordu). */}
                  <span className="line-clamp-2 text-lm-footnote font-medium [overflow-wrap:anywhere]">{source.title}</span>
                  <span className="truncate text-lm-caption text-[var(--ink2)]">{source.domain}</span>
                </span>
                <SolarIcon name="arrow-right-up" size={16} color="var(--ink2)" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
