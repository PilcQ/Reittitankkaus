import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// Julkisia arvoja: avaimella pääsee vain siihen, minkä tietokannan RLS sallii.
// Oman Supabase-projektin voi antaa samannimisillä ympäristömuuttujilla.
process.env.VITE_SUPABASE_URL ??= "https://dabilhjqqqovztfprepy.supabase.co";
process.env.VITE_SUPABASE_KEY ??= "sb_publishable_gvaJo2ii3FrQzi3WcI9Ktg_3kkqLPkj";

export default defineConfig({
  // Suhteelliset osoitteet toimivat GitHub Pagesin alihakemistossa ja omassa verkkotunnuksessa.
  base: "./",
  plugins: [
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      workbox: { globPatterns: ["**/*.{js,css,html,svg,png}"] },
      manifest: {
        id: "./",
        name: "Reittitankkaus",
        short_name: "Reittitankkaus",
        description: "Halvin polttoaine matkan varrelta",
        lang: "fi",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#0a4c9b",
        theme_color: "#0a4c9b",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
