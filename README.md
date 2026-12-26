<p align="center">
  <a href="https://gomate.live">
    <img src="apps/web/icon.png" width="80" height="80" alt="GoMate 图标">
  </a>
</p>

<h1 align="center">GoMate</h1>

<p align="center">
  <strong>发现同城好去处，和合拍的搭子一起出发。</strong><br>
  探索城市与周边，约上同行的人开启下一程。
</p>

<p align="center">
  <a href="https://github.com/redisread/gomate-v2/actions/workflows/ci.yml"><img src="https://github.com/redisread/gomate-v2/actions/workflows/ci.yml/badge.svg?event=pull_request" alt="CI"></a>
  <a href="https://github.com/redisread/gomate-v2/actions/workflows/release.yml"><img src="https://github.com/redisread/gomate-v2/actions/workflows/release.yml/badge.svg?branch=main" alt="Release"></a>
  <a href="https://gomate.live"><img src="https://img.shields.io/badge/Live-gomate.live-D97706?style=flat" alt="Live"></a>
  <a href="https://github.com/redisread/gomate-v2"><img src="https://img.shields.io/github/stars/redisread/gomate-v2?style=flat&amp;color=211B13" alt="GitHub Stars"></a>
</p>

<p align="center">
  <strong><a href="https://gomate.live">在线体验</a></strong>&nbsp;·&nbsp;
  <a href="#技术栈与架构概览">技术架构</a>&nbsp;·&nbsp;
  <a href="#环境要求与快速开始">快速开始</a>&nbsp;·&nbsp;
  <a href="#环境发布与文档导航">文档导航</a>&nbsp;·&nbsp;
  <a href="https://github.com/redisread/gomate-v2/issues">问题反馈</a>
</p>

GoMate 是一款同城地点发现与活动约伴应用，帮助用户发现地点、创建活动并与同城的人一起出行。项目使用 NSH 以一套 TSX 共享代码覆盖 Web 与移动端，后端运行在 Cloudflare Workers，使用 D1、R2 与 Cron。

当前主线维护范围包括 Web、Mobile（iOS / Android）与 API。`apps/desktop/` 源码仍保留在仓库中，桌面端 CI 与发布当前暂停。

| 环境 | 地址 |
| --- | --- |
| Web 正式环境 | <https://gomate.live> |
| API 正式环境 | <https://api.gomate.live> |
| Web 预览环境 | <https://web-preview.gomate.live> |
| API 预览环境 | <https://api-preview.gomate.live> |

## 技术栈与架构概览

| 层级 | 目录 | 职责 |
| --- | --- | --- |
| 共享界面 | `packages/app` | NSH v0.11 + TSX 共享界面、导航与用户流程 |
| API 契约与客户端 | `packages/api-client` | OpenAPI 3.1 契约、生成类型与薄 HTTP 客户端 |
| Web 宿主 | `apps/web` | Workers Static Assets、PWA 资源与同源 `/v1` Service Binding |
| 移动端宿主 | `apps/mobile`、`ext/gomate-native` | iOS / Android 宿主、平台能力与安全存储 |
| 后端服务 | `apps/api` | Hono、Better Auth、D1、R2、Cron 与可替换的 Resend 兼容发信适配器 |

```mermaid
flowchart LR
  subgraph Client["客户端（一套 TSX 共享界面）"]
    Web["Web 端\napps/web · IndexedDB"]
    Mobile["iOS / Android\napps/mobile · SQLite / Keychain"]
    App["共享应用层\npackages/app · api-client"]
    Web --> App
    Mobile --> App
  end

  subgraph CF["Cloudflare Workers"]
    WebW["Web Worker\n静态资源 · /v1 同源代理"]
    ApiW["API Worker\nHono 模块 · Better Auth\n公开缓存 · Cron"]
    WebW -->|"Service Binding · Cookie"| ApiW
  end

  subgraph Data["存储与外发"]
    D1[("Cloudflare D1\n主数据库")]
    R2[("Cloudflare R2\n头像媒体")]
    Mail["Resend\n邮件通知"]
  end

  App -->|"Web 同源"| WebW
  App -->|"移动端 Bearer"| ApiW
  ApiW --> D1
  ApiW --> R2
  ApiW --> Mail
```

API 的入口隔离、认证、缓存与 Cloudflare 资源配置见 [API 说明](apps/api/README.md)。Web 的 Service Binding、PWA、域名允许列表与静态资源行为见 [Web 说明](apps/web/README.md)。

## 仓库结构

```text
apps/
├── api/                 # Hono Worker、D1 迁移、领域模块与后端测试
├── web/                 # NSH Web 宿主、静态资源与同源 API 代理
├── mobile/              # NSH 移动端宿主与 iOS / Android 适配
└── desktop/             # 桌面端源码，CI 与发布当前暂停
packages/
├── app/                 # 共享 TSX 界面与用户流程
└── api-client/          # OpenAPI 契约、生成类型与 HTTP 客户端
ext/gomate-native/       # GoMate 原生模块

docs/                    # 设计、契约与发布文档
scripts/                 # 仓库级辅助脚本
.github/                 # Composite Actions 与 GitHub Actions 工作流
```

