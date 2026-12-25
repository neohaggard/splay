import { defineConfig } from "@playwright/test"

// GitHub's machines draw without a graphics card, several times slower than a laptop
const ci = !!process.env.CI

export default defineConfig({
  testDir: "tests",
  timeout: ci ? 120_000 : 25_000,
  expect: { timeout: ci ? 20_000 : 6_000 },
  fullyParallel: true,
  workers: ci ? 2 : 4,
  reporter: "list",
  use: { baseURL: "http://localhost:4417", viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  webServer: { command: "bun run dev", url: "http://localhost:4417", reuseExistingServer: true },
})
