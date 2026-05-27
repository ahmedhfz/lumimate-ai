import type { Config } from "tailwindcss";

// Tailwind tema ayarları: uygulamanın lila-beyaz renk ve gölge sistemi.
const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "rgb(var(--color-ink) / <alpha-value>)",
        muted: "rgb(var(--color-muted) / <alpha-value>)",
        lilac: "rgb(var(--color-lilac) / <alpha-value>)",
        canvas: "rgb(var(--color-canvas) / <alpha-value>)",
        border: "rgb(var(--color-border) / <alpha-value>)",
        primary: "rgb(var(--color-primary) / <alpha-value>)",
        success: "rgb(var(--color-success) / <alpha-value>)",
        warning: "rgb(var(--color-warning) / <alpha-value>)",
        helper: "rgb(var(--color-helper) / <alpha-value>)",
        rose: "rgb(var(--color-rose) / <alpha-value>)",
      },
      boxShadow: {
        card: "var(--shadow-card)",
        soft: "var(--shadow-soft)",
        button: "var(--shadow-button)",
      },
      borderRadius: {
        card: "24px",
        button: "16px",
      },
      backgroundImage: {
        "hero-lilac": "var(--surface-panel)",
        "primary-soft": "var(--primary-soft)",
      },
    },
  },
  plugins: [],
};

export default config;
