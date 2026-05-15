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
        ink: "#17133A",
        muted: "#6F6A8B",
        lilac: "#F3EDFF",
        canvas: "#FBFAFF",
        border: "#E9E3F5",
        primary: "#6D4AFF",
        success: "#37C978",
        warning: "#F6A23A",
        helper: "#4E8DF7",
        rose: "#F06AA6",
      },
      boxShadow: {
        card: "0 18px 48px rgba(65, 40, 130, 0.08)",
        soft: "0 12px 32px rgba(65, 40, 130, 0.06)",
        button: "0 14px 24px rgba(109, 74, 255, 0.22)",
      },
      borderRadius: {
        card: "24px",
        button: "16px",
      },
      backgroundImage: {
        "hero-lilac":
          "linear-gradient(135deg, rgba(255,255,255,0.96), rgba(246,241,255,0.92))",
        "primary-soft": "linear-gradient(135deg, #7C55FF 0%, #5A31E6 100%)",
      },
    },
  },
  plugins: [],
};

export default config;
