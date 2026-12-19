# @gomate/api

GoMate 后端：TypeScript + Hono Worker + D1（权威存储），配合 R2（公开媒体）、KV（可陈旧公开配置）、Cron 与可替换发信 adapter。

- 入口：公开入口（原生端，只认 bearer）、内部 Web 入口（Service Binding，仅处理浏览器 Cookie）与 `scheduled` 定时任务。
- 目录：`src/http/`（路由与验证 schema）、`src/modules/`（identity / places / tags / activities / messaging / notices）、`src/cloudflare/`、`migrations/`、`tests/`。
- 契约：路由 schema 导出 `packages/api-client/contract/openapi.json`。
- 生产配置指向 Cloudflare 生产资源；本地与预览验证使用 preview/本地配置和 `--local`。

Phase 0 起逐步补齐（任务 #6、#9）。
