# @gomate/app

NSH TSX 共享界面与用户流程，Web / 桌面 / 手机共用一套，不依赖 `apps/*`。

规划目录：`src/discovery`、`src/activities`、`src/messaging`、`src/notices`、`src/shell`。只通过 `@gomate/api-client` 的用例接口取数据；平台差异集中在 `shell` 的平台能力接口，由各宿主 adapter 实现。

## Phase 0 薄切片

- `src/App.tsx`：`GoMateApp`，一条「打开活动 → 登录 → 回原活动 → 明确加入」流程。匿名查看公开详情；点「登录后加入」进入 `/login?next=…`；登录成功回到原活动并重新拉取详情（带 `viewer`）；用户再按「加入活动」才 `POST /v1/activities/{id}/join`（带当前 `plan_revision`）。`plan_changed` 等冲突会刷新详情，不自动重试加入。
- `src/routes.ts`：`/activities/:id`、`/login?next=…`、`/` 的解析与生成；`next` 只接受站内相对路径。
- `src/messages.ts`：生命周期文案、空位文案（「还空着 N 个位」）与稳定错误码到中文提示的映射。
- `src/api.ts`：用例函数（`getActivity`、`signInWithEmail`、`joinActivity`），API origin 取当前页面 origin，无地址栏宿主（测试/原生）通过 `host.params.api_base` 传入。
- `src/types.ts`：薄切片用到的最小 DTO 子集，待 #6 的 OpenAPI 生成类型替换。

桌面/手机宿主后续复用 `GoMateApp`，只需在宿主入口调用 `mount(GoMateApp)` 并提供平台能力（系统浏览器 OAuth、安全存储等）。
