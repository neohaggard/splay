import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "tests",
  timeout: 25_000,
  expect: { timeout: 6_000 },
  fullyParallel: true,
  workers: 4,
  reporter: "list",
  use: { baseURL: "http://localhost:4417", viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  webServer: { command: "bun run dev", url: "http://localhost:4417", reuseExistingServer: true },
})
