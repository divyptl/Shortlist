import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 90000,
  use: { baseURL: "http://127.0.0.1:38463", channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    viewport: {width:1440,height:900}, trace:"retain-on-failure" },
  webServer: { command: "node e2e/server.mjs", url: "http://127.0.0.1:38463/api/workspace", timeout: 60000 },
});
