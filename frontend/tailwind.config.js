/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        canvas: "var(--qm-canvas)",
        surface: "var(--qm-surface)",
        elevated: "var(--qm-elevated)",
        border: "var(--qm-border)",
        muted: "var(--qm-muted)",
        ink: "var(--qm-ink)",
        accent: "var(--qm-accent)",
        amber: "var(--qm-amber)",
        success: "var(--qm-success)",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        glow: "0 0 80px -20px var(--qm-glow)",
      },
    },
  },
  plugins: [],
};
