import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const TEST_APP_URL = "https://app.gomate.test";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations("./migrations");
      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            APP_URL: TEST_APP_URL,
            ENVIRONMENT: "test",
            BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123456789",
            TEST_MIGRATIONS: migrations,
          },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./tests/setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Keep a single workerd worker and its module graph for the whole suite.
    // The database reset in tests/setup.ts provides per-test state isolation.
    isolate: false,
    maxWorkers: 2,
    // @winkfold/avatars exceeds workerd's inline module-cache message limit.
    fsModuleCache: false,
  },
});
