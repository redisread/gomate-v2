# @gomate/web

NSH Web 发布入口与 Cloudflare Worker（`gomate-v2-web`）：

- `App.tsx` 是 NSH Web 入口，只调用 `mount(GoMateApp)`；共享界面在 `packages/app`，HTTP 传输在 `packages/api-client`。
- `worker/index.ts` 以 Workers Static Assets 提供 `apps/web/dist/` 静态资源（`not_found_handling: "none"` + `run_worker_first: ["/v1/*", "/.well-known/*"]`：静态资源由边缘直接返回、不再进入 Worker；Worker 只先处理 `/v1/*` 与 `/.well-known/*`，以及未命中静态资源的路径，由 Worker 自己完成严格 SPA 回退/404 分流），并经 `API` Service Binding（命名入口 `WebEntry`）原样代理同源 `/v1`、`/v1/*` 与两条 OAuth 发现路径：`redirect: "manual"`，保留 Cookie / `Origin` / `Authorization` / `X-Request-Id` 与多个 `Set-Cookie`，不运行领域逻辑。
- **严格 SPA 回退**：Worker 先 `ASSETS.fetch(request)`，命中直接返回；未命中时仅 `GET`/`HEAD` + 路径末段无 `.` + `Accept` 含 `text/html` 的请求返回 `/index.html`（`Cache-Control: no-cache`）；其余一律返回真实 404 Problem Details（`not_found`）——未知 `.js`、`Accept: */*`、非 GET 都不回退。
- `/.well-known/*` 进入 Worker 后分流：授权发现路径转发 API；域关联文件 `apple-app-site-association`、`assetlinks.json` 由 Worker 通过 `ASSETS` 绑定按精确 URL 直接返回（AASA 补 `application/json`，其余 404 Problem Details），不转发 API、不被 SPA 回退吞掉。两个文件目前在 `static/.well-known/` 是占位内容，待 Apple Team ID / Android 签名指纹确定后填入。
- `static/_headers` 设置 `nosniff`、`Referrer-Policy` 与 CSP。生产与预览站点都通过同源 `/v1` 代理请求 API（`connect-src 'self'`），分享链接沿用页面域名。`img-src` 允许 `'self'`、`blob:`、`data:`、`https://api.gomate.live`、`https://cos.gomate.live` 和 `https://images.unsplash.com`。默认头像走同源 `/v1/avatars/`，预览 API 和 `workers.dev` 均未列为跨域图片来源。
- `/index.html`、`/`、`manifest.webmanifest`、`/.well-known/*` 为 `no-cache`；仅对带内容哈希的 NSH 文件设 `immutable`。Cloudflare `_headers` 每条规则只允许一个 `*`，因此用前缀单通配规则而非 `/browser.*/*`。
- **PWA / iOS 主屏**：`nsh.json` 的 `"icon": "icon.png"`（1024×1024 暖黄圆 + 墨色 M，源文件 `icon.svg`）让 NSH 生成 `icons/32|180|192|512.<digest>.png` 并写入 `index.html`（favicon、apple-touch-icon）与 `manifest.webmanifest`；`"appearance": "light"` 固定浅色。`scripts/build.mjs` 在打包后对产物做确定性后处理：`<html lang="zh-CN">`、单个暖色 `theme-color`（`#FBF4E5`）、`color-scheme=light`、iOS `apple-mobile-web-app-*` / `mobile-web-app-capable` meta，以及把 manifest 的 `background_color`/`theme_color` 设为 `#FBF4E5`；随后校验 head 链接、manifest 字段与每个图标的实际 PNG 尺寸，失败即中断构建。
- **OAuth 同意页回跳**：`host.js`（`nsh.json` 的 `"web.host"`）提供页面宿主函数 `navigate.top`；同意页在 `openUrl`（新标签）被拦截时（iOS `ASWebAuthenticationSession` 弹层或首次 Safari 授权），改为 `location.href` 顶层导航到校验过的 GoMate 回调地址，由系统把 custom scheme 交回 App。`nsh.json` 因此显式声明 `capabilities`（`network: *`、`openUrl`、`clipboard`、`host: ["navigate.top"]`）以保留原有能力（NSH 在声明 `capabilities` 后只授予列出的项）。

## 命令

本地需要 NSH v0.11.0（安装后 `nsh component add web`）：

```bash
cd apps/web
nsh check                 # 类型检查（apps/web + packages/app + packages/api-client）
pnpm test                 # nsh test + worker 路由 / 构建后处理测试（Node test runner）
pnpm run build            # nsh package --target web → 后处理与校验 → apps/web/dist/（含 static/_headers 与 static/.well-known）
# 本地多 Worker：本 Worker --env preview 绑定 gomate-v2-api-preview#WebEntry
pnpm exec wrangler dev --env preview -c wrangler.jsonc -c <api-wrangler-config> --port 8799 --ip 127.0.0.1
pnpm run deploy:preview   # wrangler deploy --env preview → gomate-v2-web-preview（需 gomate-v2-api-preview 已部署）
```

