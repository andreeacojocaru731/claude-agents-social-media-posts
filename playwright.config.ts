import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

config({ path: ".env.test" });

// SAFETY: the e2e setup deletes every picture. Refuse to run unless it targets a dedicated test database.
const dbName = new URL(process.env.DATABASE_URL ?? "postgres://invalid/").pathname.replace(/^\//, "");
if (!/test/i.test(dbName)) {
  throw new Error(`Refusing to run e2e: DATABASE_URL must point at a dedicated test database (got "${dbName || "<unset>"}"). Set it in .env.test.`);
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: "http://localhost:3100", trace: "on-first-retry" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run dev -- -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: false, // SEC-20: never run the delete-everything setup against a server we did not start
    timeout: 120_000,
    env: {
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      ENCRYPTION_KEY: process.env.ENCRYPTION_KEY ?? "",
      // ADR-0004 s. 10.2: owner tools are off unless the e2e run asks for them (E2E_OWNER=1).
      OWNER_TOOLS_ENABLED: process.env.E2E_OWNER === "1" ? "1" : "",
    },
  },
});
