import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  use: { baseURL: "http://localhost:4179", channel: "chrome", permissions: ["clipboard-read", "clipboard-write"] },
  webServer: { command: "npm run build && npm run preview", port: 4179, reuseExistingServer: true },
});
