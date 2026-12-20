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
    // 首个 worker 之后 Vitest 会带上 fsModuleCache 命中的整张模块图一次性
    // 发给 workerd（vitest-plugin 的 inlineCachedModules），引入 @winkfold/avatars
    // 后超过 workerd WebSocket 单条消息上限，后续 worker 全部崩溃；关闭缓存改为逐模块加载。
    fsModuleCache: false,
  },
});
