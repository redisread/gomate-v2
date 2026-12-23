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

合并到 `main` 的 push 会自动发布 preview：`.github/workflows/ci.yml` 的 `deploy-preview` job 在 `changes`、`workspace` 成功后运行（不等待 `native`；PR 触发不会运行，也不注入 Cloudflare 凭据），顺序为构建 Web → 部署 preview API → 部署 preview Web（均 `--env preview --config wrangler.jsonc`），随后自检 `https://api-preview.gomate.live/healthz`（200 且 JSON `ok=true`、`environment=preview`）、`https://web-preview.gomate.live/`（200 且为 GoMate HTML）及旧 `workers.dev` 回退入口（均 200），最多重试 90 秒，失败则 job 失败；Step Summary 记录 commit、run 链接与 wrangler Version ID。自动部署不执行 D1 迁移，新增迁移须在合并前手动应用到 preview D1。

CI 不可用时的手动命令（回退，以及迁移/secret 维护）：

```bash
pnpm --filter @gomate/api exec wrangler d1 migrations apply gomate-v2-db-preview --remote --env preview --config wrangler.jsonc
pnpm --filter @gomate/api exec wrangler deploy --env preview --config wrangler.jsonc
pnpm --filter @gomate/api exec wrangler secret put BETTER_AUTH_SECRET --env preview --config wrangler.jsonc
```

Production 只能由 `.github/workflows/deploy-prod.yml` 的 `workflow_dispatch` 手动触发，绑定 GitHub Environment `production`（需配置 required reviewers 等待审批）；按 API → Web 部署 default 配置（不带 `--env`，指向生产 D1/R2/KV 与 `https://api.gomate.live` / `https://gomate.live`）。合并 `main` 不会触发生产部署；生产 D1 迁移不在 workflow 中执行，须单独授权后手动应用。

部署使用的 GitHub Secrets：`CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID`，仅在部署步骤注入。当前 token（`gomate-v2-ci-preview`，无过期时间）权限范围：Account · Workers Scripts · Edit；Zone `gomate.live` · Workers Routes · Edit、DNS · Edit（Custom Domain 绑定）。

`env.preview` 的 `APP_URL` 指向 `https://web-preview.gomate.live`（Web 预览自定义域）；preview API 自身的自定义域为 `api-preview.gomate.live`（`env.preview.routes`，原生/桌面端直连），旧 `workers.dev` 域保留回退但写操作/登录会因 Origin 校验失效。正式域 `https://gomate.live`（Web，`APP_URL`）/ `https://api.gomate.live`（API）只写在 default 配置里，由 `deploy-prod` 部署生产。Web Worker 通过 Service Binding `entrypoint: "WebEntry"` 接入，并需 `redirect: "manual"` 原样转发 `Set-Cookie`。

preview D1 主库自 2026-12-22 起迁到 APAC 的 `gomate-v2-db-preview-apac`（`env.preview.d1_databases[0]`，database_id `0b4108b5-8dd8-4eae-8404-8a3710c45c77`）；旧 `gomate-v2-db-preview`（`da30241e-ef81-463d-9264-46847c04dc8a`）保留只读作回滚，不再由 `env.preview` 绑定。

## 响应缓存与可观测性

- `wrangler.jsonc` 顶层与 `env.preview` 均显式开启 `observability`（`enabled: true`）。Workers Cache 只开在专用入口 `PublicCache`（`exports.PublicCache.cache.enabled: true`）；混合入口 `default` 与 `WebEntry` 的 `cache.enabled: false` 作为纯网关，不承担缓存查找。
- `default` 与 `WebEntry` 只把 4 条公开只读 `GET`（下列路径，任意入口）经 loopback `ctx.exports.PublicCache.fetch(request, { cf: { cacheKey } })` 转交给 `PublicCache`；其余请求直接走原有 Hono app。
- 仅以下 `GET` 且返回 `200`、无 `Set-Cookie` 的响应下发边缘专用缓存头 `Cloudflare-CDN-Cache-Control`（只作用于 Cloudflare 边缘、不回传客户端）与服务端 `Cache-Tag`，同时给浏览器 `Cache-Control: no-store`（写完读取不到旧列表）：

