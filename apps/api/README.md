# @gomate/api

GoMate 后端：TypeScript + Hono Worker + D1（权威存储），配合 R2（公开媒体）、KV（可陈旧公开配置）、Cron 与可替换发信 adapter。

- 入口：公开入口（原生端，只认 bearer）、内部 Web 入口（Service Binding，仅处理浏览器 Cookie）与 `scheduled` 定时任务。
- 目录：`src/http/`（路由与验证 schema）、`src/modules/`（identity / places / tags / activities / messaging / notices）、`src/cloudflare/`、`migrations/`、`tests/`。
- 契约：路由 schema 导出 `packages/api-client/contract/openapi.json`。
- 生产配置指向 Cloudflare 生产资源；本地与预览验证使用 preview/本地配置和 `--local`。

## 本地验证

- `pnpm --filter @gomate/api test`：Vitest + `@cloudflare/vitest-plugin` 在 workerd 里跑 D1 迁移、入口隔离、Better Auth / OAuth 流程与并发原子性测试（每次测试自动应用 `migrations/` 并清库）。
- `pnpm --filter @gomate/api run openapi:export` 重新导出 OpenAPI 3.1 快照；`openapi:check` 校验漂移（CI 必跑）。
- `pnpm --filter @gomate/api run build`：wrangler dry-run 打包。

## 预览部署（仅 preview 绑定，不碰生产）

```bash
pnpm --filter @gomate/api exec wrangler d1 migrations apply gomate-v2-db-preview --remote --env preview --config wrangler.jsonc
pnpm --filter @gomate/api exec wrangler deploy --env preview --config wrangler.jsonc
pnpm --filter @gomate/api exec wrangler secret put BETTER_AUTH_SECRET --env preview --config wrangler.jsonc
```

`env.preview` 的 `APP_URL` 指向 `gomate-v2-web-preview` 的 workers.dev 域名；Web Worker 通过 Service Binding `entrypoint: "WebEntry"` 接入，并需 `redirect: "manual"` 原样转发 `Set-Cookie`。
