import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./tests/e2e",
  reporter: "list",
  use: {
    baseURL,
    channel: process.env.PW_CHANNEL,
    trace: "retain-on-failure",
  },
  projects: [375, 1280].map(width => ({
    name: "chromium-" + width,
    use: { viewport: { width, height: 900 } },
  })),
  webServer: {
    command: "python3 scripts/preview.py",
    url: baseURL,
    stderr: "ignore",
    reuseExistingServer: false,
  },
});
