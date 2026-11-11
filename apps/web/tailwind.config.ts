import type { Config } from "tailwindcss";

// Liquid Glass token'ı → Tailwind rengi. color-mix sayesinde opaklık niteleyicisi de çalışır (ör. bg-lm-pri/12).
const lmColor = (token: string) =>
  `color-mix(in srgb, var(--${token}) calc(<alpha-value> * 100%), transparent)`;

// Yoğunluğa göre ölçeklenen boşluklar: p-d-16 = calc(16px * var(--dS)).
const densitySpacing = Object.fromEntries(
  [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32].map((px) => [`d-${px}`, `calc(${px}px * var(--dS))`]),
);

// Tailwind tema ayarları: Liquid Glass token'ları (lm-*), yoğunluk boşlukları ve hareket eğrileri.
const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "var(--font-inter, Inter)",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          "sans-serif",
        ],
      },
      // Punto skalası: arayüz yalnız bu adımları kullanır (text-lm-body vb.); keyfi text-[Npx] yazılmaz.
      // Kalınlık 400 (gövde), 500 (etiket, ikincil buton), 600 (başlık, rakam, birincil buton). Büyük
      // adımlarda Inter'in opsz ekseni display kesimini kendiliğinden seçer; harf aralığı ona göre hafiftir.
      fontSize: {
        "lm-caption": ["12px", { lineHeight: "16px" }],
        "lm-footnote": ["13px", { lineHeight: "18px" }],
        "lm-body": ["15px", { lineHeight: "21px" }],
        "lm-input": ["16px", { lineHeight: "22px" }],
        "lm-headline": ["17px", { lineHeight: "22px", letterSpacing: "-0.005em" }],
        "lm-title3": ["20px", { lineHeight: "26px", letterSpacing: "-0.01em" }],
        "lm-title2": ["24px", { lineHeight: "30px", letterSpacing: "-0.015em" }],
        "lm-title1": ["32px", { lineHeight: "38px", letterSpacing: "-0.02em" }],
        "lm-display": ["44px", { lineHeight: "48px", letterSpacing: "-0.02em" }],
        "lm-hero": ["56px", { lineHeight: "60px", letterSpacing: "-0.025em" }],
      },
      colors: {
        // Liquid Glass: text-lm-ink, bg-lm-pri, text-lm-pri-text, border-lm-glass-border ...
        lm: {
          bg1: lmColor("bg1"),
          bg2: lmColor("bg2"),
          bg3: lmColor("bg3"),
          ink: lmColor("ink"),
          ink2: lmColor("ink2"),
          ink3: lmColor("ink3"),
          line: lmColor("line"),
          pri: lmColor("pri"),
          "pri-text": lmColor("pri-text"),
          "on-pri": lmColor("on-pri"),
          "pri-soft": lmColor("pri-soft"),
          ok: lmColor("ok"),
          "ok-text": lmColor("ok-text"),
          "ok-soft": lmColor("ok-soft"),
          warn: lmColor("warn"),
          "warn-text": lmColor("warn-text"),
          "warn-soft": lmColor("warn-soft"),
          help: lmColor("help"),
          "help-text": lmColor("help-text"),
          "help-soft": lmColor("help-soft"),
          rose: lmColor("rose"),
          "rose-text": lmColor("rose-text"),
          "rose-soft": lmColor("rose-soft"),
          tint: lmColor("tint"),
          track: lmColor("track"),
          light: lmColor("light"),
          scrim: lmColor("scrim"),
          "glass-border": lmColor("glass-border"),
          "glass-hi": lmColor("glass-hi"),
        },
      },
      boxShadow: {
        glass: "var(--glass-shadow)",
        "lm-pri": "var(--pri-shadow)",
      },
      backgroundImage: {
        "lm-page": "linear-gradient(180deg, var(--bg1) 0%, var(--bg2) 55%, var(--bg3) 100%)",
      },
      spacing: densitySpacing,
      transitionTimingFunction: {
        premium: "var(--ease-premium)",
        spring: "var(--ease-spring)",
      },
      animation: {
        // Keyframe'ler app/globals.css içinde (prototip adlarıyla).
        "lm-rise": "lmRise 820ms var(--ease-premium) both",
        "lm-fade": "lmFade 520ms ease both",
        "lm-spin": "lmSpin 700ms linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
