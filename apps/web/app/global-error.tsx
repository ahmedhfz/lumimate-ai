"use client";

import * as Sentry from "@sentry/nextjs";
import NextError from "next/error";
import { useEffect } from "react";
import { isChunkLoadError, reloadForChunkError } from "@/lib/sw/chunk-recovery";

// Kök hata sınırı. Parça yükleme hatası (yeni yayından sonra eski kabuk ya da çevrimdışıyken indirilmemiş parça) Sentry'ye
// gitmez: çevrimiçiyse sayfa bir kez tazelenir, değilse sakin bir "yüklenemedi" ekranı kalır (lib/sw/chunk-recovery.ts).
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const chunkError = isChunkLoadError(error);

  useEffect(() => {
    if (chunkError) {
      reloadForChunkError();
      return;
    }
    Sentry.captureException(error);
  }, [chunkError, error]);

  if (chunkError) {
    return (
      <html lang="tr">
        <body
          style={{
            margin: 0,
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px 16px",
            background: "linear-gradient(180deg, #f7f3ff 0%, #f4effd 55%, #f0eafb 100%)",
            color: "#17133a",
            fontFamily: "var(--font-inter, Inter), ui-sans-serif, system-ui, sans-serif",
            textAlign: "center",
          }}
        >
          <main style={{ maxWidth: 360 }}>
            <h1 style={{ margin: 0, fontSize: 24, lineHeight: "30px", fontWeight: 600 }}>Sayfa yüklenemedi</h1>
            <p style={{ margin: "8px 0 0", fontSize: 15, lineHeight: "21px", color: "rgba(23, 19, 58, 0.68)" }}>
              Bağlantı gelince yeniden dene.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                marginTop: 24,
                width: "100%",
                height: 50,
                border: "none",
                borderRadius: 15,
                background: "#6d4aff",
                color: "#ffffff",
                fontSize: 15,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Yeniden dene
            </button>
          </main>
        </body>
      </html>
    );
  }

  return (
    <html lang="tr">
      <body>
        <NextError statusCode={0} />
      </body>
    </html>
  );
}