| 路径 | `Cloudflare-CDN-Cache-Control` | `Cache-Tag` |
|---|---|---|
| `/v1/cities` | `public, max-age=300, stale-while-revalidate=300` | `cities` |
| `/v1/tags` | `public, max-age=300, stale-while-revalidate=300` | `tags` |
| `/v1/locations`（列表） | `public, max-age=60, stale-while-revalidate=60` | `locations` |
| `/v1/activities`（列表） | `public, max-age=30, stale-while-revalidate=30` | `activities` |

- 其余 `/v1` 响应（含 `/v1/locations/{id}`、`/v1/activities/{id}` 详情、`/v1/me*`、`/v1/auth/*`、消息会话与所有 4xx/5xx）保持 `Cache-Control: no-store`，不会进入 Workers Cache；带 `Set-Cookie` 的响应即使路径命中也会走 `no-store`。缓存键由 `PublicCache` 入口、Worker 版本、路径与查询串组成，并显式包含请求 origin（`cf.cacheKey = origin + pathname + search`）：公开列表会按请求 origin 展开媒体 URL（`avatar_url` 等），不同入口域名的响应并非逐字节相同，因此按 origin 分区缓存。需要按数据变更主动失效时可用 `Cache-Tag` 配合缓存清除，目前未启用 `cross_version_cache`，每次部署会清空旧缓存。

## 种子数据与管理员初始化

- `migrations/0002_seed_shenzhen.sql`：深圳种子（`中国 → 广东省 → 深圳市`，深圳市开放、时区 `Asia/Shanghai`、中心点 `22.5431, 114.0579`；4 个已发布地点：南头古城、深圳湾公园、大鹏所城、中心书城旧书摊（仅文字地址，无坐标）；3 个公共标签：看日落、适合初次参加、老城漫步，含 `location_tag`）。固定 ID + `INSERT OR IGNORE`，可重复执行。本地：`pnpm --filter @gomate/api exec wrangler d1 migrations apply DB --local --config wrangler.jsonc`；preview：把 `DB --local` 换成 `gomate-v2-db-preview --remote --env preview`。
- 管理员不写入迁移、不在仓库保存任何密码：先通过 Web 入口 `/v1/auth/sign-up/email` 注册账号，再晋升：

```bash
# 本地 D1
pnpm --filter @gomate/api run admin:bootstrap -- --email admin@example.com --local
# preview D1（仅 preview 绑定；生产需显式 --env production --yes-production）
pnpm --filter @gomate/api run admin:bootstrap -- --email admin@example.com --remote --env preview
```

脚本校验账号存在且 `status=active`，把 `users.role` 置为 `admin` 并回查确认；已是 admin 时幂等退出 0。若本机设置了 `CLOUDFLARE_API_TOKEN` 但权限不足，执行时加 `env -u CLOUDFLARE_API_TOKEN` 改用本机 wrangler OAuth 登录。

- 原生 OAuth 客户端 `gomate-native`（桌面/移动共用，`name`=「GoMate 客户端」、`application_type=native`、`token_endpoint_auth_method=none`、`redirect_uris=["gomate-auth://auth/callback"]`、scope `profile email offline_access`、`require_pkce=1`）由 `src/scripts/seed-oauth-client.ts` 幂等种入（`INSERT OR IGNORE`，写入后回读校验；已有不一致行时报错不覆盖）：

```bash
# 本地 D1（脚本自带测试：apps/api/tests/seed-oauth-client.test.ts）
pnpm --filter @gomate/api run oauth:seed-client -- --local
# preview D1（仅 preview 绑定；生产被脚本拒绝，需随生产上线另行确认）
pnpm --filter @gomate/api run oauth:seed-client -- --remote --env preview
```

### 旧 GoMate 深圳数据导入（仅 local / preview）

`src/scripts/import-shenzhen-legacy.ts` 把旧 GoMate 线上库 `region-cn-shenzhen` 的公开目录快照（`src/scripts/shenzhen-legacy-data.ts`，16 个旧地点、14 个深圳用到的标签、48 条旧地点标签链接、5 个旧 team）幂等导入到重构版结构。脚本拒绝 production，只允许本机或 preview D1；所有插入为 `INSERT OR IGNORE`，导入后逐字段回读校验，已有冲突行不会被覆盖。

```bash
# 本地 D1（测试：apps/api/tests/import-shenzhen-legacy.test.ts）
pnpm --filter @gomate/api run import:shenzhen-legacy -- --local
# preview D1（仅 preview 绑定）
pnpm --filter @gomate/api run import:shenzhen-legacy -- --remote --env preview
```

