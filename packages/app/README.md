# @gomate/app

NSH TSX 共享界面与用户流程，Web / 桌面 / 手机共用一套，不依赖 `apps/*`。

规划目录：`src/discovery`、`src/activities`、`src/messaging`、`src/notices`、`src/shell`。只通过 `@gomate/api-client` 的用例接口取数据；平台差异集中在 `shell` 的平台能力接口，由各宿主 adapter 实现。

## Phase 0 薄切片

- `src/App.tsx`：`GoMateApp`，一条「打开活动 → 登录 → 回原活动 → 明确加入」流程。匿名查看公开详情；点「登录后加入」进入 `/login?next=…`；登录成功回到原活动并重新拉取详情（带 `viewer`）；用户再按「加入活动」才 `POST /v1/activities/{id}/join`（带当前 `plan_revision`）。`plan_changed` 等冲突会刷新详情，不自动重试加入。
- `src/routes.ts`：`/activities/:id`、`/login?next=…`、`/` 的解析与生成；`next` 只接受站内相对路径。
- `src/messages.ts`：生命周期文案、空位文案（「还空着 N 个位」）与稳定错误码到中文提示的映射。
- `src/api.ts`：Web 的 API 请求与分享链接都使用页面源。桌面和手机从 `src/native.tsx` 提供的运行时读取地址，`src/native-auth.ts` 默认将登录、注册和业务请求发往 `https://api.gomate.live`，刷新、撤销与分享链接使用 `https://gomate.live`。测试可通过 `host.params.api_base` 和 `host.params.auth_base` 覆盖默认值。
- `src/types.ts`：薄切片用到的最小 DTO 子集，待 #6 的 OpenAPI 生成类型替换。

桌面和手机通过 `GoMateNativeApp` 复用 `GoMateApp`。宿主提供 `SecureStore`，共享登录流程按 Web 和 API 源组合隔离刷新令牌，忽略旧预览版的 `refresh_token` 条目。
