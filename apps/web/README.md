# @gomate/web

NSH Web 发布入口与 Cloudflare Worker：

- 构建 NSH Web 静态产物（HTML / JS / Wasm）并整理到 `apps/web/dist/`（不提交）。
- Worker 以 Workers Static Assets 提供静态资源，只代理同源 `/v1/*` 与明确登记的授权发现路径到 `gomate-v2-api`（固定 Service Binding），不运行领域逻辑。
- SPA 回退仅对 `GET`、路径末段无扩展名且 `Accept` 含 `text/html` 的请求生效；未知 API 路由返回真实 404。

Phase 0 由 Web/NSH 验证任务（#7）补齐。
