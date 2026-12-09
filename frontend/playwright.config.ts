import { defineConfig } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:8000";
const port = new URL(baseURL).port || "8000";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  webServer: process.env.PLAYWRIGHT_START_SERVER ? {
    command: `python manage.py runserver 127.0.0.1:${port} --noreload`,
    cwd: "..",
    url: `http://127.0.0.1:${port}/api/auth/session/`,
    timeout: 30_000,
  } : undefined,
  use: {
    actionTimeout: 15_000,
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
});
