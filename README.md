# GoMate v2

GoMate 重构版：一个新仓库、一整套新的 Cloudflare 资源（API Worker 与 Web Worker）的 NSH + Cloudflare 全栈应用。旧的 GoMate 仓库与旧 Worker 保持不动，待新版验收后再下线。

> 状态：Phase 0（仓库骨架与工作区初始化）。设计基线：GoMate 客户端设计稿（`DESIGN.md`、`architecture/`、`database/`、`engineering/`、`product-ui/`）。

## 工作区

```text
gomate-v2/
├── apps/
│   ├── api/          # Hono Worker、Wrangler、D1 迁移、领域模块与后端测试
│   ├── web/          # NSH Web 构建入口、浏览器 adapter、静态资源与同源代理
│   ├── desktop/      # NSH 桌面宿主、平台 adapter 与 macOS / Windows 打包
│   └── mobile/       # NSH 手机宿主、平台 adapter 与 iOS / Android 工程
├── packages/
│   ├── app/          # 共享 TSX、导航、用户流程；不依赖 apps/*
│   └── api-client/   # OpenAPI 快照、生成类型与薄 HTTP 客户端
├── tests/e2e/        # 跨部署、多端与旧客户端回归
└── .github/workflows/
```

- 根 pnpm 工作区统一 TypeScript 依赖、lockfile 和检查；NSH / 系统工具链按平台固定版本。
- `packages/app` 可用 `packages/api-client`；三个客户端入口向下依赖二者，经 HTTP 使用后端。
- 客户端不得导入 `apps/api` 源码、D1 类型或绑定；后端不导入客户端包。
- 不另建共享数据层、设计系统或第三个 Worker。

## 环境要求

- Node.js 22+
- pnpm 11（`packageManager` 已固定在根 `package.json`）
- Rust（stable）与 Cargo：仅在本机编译原生宿主（`apps/desktop`、`apps/mobile`、`ext/gomate-native`）时需要；Cargo 统一使用 [huacnlee/cargo](https://github.com/huacnlee/cargo)，安装与用法见 [AGENTS.md](AGENTS.md#原生构建与-rust-工具链)

## 常用命令

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

根命令由 [Turborepo](https://turborepo.com) 按 `turbo.json` 的任务图调度并缓存结果；未定义对应脚本的包会被跳过，桌面与原生宿主（`apps/desktop`、`apps/mobile`）不在根命令内（见 AGENTS.md）。本地缓存默认在 `.turbo/cache`，跨 worktree 共享可设置 `TURBO_CACHE_DIR`。

## 协作与分支规范

所有改动统一通过 Stamp 推送分支、创建 PR、审查/批准与合并；分支命名 `agent/<name>/<short-kebab-slug>`。详见 [AGENTS.md](AGENTS.md)。

## 客户端域名

- 桌面与手机默认通过 `https://api.gomate.live` 登录、注册和访问业务接口，通过 `https://gomate.live` 刷新或撤销令牌，并生成活动和地点分享链接。两个宿主的 `network.hosts` 仅允许 `gomate.live`、`api.gomate.live`、`cos.gomate.live` 和 `images.unsplash.com`。
- 原生端按 Web 与 API 地址组合隔离钥匙串中的刷新令牌。升级前使用预览版的用户需要重新登录，客户端不会读取旧的 `refresh_token` 条目。
- Web 请求始终走当前站点同源的 `/v1` 代理，分享链接使用当前站点域名。图片来源限制见 [Web 说明](apps/web/README.md)。

## 云端资源

| 资源 | 名称 |
|---|---|
| Worker | `gomate-v2-api`、`gomate-v2-web` |
| D1 | `gomate-v2-db`（生产）、`gomate-v2-db-preview-apac`（预览，APAC；旧 `gomate-v2-db-preview` 只读保留） |
| R2 | `gomate-v2-media` |
| KV | `gomate-v2-config` |

预览与生产使用各自独立的绑定与密钥。预览环境的 Web 和 API 地址分别为 `https://web-preview.gomate.live` 和 `https://api-preview.gomate.live`。旧的 `workers.dev` 入口保留作部署回退，但切换自定义域后其写操作和登录会因 Origin 不匹配失效。同仓 PR 通过检查与环境审批后更新共享预览。合入 `main` 后全量验证，按变更自动发布 API、Web 并分别记录版本。详见[发布和回滚](docs/release.md)。

公开只读列表（`/v1/cities`、`/v1/tags`、`/v1/locations` 列表、`/v1/activities` 列表）由 API 专用缓存入口 `PublicCache` 承载：`default` / `WebEntry` 网关把 4 条公开只读 `GET` 经 `ctx.exports.PublicCache.fetch` 转交，命中 Cloudflare Workers Cache；这些响应下发边缘专用 `Cloudflare-CDN-Cache-Control: public, max-age=…, stale-while-revalidate=…` 与 `Cache-Tag`，浏览器收到的仍是 `Cache-Control: no-store`；其余 `/v1` 响应（详情、登录态、`/v1/auth/*`、消息会话、错误）一律 `no-store`。API Worker 已开启 observability；Web 静态资源由边缘直出，Worker 只先处理 `/v1/*` 与 `/.well-known/*`（未命中资源的路径仍由 Worker 做严格 SPA 回退/404）。TTL 与细节见 [apps/api/README.md](apps/api/README.md) 与 [apps/web/README.md](apps/web/README.md)。
