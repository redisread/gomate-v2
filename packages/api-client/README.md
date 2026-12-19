# @gomate/api-client

后端契约与薄 HTTP 客户端：

- `contract/openapi.json`：由 `apps/api` 路由 schema 导出的 OpenAPI 3.1 快照，全仓唯一，不手改。
- `src/`：生成类型与薄 HTTP adapter 分开；集中处理协议、取消、稳定拒绝码、认证失效与可重复请求。
- 不依赖 UI、NSH、D1 或某个宿主，不把领域规则写进生成代码。

Phase 0 由 API 契约验证任务（#6）补齐。
