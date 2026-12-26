# @gomate/api-client

OpenAPI 快照、生成类型与薄 HTTP 客户端（规划见仓库 README 与 `AGENTS.md`）。

Phase 0 薄切片先提供 `src/index.ts` 的最小传输层：`apiRequest(path, { origin, method, body, signal })` 用同源 `fetch`（`credentials: "same-origin"`）调用 `/v1/*`，把非 2xx 的 `application/problem+json` 归一为 `ApiError { status, code, problem }`。`origin` 由宿主给出：Web 为页面 origin，测试/原生经 `host.params.api_base`。

## 生成类型（契约驱动）

- `contract/openapi.json` 是已提交的 OpenAPI 3.1 快照（由 `apps/api` 的 `openapi:export` 生成，不在本包生成）。
- `pnpm --filter @gomate/api-client generate:types` 用固定版本的 `openapi-typescript` 从快照生成 `src/generated.ts`（提交仓库，**不要手改**；已在 `dprint.json` 排除、`knip.json` 忽略）。
- `src/types.ts` 只做命名别名与从快照派生的嵌套/响应类型；`packages/app/src/core/types.ts` 从 `@gomate/api-client` 重导出这些 DTO，`packages/app/src/app/api.ts` 使用生成类型作为请求/响应类型。
- `pnpm --filter @gomate/api-client openapi:check` 重新生成并与已提交文件逐字节比较，检查生成物漂移；CI 的 workspace job 会与 `@gomate/api` 的 OpenAPI 快照检查一起运行。改契约快照后运行 `generate:types` 并提交 `src/generated.ts`。
