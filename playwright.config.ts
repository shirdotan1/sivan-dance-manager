import { defineConfig, devices } from "@playwright/test";

// Same env as the app (.env.local is never committed). Tests write to the
// database, so e2e/support/env.ts refuses to run unless it is the TEST project.
try {
  process.loadEnvFile(".env.local");
} catch {
  /* CI or a machine without .env.local: the guard in e2e/support/env.ts stops the run. */
}

const PORT = 3100;
export const FAULT_PORT = 3101;

export default defineConfig({
  testDir: "./e2e",
  // One shared test database: run serially and in a fixed order.
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    storageState: "e2e/.auth/state.json",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } } },
    { name: "desktop-1280", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
  ],
  // Always our own servers: they preload the write-ahead journal (e2e/support/journal.mjs).
  // A server someone else started wouldn't record what it creates, so a taken port fails the run.
  webServer: [
    {
      // Production build (env baked from .env.local, i.e. the test project).
      // Output is also teed to e2e/.state (checked for prerender errors in global teardown).
      command: `npm run build && mkdir -p e2e/.state && NODE_OPTIONS="--import ./e2e/support/journal-preload.mjs" npx next start -p ${PORT} 2>&1 | tee e2e/.state/server-${PORT}.log`,
      url: `http://localhost:${PORT}/login`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: { E2E_NO_OUTBOUND: "on" },
    },
    {
      // Same build with per-request fault injection enabled (src/lib/testFaults.ts):
      // a test opts in with the x-test-fault header; test bucket only.
      command: `mkdir -p e2e/.state && NODE_OPTIONS="--import ./e2e/support/journal-preload.mjs" npx next start -p ${FAULT_PORT} 2>&1 | tee e2e/.state/server-${FAULT_PORT}.log`,
      url: `http://localhost:${FAULT_PORT}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { MEDIA_TEST_FAULTS: "on", E2E_NO_OUTBOUND: "on" },
    },
  ],
});