项目遵循以下架构边界。

- 依赖沿客户端入口 → 共享包 → API 契约的方向流动。
- 客户端不得导入 `apps/api` 源码、D1 类型或 Cloudflare bindings，后端也不导入客户端包。
- UI 按是否平台相关分目录，平台适配集中在宿主与原生模块，避免按端复制共享界面。

## 环境要求与快速开始

开发环境需要以下工具。

- Node.js 22 或更高版本
- pnpm 11，版本由根目录 `package.json` 的 `packageManager` 固定
- NSH v0.11.0，安装后执行 `nsh component add web`
- 仅在编译原生宿主或 `ext/gomate-native` 时需要 Rust stable 与 [huacnlee/cargo](https://github.com/huacnlee/cargo)，安装和使用方式见 [AGENTS.md](AGENTS.md)

在仓库根目录执行：

```bash
pnpm install
pnpm --filter @gomate/api exec wrangler d1 migrations apply DB --local --config wrangler.jsonc
pnpm --filter @gomate/web build
```

完成本地 D1 初始化和 Web 构建后，在两个终端分别启动 API 与 Web 宿主：

```bash
pnpm --filter @gomate/api dev
pnpm --filter @gomate/web dev
```

完成安装后，可以运行基础检查：

```bash
pnpm typecheck
pnpm lint
pnpm test
```

API 的本地绑定、预览部署与安全注意事项见 [apps/api/README.md](apps/api/README.md)。移动端宿主与原生能力配置见 [apps/mobile/README.md](apps/mobile/README.md)。

## 常用命令

根命令由 [Turborepo](https://turborepo.com) 按 `turbo.json` 的任务图调度并缓存结果。根命令排除 `apps/desktop` 与 `apps/mobile`，移动端检查单独执行。跨 worktree 共享 Turbo 缓存时可以设置 `TURBO_CACHE_DIR`。

```bash
pnpm typecheck       # 类型检查
pnpm lint            # 代码检查
pnpm test            # API、Web 与共享包测试
pnpm build           # API 与 Web 构建
pnpm fmt             # 格式化
pnpm fmt:check       # 检查格式
pnpm knip            # 检查未使用代码与依赖
pnpm openapi:check   # 检查 OpenAPI 契约是否漂移
```

移动端常用检查命令如下：

```bash
pnpm --filter @gomate/mobile run check
pnpm --filter @gomate/mobile test
```

Web 与 Mobile 的截图测试已分流为显式命令，可分别在对应目录运行 `pnpm run test:screenshots`。完整的原生构建、测试与协作规范见 [AGENTS.md](AGENTS.md)。

## 环境、发布与文档导航

| 场景 | 触发方式 | 结果 |
| --- | --- | --- |
| 预览环境 | 同仓 PR 通过检查并获 `preview` 环境审批 | 更新共享的预览 API 与 Web，先 API 后 Web |
| 生产环境 | 合入 `main` 后由发布流水线按变更范围选择组件 | 创建受影响的 `api-v*` 与 `web-v*` 版本并部署生产 Worker |
| 移动端打包 | 在 `main` 历史上手动创建 `app-vX.Y.Z[-rc.N]` tag | 生成 Android APK、未签名 iOS `.app` 归档与 `SHA256SUMS` |

版本选择、环境审批、发布产物、回滚与兼容性要求统一见[发布和回滚](docs/release.md)。

| 文档 | 内容 |
| --- | --- |
| [apps/api/README.md](apps/api/README.md) | API 架构、本地验证、预览与后端运维说明 |
| [apps/web/README.md](apps/web/README.md) | Web 宿主、PWA、静态资源与同源代理说明 |
| [apps/mobile/README.md](apps/mobile/README.md) | iOS / Android 宿主与平台安全能力说明 |
| [docs/release.md](docs/release.md) | API、Web 与 Mobile 的发布和回滚流程 |
| [docs/api-contract-phase1.md](docs/api-contract-phase1.md) | API 契约与客户端边界说明 |
| [docs/DESIGN.md](docs/DESIGN.md) | 产品体验、导航、主题与游客首页设计总览 |
| [docs/architecture/overview.md](docs/architecture/overview.md) | 领域模块与跨模块架构边界 |
| [docs/engineering/overview.md](docs/engineering/overview.md) | 工作区结构、运行职责与工程门禁 |
| [docs/](docs/) | 设计、契约与发布文档 |
| [AGENTS.md](AGENTS.md) | 开发、测试、原生构建及 Stamp 分支与 PR 协作规范 |

所有分支推送、PR 创建、审查、批准与合并均通过 Stamp 完成，具体规则见 [AGENTS.md](AGENTS.md)。
