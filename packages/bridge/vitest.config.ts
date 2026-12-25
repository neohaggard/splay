import { defineConfig } from "vitest/config"

// Each file runs a real app and a real browser, so two at a time is what a shared machine can take
export default defineConfig({ test: { include: ["test/**/*.test.ts"], testTimeout: 40_000, hookTimeout: 90_000, maxWorkers: 2, globalSetup: "test/support/setup.ts" } })