映射与取舍：

- `region`：校验种子中的深圳市（`a2636593-1472-4b0d-b439-5cdf4bc3c7c0`），不重复插入。
- `location`：保留旧 id；旧重复“梧桐山”`Ha2v4QFa518e_geUuz9eC` 合并进 `location-shenzhen-wutongshan`（保留更完整描述/地址/坐标、6 张图且 cover 首位、标签并集），最终 15 行；`subtitle` 以 `subtitle\n\n旧 description` 并入 description；旧 `slug` / `extra` 丢弃；旧 `cover_image_url` 调到 `images[0]`；`first_published_at = created_at`、`created_by = NULL`。
- 地点 `suitable_activity_types`：`hiking→hiking`、`explore→citywalk`、`leisure→citywalk`；旧数据带咖啡/餐饮标签的 `leisure` 地点（Kuddo Coffee）映射为 `food_and_drink`。
- `tag` / `location_tag`：保留旧 id，只导深圳用到的 14 个 tag；合并后 46 条链接。
- `activity`：由 5 个旧 team 映射，保留旧 UUID 与 `starts_at/ends_at/capacity/recruitment_status(open→1, closed→0)/formed_at→confirmed_at/cancelled_at/version→plan_revision`，`timezone=Asia/Shanghai`、`is_multi_stop=0`；类型 `hiking→hiking`、`travel→travel`、`explore→citywalk`、`leisure→other`；`meeting_point` 与 `requirements` 以“集合地点：/注意事项：”追加到 description；`activity_member` / `activity_tag` 无旧数据。
- 不导入任何旧用户、会话、消息、报名或个人数据。5 个旧 team 挂到合成占位账号 `legacy-import-gomate`（昵称“旧 GoMate 活动”、邮箱 `legacy-import@gomate.invalid`、`email_verified=0`、`status=active`），不创建 account/password/session，无法登录或收发消息。

### 清理既有地点描述里的路线信息

地点描述（`shenzhen-legacy-data.ts`）不再包含「另有路线…」段落及正文里的路线名称、里程、耗时。导入是 `INSERT OR IGNORE`，所以先前的 preview / production D1 仍有旧描述；`src/scripts/clean-place-route-descriptions.ts` 把 12 个受影响的地点改回当前源数据的描述（按已知地点 id `UPDATE`，描述已一致则跳过，可重复执行；不改 `updated_at`）。

```bash
# 本地 D1（测试：apps/api/tests/place-description-cleanup.test.ts）
pnpm --filter @gomate/api run clean:place-descriptions -- --local
# preview D1
pnpm --filter @gomate/api run clean:place-descriptions -- --remote --env preview
# production D1（需 Victor 明确确认后再执行）
pnpm --filter @gomate/api run clean:place-descriptions -- --remote --env production --yes-production
```

## 认证节流（跨 isolate）

- `migrations/0003_request_throttle.sql`：D1 计数表 `request_throttle`（`bucket` 为 `action/scope/identifier` 的 SHA-256，不存原始 IP/邮箱/用户 id）。
- `src/throttle.ts`：`consumeThrottle()` 在单个 D1 batch 里原子计数并返回 `Retry-After`；策略集中在 `THROTTLE_POLICIES`：登录 5/分、注册 3/分、发送验证邮件 5/分、请求重置密码 3/分（IP + 邮箱双维度），以及 Phase 1 `ask-host` 按发送者 5/10 分钟。
- Web 入口 `/v1/auth/*` 在 `auth.handler` 之前执行节流；Better Auth 内存限流对这些路由关闭，其余路由保留全局内存兜底。部署新代码前需先对目标 D1 应用 0003 迁移。

## 会话增量同步

- `migrations/0004_conversation_updated_at.sql`：为 `conversation` 增加 `updated_at` 并回填 `MAX(created_at, 最新消息 created_at)`，建立 `(updated_at, id)` 索引；`message` 插入通过触发器推进 `updated_at`，活动成员变动与创建会话时显式推进。隐藏消息不改变 `updated_at`（保留插入时间）。
- `GET /v1/conversations` 支持 `updated_since`（ISO 8601，返回 `updated_at >= updated_since` 的会话）与响应 `synced_at`（同一分页序列各页一致）；会话 DTO 返回 `updated_at`。部署新代码前需先对目标 D1 应用 0004 迁移（不触碰生产）。
