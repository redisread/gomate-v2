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

`env.preview` 的 `APP_URL` 指向 `https://web-preview.gomate.live`（Web 预览自定义域）；preview API 自身的自定义域为 `api-preview.gomate.live`（`env.preview.routes`，原生/桌面端直连），旧 `workers.dev` 域保留回退但写操作/登录会因 Origin 校验失效。正式域 `app.gomate.live` / `api.gomate.live` 只写在 default 配置里，prod 未部署。Web Worker 通过 Service Binding `entrypoint: "WebEntry"` 接入，并需 `redirect: "manual"` 原样转发 `Set-Cookie`。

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

## 认证节流（跨 isolate）

- `migrations/0003_request_throttle.sql`：D1 计数表 `request_throttle`（`bucket` 为 `action/scope/identifier` 的 SHA-256，不存原始 IP/邮箱/用户 id）。
- `src/throttle.ts`：`consumeThrottle()` 在单个 D1 batch 里原子计数并返回 `Retry-After`；策略集中在 `THROTTLE_POLICIES`：登录 5/分、注册 3/分、发送验证邮件 5/分、请求重置密码 3/分（IP + 邮箱双维度），以及 Phase 1 `ask-host` 按发送者 5/10 分钟。
- Web 入口 `/v1/auth/*` 在 `auth.handler` 之前执行节流；Better Auth 内存限流对这些路由关闭，其余路由保留全局内存兜底。部署新代码前需先对目标 D1 应用 0003 迁移。
