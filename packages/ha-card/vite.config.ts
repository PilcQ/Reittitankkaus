import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    // Yksi tiedosto suoraan integraation mukaan. Se ei ole versionhallinnassa.
    lib: { entry: "src/index.ts", formats: ["es"], fileName: () => "reittitankkaus-card.js" },
    outDir: "../../custom_components/reittitankkaus/frontend",
    emptyOutDir: false,
    // light-dark() pitää jättää selaimelle, koska värit vaihtuvat Home Assistantin teeman mukaan.
    cssTarget: "esnext",
  },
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
