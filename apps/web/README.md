# @gomate/web

NSH Web 发布入口与 Cloudflare Worker（`gomate-v2-web`）：

- `App.tsx` 是 NSH Web 入口，只调用 `mount(GoMateApp)`；共享界面在 `packages/app`，HTTP 传输在 `packages/api-client`。
- `worker/index.ts` 以 Workers Static Assets 提供 `apps/web/dist/` 静态资源，并经 `API` Service Binding（`gomate-v2-api`）原样代理同源 `/v1/*`（含精确路径 `/v1`）与两条 OAuth 发现路径：`redirect: "manual"`，保留 Cookie / `Origin` / `Authorization` / `X-Request-Id` 与多个 `Set-Cookie`，不运行领域逻辑。
- `/.well-known/*` 进入 Worker 后分流：授权发现路径转发 API；域关联文件 `apple-app-site-association`、`assetlinks.json` 由 Worker 通过 `ASSETS` 绑定按精确 URL 直接返回（AASA 补 `application/json`，其余 404 Problem Details），不转发 API、不被 SPA 回退吞掉。两个文件目前在 `static/.well-known/` 是占位内容，待 Apple Team ID / Android 签名指纹确定后填入。
- SPA 回退：`not_found_handling: "single-page-application"`。`run_worker_first: ["/v1/*", "/v1", "/.well-known/*"]` 保证 `/v1` 的未知路由得到 API 的真实 404，而不是 index.html。

## 命令

本地需要 NSH v0.10.1（安装后 `nsh component add web`）：

```bash
cd apps/web
nsh check                 # 类型检查（apps/web + packages/app + packages/api-client）
nsh test                  # 薄切片与路由/文案测试（headless）
pnpm run build            # nsh package --target web → 整理到 apps/web/dist/（含 static/_headers 与 static/.well-known）
pnpm exec wrangler dev -c wrangler.jsonc -c <api-wrangler-config> --port 8799 --ip 127.0.0.1
pnpm exec wrangler deploy # 部署预览 Worker gomate-v2-web（需 gomate-v2-api 已部署）
```

## Phase 0 (#7) 实测结论（2026-12-19，wrangler 4.176.0 本地 + 临时 stub API）

- `.wasm`：`content-type: application/wasm`；带 `Accept-Encoding: br/gzip` 时 Workers Static Assets 自动返回预压缩的 `.br`/`.gz` 并带 `content-encoding`（identity 返回 4.2 MB，br 1.3 MB，gzip 1.4 MB）。
- `_headers`：Cloudflare 每条规则只允许一个 `*`，所以只对带内容哈希的文件（`/app.*.js`、`/nsh.*.js`、`/nsh.*.wasm`、`/browser*`、`/facades/*` 等）标 `immutable`；`index.html`、`/`、`manifest.webmanifest` 为 `no-cache`。
- SPA 回退实测比设计稿更宽：Cloudflare 的 `single-page-application` 对未命中静态资源的任意 `GET/HEAD` 返回 `index.html` 200（不检查 Accept 或扩展名；未知 `.js` 路径也会回退，但不会命中 immutable 规则，缓存为 `public, max-age=0, must-revalidate`）。直链 `/activities/<id>` 与刷新正常；`/v1/*`、`/v1`、`/.well-known/*` 不受回退影响。如需严格“仅无扩展名 + `Accept: text/html` 才回退”，要在 Worker 内自行回退（`run_worker_first` 需覆盖所有导航请求）。
- `/v1/__echo` 实测请求头原样到达 API；`POST /v1/auth/sign-in/email` 的多个 `Set-Cookie` 全部保留；`GET /v1/auth/oauth2/authorize` 的 302 `Location: gomate-auth://...` 不被跟随/改写；`/v1/unknown` 与 `/v1` 返回 `application/problem+json` 真实 404。
- 真实浏览器（Chrome headless）打开 `/activities/act-1`，NSH Web 运行时加载成功并渲染活动页。
