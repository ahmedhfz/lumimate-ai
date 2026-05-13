"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

type AssetImageProps = {
  src: string;
  alt: string;
  className?: string;
  imageClassName?: string;
  fallback?: React.ReactNode;
  withBackdrop?: boolean;
};

export function AssetImage({
  src,
  alt,
  className,
  imageClassName,
  fallback,
  withBackdrop = false,
}: AssetImageProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const showFallback = failed || !loaded;

  return (
    <div
      className={cn(
        "relative isolate grid place-items-center overflow-hidden rounded-[28px]",
        className,
      )}
    >
      {!failed && (
        <img
          src={src}
          alt={alt}
          className={cn(
            "absolute inset-0 z-10 h-full w-full object-contain opacity-0 drop-shadow-[0_18px_24px_rgba(70,43,142,0.18)] transition-opacity duration-300",
            loaded && "opacity-100",
            imageClassName,
          )}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
      {showFallback
        ? (fallback ?? (
          <div className="relative z-10 grid h-full min-h-24 w-full place-items-center rounded-[inherit] border border-dashed border-primary/25 bg-gradient-to-br from-white via-lilac to-[#EEE5FF] p-4 text-center text-sm font-semibold text-primary">
            Görsel eklenecek
          </div>
        ))
        : null}
      {withBackdrop ? (
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_50%_25%,rgba(255,255,255,0.95),rgba(244,237,255,0.72)_52%,rgba(230,219,255,0.38))]" />
      ) : null}
    </div>
  );
}
