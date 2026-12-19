# AGENTS.md

Agent 在本仓库工作的约定。改动前先读 [README.md](README.md) 与相关设计文档。

## 分支与 PR（2026-12-19 起）

- 所有改动统一通过 **Stamp** 完成：推送分支、创建 PR、审查/批准与合并都走 Stamp（`stamp` CLI，经 Raft 登录）。不要直接 `git push` 到 GitHub，不要自行合并。
- 分支命名：`agent/<name>/<short-kebab-slug>`
  - `<name>`：提交者（agent）的 handle，小写，例如 `jef`。
  - `<short-kebab-slug>`：英文 kebab-case 短描述，说清改动内容。
  - 示例：`agent/jef/repo-skeleton`、`agent/jef/api-contract-spike`。
- 从最新 `main` 创建 worktree 或分支开发；每个 PR 固定 commit SHA 交付。PR 标题建议使用 Conventional Commits（`feat(api): ...`、`docs: ...`、`chore: ...`）。
- 独立审查与当次明确授权后才能合并；生产迁移、写入、部署、发布需单独授权。

## 工作区约定

- 包归属：`apps/api`（Hono Worker）、`apps/web` / `apps/desktop` / `apps/mobile`（宿主与平台 adapter）、`packages/app`（共享 NSH TSX 界面与流程）、`packages/api-client`（OpenAPI 快照、生成类型与薄 HTTP 客户端）、`tests/e2e`。
- 依赖方向：三个客户端入口 → `packages/app`、`packages/api-client`；`packages/app` → `packages/api-client`。客户端不得导入 `apps/api` 源码、D1 类型或绑定；后端不导入客户端包。
- 界面按「是否平台相关」分目录，不按端分目录；不要为某一端复制 UI。
- 契约先行：接口变更同步更新 `packages/api-client/contract/openapi.json`、客户端与共享夹具；由后端 schema 导出，不手改生成类型、不依赖后端源码。
- 业务事实以后端为准：权限、名额、状态只在后端裁决；客户端不缓存权限/名额，不信任 `viewer` 结果。
- 不提交密钥、`.dev.vars`、令牌或真实用户数据；日志与错误不记录令牌、邮箱或消息正文。
- 本地命令使用预览/本地绑定；`apps/api` 默认 `wrangler.jsonc` 指向生产，本地验证必须显式使用本地或 preview 配置与 `--local`；不要对生产 D1/R2/KV/Worker 执行未经授权的写入或部署。

## 代码风格

- TypeScript strict；遵循根 `tsconfig.base.json`。
- 保持简单、可读、可维护；修改后运行相关检查（`pnpm typecheck`、`pnpm lint`、`pnpm test`）与契约导出比对。
- 术语：UI 文案以设计稿 product-ui 为准（「活动」不写「场次」，空位写「还空着 N 个位」不用「余位」），DTO 与错误码使用稳定英文 code。
