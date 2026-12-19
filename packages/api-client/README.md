# @gomate/api-client

OpenAPI 快照、生成类型与薄 HTTP 客户端（规划见仓库 README 与 `AGENTS.md`）。

Phase 0 薄切片先提供 `src/index.ts` 的最小传输层：`apiRequest(path, { origin, method, body, signal })` 用同源 `fetch`（`credentials: "same-origin"`）调用 `/v1/*`，把非 2xx 的 `application/problem+json` 归一为 `ApiError { status, code, problem }`。`origin` 由宿主给出：Web 为页面 origin，测试/原生经 `host.params.api_base`。

OpenAPI 3.1 快照 `contract/openapi.json`、生成类型与完整用例接口由 API 任务（#6）补齐；届时替换 `packages/app` 里的手写 DTO 子集。