`wrangler.jsonc` 的顶层绑定 `gomate-v2-api`（`entrypoint: "WebEntry"`）；`env.preview` 绑定 `gomate-v2-api-preview`（`entrypoint: "WebEntry"`），Worker 名为 `gomate-v2-web-preview`，与 API preview 的 `APP_URL` 一致。顶层与 `env.preview` 都设置 `workers_dev: true`（保留旧 workers.dev 回退入口）与 `observability.enabled: true`。自定义域：preview 为 `web-preview.gomate.live`（`env.preview.routes`，部署时自动挂为 Workers Custom Domain）；正式域 `gomate.live`（`https://gomate.live`，apex）只写在顶层 `routes` 里，由 `deploy-prod` 部署生产。旧 `gomate-v2-web-preview.wujiahong2013.workers.dev` 入口仍可访问，但切换 `APP_URL` 后在旧域的写操作/登录会被 Origin 校验拒绝，请使用 `https://web-preview.gomate.live`。静态资源命中时不调用 Worker，响应不带 API Worker 的 `x-request-id`；`/v1/*` 与 `/.well-known/*` 以及未命中的路径由 Worker 处理，响应带 `x-request-id`。

## 部署（CI 自动化）

- **Preview 自动部署**：合并到 `main` 的 push 触发 `.github/workflows/ci.yml` 的 `deploy-preview` job（`needs: [changes, workspace]`，不等待 `native`；PR 触发不运行该 job，也不注入 Cloudflare 凭据）。顺序为构建 Web（`pnpm --filter @gomate/web run build`）→ 部署 preview API → 部署 preview Web（均 `--env preview --config wrangler.jsonc`）。部署后自检 `https://api-preview.gomate.live/healthz`（200 且 JSON `ok=true`、`environment=preview`）、`https://web-preview.gomate.live/`（200 且为 GoMate HTML）及两个旧 `workers.dev` 回退入口（均 200），最多重试 90 秒，任一失败则 job 失败；run 的 Step Summary 记录 commit、run 链接与 wrangler Version ID。`main` 上的 run 不会被后续 push 取消，按顺序串行执行。
- **Preview 手动回退**：CI 不可用时仍可按相同顺序手动执行（先 API 后 Web）：
  ```bash
  pnpm --filter @gomate/api exec wrangler deploy --env preview --config wrangler.jsonc
  pnpm --filter @gomate/web exec wrangler deploy --env preview --config wrangler.jsonc
  ```
  Web 也可在 `apps/web` 下执行 `pnpm run deploy:preview`（等价于 `wrangler deploy --env preview`）。
- **Production 手动审批**：`.github/workflows/deploy-prod.yml` 仅由 `workflow_dispatch` 手动触发，绑定 GitHub Environment `production`（需在仓库 Settings → Environments 为 `production` 配置 required reviewers 才会等待审批）；按 API → Web 部署 default 配置（不带 `--env`，目标正式域 `https://gomate.live`（Web）/ `https://api.gomate.live`（API））。合并 `main` 不会触发生产部署。
- **所需 GitHub Secrets**：`CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID`，只在部署步骤注入。当前 token（`gomate-v2-ci-preview`，无过期时间）权限范围：Account · Workers Scripts · Edit；Zone `gomate.live` · Workers Routes · Edit、DNS · Edit（Custom Domain 绑定）。

## Phase 0 (#7) 实测结论（2026-12-19，wrangler 4.176.0 本地 + 预览 API Worker）

- `.wasm`：`content-type: application/wasm`；带 `Accept-Encoding: br/gzip` 时 Workers Static Assets 自动返回预压缩的 `.br`/`.gz` 并带 `content-encoding`（identity 返回 4.2 MB，br 1.3 MB，gzip 1.4 MB）。
- Cloudflare 的 `single-page-application` 回退默认行为过宽（任意 GET/HEAD 都回 `index.html`），因此改为 `not_found_handling: "none"`，由 Worker 严格判定回退条件；`_headers` 在 `ASSETS` 绑定路径下仍然生效（CSP、nosniff、缓存头均实测存在）。Phase 0 当时用 `run_worker_first: true` 让所有请求先进 Worker；后续已改为路径数组 `["/v1/*", "/.well-known/*"]`，静态资源直接由边缘返回，未命中资源的路径仍会调用 Worker 完成上述回退/404。
- 本地实测（stub `WebEntry`）：`/activities/missing.js`（`Accept: */*`）→ 404；`/activities/missing`（`Accept: */*`）→ 404；`/activities/missing`（`Accept: text/html`）→ 200 `index.html` + `Cache-Control: no-cache`；`POST /unknown` → 404 Problem Details；`/v1/unknown` → API 的 Problem 404；直链 `/activities/act-1` 与 Chrome headless 渲染正常、无 CSP 报错。
- 真实 Chrome headless（CDP）打开 `/activities/act-1` 与 `/login?next=…`：NSH Web 运行时（含 wasm）加载成功，控制台无 CSP/异常报错。
- Service Binding 透传：`/v1/*` 请求头原样到达 API；多个 `Set-Cookie`、`Location: gomate-auth://…` 302 不被跟随或改写；`/.well-known/oauth-authorization-server` 与 `/.well-known/oauth-authorization-server/v1/auth` 转发 API，AASA/assetlinks 走静态资源。
